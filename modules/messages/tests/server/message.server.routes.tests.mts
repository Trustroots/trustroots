import { expect, vi } from 'vitest';
import { stubMethod } from '../../../../testutils/server/mocks.mts';
import { once } from 'node:events';
import request from 'supertest';
import { addMinutes } from 'date-fns';
import mongoose from 'mongoose';
import winston from 'winston';
import push from '../../../users/server/services/unified-push.server.service.mts';
import { webPush } from '../../../users/server/services/web-push.server.transport.mts';
import config from './../../../../config/config.mts';
import express from './../../../../config/lib/express.mts';
import * as utils from '../../../../testutils/server/data.server.testutil.mts';
import type {
  Credentials,
  MessageModel,
  TestAgent,
  TestExpressApp,
  ThreadModel,
  UserModel,
  UserModelDocument,
} from '../../../../testutils/server/model-contracts.mts';

const User = mongoose.model('User') as unknown as UserModel;
const Message = mongoose.model('Message') as MessageModel;
const Thread = mongoose.model('Thread') as ThreadModel;
const Experience = mongoose.model('Experience');
const Relationship = mongoose.model('Relationship');

/**
 * Globals
 */
let app: TestExpressApp;
let agent: TestAgent;
let credentials: Credentials;
let userFrom: UserModelDocument;
let userTo: UserModelDocument;
let userFromId: import('mongoose').Types.ObjectId;
let userToId: import('mongoose').Types.ObjectId;
let message: {
  content: string;
  userTo?: import('mongoose').Types.ObjectId | string;
};

/**
 * Message routes tests
 */
describe('Message CRUD tests', function () {
  before(function (done) {
    (async () => {
      // Get application
      app = await express.init(mongoose.connection);
      agent = request.agent(app);
      done();
    })().catch(done);
  });
  beforeEach(async function () {
    // Create userFrom credentials
    credentials = {
      username: 'username1',
      password: 'password123',
    };

    // Create a new user
    userFrom = new User({
      firstName: 'Full',
      lastName: 'Name',
      displayName: 'Full Name',
      email: 'test1@test.com',
      username: credentials.username,
      password: credentials.password,
      provider: 'local',
      roles: ['user'],
      description: '.'.repeat(config.profileMinimumLength),
      public: true,
    });
    userTo = new User({
      firstName: 'Full',
      lastName: 'Name',
      displayName: 'Full Name',
      email: 'test2@test.com',
      username: 'username2',
      password: 'password123',
      provider: 'local',
      roles: ['user'],
      description: '.'.repeat(config.profileMinimumLength),
      public: true,
    });

    await utils.saveUserWithCachedPassword(userFrom);
    userFromId = userFrom._id;
    await utils.saveUserWithCachedPassword(userTo);
    userToId = userTo._id;
    message = {
      content: 'Message content',
      userTo: userToId,
    };
  });
  afterEach(utils.clearDatabase);

  describe('Android message alerts', function () {
    const registration = {
      endpoint: 'https://ntfy.sh/anonymous-message-route',
      publicKey:
        'BNPRQG83KHuc4ZkSKlmSKQWC3PQm2YD-yOiPdjFbQyB8VM6ZZSLD2caRpXad6G_2qXqb_WUz7V2T7w1KqAXbslQ',
      auth: 'abcdefghijklmnopqrstuv',
    };

    beforeEach(async function () {
      await agent.post('/api/auth/signin').send(credentials).expect(200);
      await push.register(userToId, registration);
    });

    afterEach(function () {
      vi.restoreAllMocks();
    });

    it('queues no push and persists no message after a block', async () => {
      const { messagePushJobName } =
        await import('../../server/jobs/message-push.server.job.mts');
      await User.updateOne({ _id: userToId }, { blocked: [userFromId] });
      await agent.post('/api/messages').send(message).expect(409);
      expect(await Message.countDocuments()).toBe(0);
      expect(
        await mongoose.connection
          .collection('agendaJobs')
          .countDocuments({ name: messagePushJobName }),
      ).toBe(0);
    });

    it('persists a due-now push job for a saved message and delivers it to the recipient', async function () {
      const { messagePushJobName } =
        await import('../../server/jobs/message-push.server.job.mts');
      const { default: agenda } =
        await import('../../../../config/lib/agenda.mts');
      const { default: worker } =
        await import('../../../../config/lib/worker.mts');
      const jobs = mongoose.connection.collection<{
        name: string;
        nextRunAt: Date;
        data: { messageId: string };
      }>('agendaJobs');
      const sent = stubMethod(webPush, 'sendNotification').mockResolvedValue(
        undefined,
      );
      // Run the real push processor without starting unrelated recurring jobs.
      stubMethod(agenda, 'every').mockResolvedValue(undefined);
      await User.updateOne({ _id: userToId }, { blocked: null });
      await push.register(userFromId, {
        ...registration,
        endpoint: 'https://ntfy.sh/anonymous-sender-device',
      });
      const before = Date.now();
      const response = await agent
        .post('/api/messages')
        .send(message)
        .expect(200);
      const job = await jobs.findOne({
        name: messagePushJobName,
        'data.messageId': String(response.body._id),
      });
      if (!job)
        throw new Error('The message route did not persist a push job.');
      try {
        expect(job.nextRunAt.getTime()).to.be.within(before, Date.now());
        expect(sent).not.toHaveBeenCalled();
        await Promise.all([
          once(agenda, `success:${messagePushJobName}`, {
            signal: AbortSignal.timeout(6_000),
          }),
          worker.start({ maxAttempts: 3, retryDelaySeconds: 3 }),
        ]);
        expect(sent).toHaveBeenCalledTimes(1);
        expect(sent.mock.calls[0][0].endpoint).toBe(registration.endpoint);
        expect(sent.mock.calls[0][1]).toBe(
          JSON.stringify({ senderId: String(userFromId) }),
        );
      } finally {
        // Other server suites share Agenda's MongoDB connection.
        await agenda.stop(false);
        worker.removeExitListeners();
        await jobs.deleteOne({ _id: job._id });
      }
    });

    it('keeps a saved message available when push scheduling fails', async function () {
      const { default: agenda } =
        await import('../../../../config/lib/agenda.mts');
      const schedule = stubMethod(agenda, 'schedule').mockRejectedValue(
        new Error('Agenda unavailable'),
      );
      const log = stubMethod(winston.Logger.prototype, 'log');

      const response = await agent
        .post('/api/messages')
        .send(message)
        .expect(200);
      expect(schedule).toHaveBeenCalledTimes(1);
      const saved = await Message.findById(String(response.body._id));
      expect(saved?.content).toBe(message.content);
      const warning = 'Could not queue Android message notification.';
      const entry = log.mock.calls
        .map(args => ({ args }))
        .find(call => call.args[1] === warning);
      expect(entry?.args).toEqual([
        'error',
        warning,
        { error: { name: 'Error' } },
      ]);
    });

    it('skips scheduling for members without a registration', async function () {
      const { default: agenda } =
        await import('../../../../config/lib/agenda.mts');
      const schedule = vi.spyOn(agenda, 'schedule');
      await push.unregister(userToId, registration.endpoint);
      await push.register(userFromId, registration);
      await agent.post('/api/messages').send(message).expect(200);
      expect(schedule).not.toHaveBeenCalled();
    });

    it('skips scheduling when an admin writes to a restricted recipient', async function () {
      const { default: agenda } =
        await import('../../../../config/lib/agenda.mts');
      const schedule = vi.spyOn(agenda, 'schedule');
      await User.updateOne({ _id: userFromId }, { roles: ['user', 'admin'] });
      await User.updateOne({ _id: userToId }, { roles: ['user', 'shadowban'] });
      await agent.post('/api/messages').send(message).expect(200);
      expect(schedule).not.toHaveBeenCalled();
    });
  });

  it('formats authenticated previews without creating a message or thread', async () => {
    await agent.post('/api/auth/signin').send(credentials).expect(200);
    const response = await agent
      .post('/api/messages-preview')
      .send({ content: '<p><strong>Anonymous draft</strong></p>' })
      .expect(200);
    expect(response.body).toEqual({
      content: '<p><b>Anonymous draft</b></p>',
    });
    expect(await Message.countDocuments()).toBe(0);
    expect(await Thread.countDocuments()).toBe(0);
    await agent.post('/api/messages-preview').send({ content: 42 }).expect(400);
  });
  it('should be able to send and read messages if logged in', function (done) {
    agent
      .post('/api/auth/signin')
      .send(credentials)
      .expect(200)
      .end(function (signinErr, signinRes) {
        // Handle signin error
        if (signinErr) return done(signinErr);

        // Get user id
        const userFromId = signinRes.body._id;

        // Save a new message
        agent
          .post('/api/messages')
          .send(message)
          .expect(200)
          .end(function (messageSaveErr) {
            // Handle message save error
            if (messageSaveErr) return done(messageSaveErr);

            // Get a list of messages
            agent
              .get('/api/messages/' + userToId)
              .expect(200)
              .end(function (messagesGetErr, messagesGetRes) {
                // Handle message get error
                if (messagesGetErr) return done(messagesGetErr);

                // Get messages list
                const thread = messagesGetRes.body;
                if (!thread[0] || !thread[0].content) {
                  return done(
                    new Error('Missing messages from the message thread.'),
                  );
                } else {
                  // Set assertions
                  expect(thread[0].userFrom._id).toBe(userFromId.toString());
                  expect(thread[0].userTo._id).toBe(userToId.toString());
                  expect(thread[0].content).toBe('Message content');
                  expect(thread[0].read).toBe(false);
                  expect(thread[0].notified).not.to.exist;

                  // Call the assertion callback
                  return done();
                }
              });
          });
      });
  });
  it('does not expose a message thread to an unrelated authenticated user', async () => {
    const outsiderCredentials = {
      username: 'outsider',
      password: 'password123',
    };
    const outsider = new User({
      firstName: 'Outside',
      lastName: 'Member',
      displayName: 'Outside Member',
      email: 'outsider@example.test',
      username: outsiderCredentials.username,
      password: outsiderCredentials.password,
      provider: 'local',
      roles: ['user'],
      description: '.'.repeat(config.profileMinimumLength),
      public: true,
    });
    await outsider.save();

    await agent.post('/api/auth/signin').send(credentials).expect(200);
    await agent.post('/api/messages').send(message).expect(200);

    await agent.post('/api/auth/signin').send(outsiderCredentials).expect(200);
    const unrelatedThread = await agent
      .get('/api/messages/' + userToId)
      .expect(200);
    expect(unrelatedThread.body).to.be.empty;
    await User.updateOne(
      { _id: userToId },
      { blocked: [userFromId, outsider._id] },
    );
    await agent
      .get('/api/messages/@username2?includeHostingReplyStatus=true')
      .expect(404);
    expect(
      (await agent.get('/api/messages/' + userToId).expect(200)).body,
    ).toEqual([]);

    await agent.post('/api/auth/signin').send(credentials).expect(200);
    const participantThread = await agent
      .get('/api/messages/' + userToId)
      .expect(200);
    expect(participantThread.body.length).toBe(1);
    expect(participantThread.body[0].content).toBe('Message content');
  });
  it('keeps history and reporting available without restoring a blocked conversation to the inbox', async function () {
    await agent.post('/api/auth/signin').send(credentials).expect(200);
    await agent.post('/api/messages').send(message).expect(200);
    userTo.blocked = [userFromId];
    await userTo.save();
    await agent
      .post('/api/auth/signin')
      .send({
        username: 'username2',
        password: 'password123',
      })
      .expect(200);
    const [threadResponse, inboxResponse, unreadResponse] = await Promise.all([
      agent.get('/api/messages/' + userFromId).expect(200),
      agent.get('/api/messages').expect(200),
      agent.get('/api/messages-count').expect(200),
    ]);
    await agent
      .get('/api/messages/' + userFromId + '/met-in-real-life')
      .expect(404)
      .expect({ message: 'Conversation not found.' });
    expect(threadResponse.body).toHaveLength(1);
    expect(threadResponse.body[0].content).toContain(message.content);
    expect(threadResponse.body[0].userFrom.username).toBe(credentials.username);
    const blockedList = await agent.get('/api/blocked-users').expect(200);
    expect(blockedList.body[0].hasConversation).toBe(true);
    await agent.get('/api/messages-hosting?userTo=' + userFromId).expect(404);
    await agent
      .post('/api/messages')
      .send({ content: 'No reply', userTo: userFromId })
      .expect(409);
    const history = await agent
      .get('/api/messages/' + userFromId + '?includeHostingReplyStatus=true')
      .expect(200);
    expect(history.body).toMatchObject({
      readOnly: true,
      hasUnansweredHostingMessage: false,
      hostingRequest: null,
    });
    expect(history.body.messages).toHaveLength(1);
    expect(inboxResponse.body).to.be.empty;
    expect(unreadResponse.body.unread).toBe(0);
  });
  it('preserves a single welcome message, restricts identity and rejects stale sends after a block', async () => {
    await agent.post('/api/auth/signin').send(credentials).expect(200);
    await agent.post('/api/messages').send(message).expect(200);
    await User.updateOne({ _id: userToId }, { blocked: [userFromId] });
    const read = () =>
      agent
        .get('/api/messages/@Username2?includeHostingReplyStatus=true')
        .expect(200);
    const page = await read();
    await agent.get('/api/messages-hosting?userTo=' + userToId).expect(404);
    expect(page.body.readOnly).toBe(true);
    expect(page.body.messages).toHaveLength(1);
    // Outgoing read status must stay constant even before the recipient opens it.
    expect(page.body.messages[0].read).toBe(true);
    const identity = {
      _id: String(userToId),
      username: userTo.username,
      displayName: userTo.displayName,
    };
    expect(page.body.messages[0].userTo).toEqual(identity);
    const inbox = await agent.get('/api/messages').expect(200);
    expect(inbox.body[0].readOnly).toBe(true);
    expect(inbox.body[0].userTo).toEqual(identity);
    const sync = await agent.get('/api/messages-sync').expect(200);
    expect(sync.body.users).toContainEqual(identity);
    expect(sync.body.messages[String(userToId)][0].read).toBe(true);
    const recipient = request.agent(app);
    await recipient
      .post('/api/auth/signin')
      .send({
        username: userTo.username,
        password: 'password123',
      })
      .expect(200);
    await recipient
      .post('/api/messages-read')
      .send({
        messageIds: [page.body.messages[0]._id],
      })
      .expect(200);
    expect((await read()).body.messages).toEqual(page.body.messages);
    expect((await Message.findById(page.body.messages[0]._id))?.read).toBe(
      false,
    );
    await agent.post('/api/messages').send(message).expect(409).expect({
      error: 'conversation-read-only',
      message:
        'This conversation is read-only. You can still view past messages and report a concern.',
    });
    expect(await Message.countDocuments({})).toBe(1);
    await User.updateOne({ _id: userFromId }, { blocked: [userToId] });
    expect((await agent.get('/api/messages').expect(200)).body).toEqual([]);
    expect((await read()).body.readOnly).toBe(true);
    await User.updateOne({ _id: userToId }, { blocked: [] });
    await agent.post('/api/messages').send(message).expect(409);
    await User.updateOne({ _id: userFromId }, { blocked: [] });
    const reopened = await agent
      .get(`/api/messages/${userToId}?includeHostingReplyStatus=true`)
      .expect(200);
    expect(reopened.body.readOnly).toBe(false);
    expect(reopened.body.messages[0].read).toBe(false);
    await agent.post('/api/messages').send(message).expect(200);
  });

  it('keeps an incoming message private when its sender blocked the viewer', async () => {
    const incoming = await new Message({
      userFrom: userToId,
      userTo: userFromId,
      content: 'A prior message',
      read: false,
    }).save();
    await new Thread({
      userFrom: userToId,
      userTo: userFromId,
      message: incoming._id,
    }).save();
    await User.updateOne({ _id: userToId }, { blocked: [userFromId] });
    await agent.post('/api/auth/signin').send(credentials).expect(200);
    const identity = {
      _id: String(userToId),
      username: userTo.username,
      displayName: userTo.displayName,
    };
    const inbox = await agent.get('/api/messages').expect(200);
    expect(inbox.body[0].userFrom).toEqual(identity);
    expect(inbox.body[0].readOnly).toBe(true);
    const sync = await agent.get('/api/messages-sync').expect(200);
    expect(sync.body.users).toContainEqual(identity);
    expect(sync.body.messages[String(userFromId)][0]).toMatchObject({
      userFrom: String(userToId),
      read: false,
    });
    const thread = await agent.get('/api/messages/' + userToId).expect(200);
    expect(thread.body[0].userFrom).toEqual(identity);
    expect(thread.body[0].read).toBe(false);
  });

  it('does not disclose a profile or create a conversation from a block alone', async () => {
    await User.updateOne({ _id: userFromId }, { blocked: [userToId] });
    await agent.post('/api/auth/signin').send(credentials).expect(200);
    expect(
      (await agent.get('/api/blocked-users')).body[0].hasConversation,
    ).toBe(false);
    await agent
      .get('/api/messages/@username2?includeHostingReplyStatus=true')
      .expect(404);
    await agent
      .get('/api/messages/@unknown?includeHostingReplyStatus=true')
      .expect(404);
    await agent.post('/api/messages').send(message).expect(409);
    expect(await Message.countDocuments({})).toBe(0);
    await new Message({
      userFrom: userToId,
      userTo: userFromId,
      content: 'Hidden',
      shadowHidden: true,
    }).save();
    expect(
      (await agent.get('/api/blocked-users')).body[0].hasConversation,
    ).toBe(false);
    await agent
      .get('/api/messages/@username2?includeHostingReplyStatus=true')
      .expect(404);
    expect(
      (await agent.get('/api/messages/' + userToId).expect(200)).body,
    ).toEqual([]);
  });

  it('should be able to send and read own messages when with role "shadowban"', function (done) {
    userFrom.roles = ['user', 'shadowban'];
    userFrom.save().then(
      function () {
        const saveErr = null;

        expect(saveErr).not.to.exist;
        agent
          .post('/api/auth/signin')
          .send(credentials)
          .expect(200)
          .end(function (signinErr) {
            expect(signinErr).not.to.exist;

            // Save a new message
            agent
              .post('/api/messages')
              .send(message)
              .expect(200)
              .end(function (messageSaveErr) {
                expect(messageSaveErr).not.to.exist;

                // Get a list of messages
                agent
                  .get('/api/messages/' + userToId)
                  .expect(200)
                  .end(function (messagesGetErr, messagesGetRes) {
                    expect(messagesGetErr).not.to.exist;
                    if (
                      !messagesGetRes.body[0] ||
                      !messagesGetRes.body[0].content
                    ) {
                      return done(new Error('Message list empty.'));
                    }
                    done();
                  });
              });
          });
      },
      function (saveErr) {
        if (typeof done === 'function') return done(saveErr);
        throw saveErr;
      },
    );
  });
  it('should be able to read messages from user with role "shadowban"', function (done) {
    userTo.roles = ['user', 'shadowban'];
    userTo.save().then(
      function () {
        const saveErr = null;

        expect(saveErr).not.to.exist;
        agent
          .post('/api/auth/signin')
          .send(credentials)
          .expect(200)
          .end(function (signinErr) {
            expect(signinErr).not.to.exist;

            // Get a list of messages
            agent
              .get('/api/messages/' + userToId)
              .expect(200)
              .end(done);
          });
      },
      function (saveErr) {
        if (typeof done === 'function') return done(saveErr);
        throw saveErr;
      },
    );
  });
  it('should not be able to send messages to user with role "shadowban"', function (done) {
    userTo.roles = ['user', 'shadowban'];
    userTo.save().then(
      function () {
        const saveErr = null;

        expect(saveErr).not.to.exist;
        agent
          .post('/api/auth/signin')
          .send(credentials)
          .expect(200)
          .end(function (signinErr) {
            expect(signinErr).not.to.exist;

            // Save a new message
            agent.post('/api/messages').send(message).expect(404).end(done);
          });
      },
      function (saveErr) {
        if (typeof done === 'function') return done(saveErr);
        throw saveErr;
      },
    );
  });
  it('should be able to send messages to user with role "shadowban" when with role "admin"', function (done) {
    userTo.roles = ['user', 'shadowban'];
    userFrom.roles = ['user', 'admin'];
    userFrom.save().then(
      function () {
        const saveErr = null;

        expect(saveErr).not.to.exist;
        userTo
          .save()
          .then(function () {
            const saveErr = null;

            expect(saveErr).not.to.exist;
            agent
              .post('/api/auth/signin')
              .send(credentials)
              .expect(200)
              .end(function (signinErr) {
                expect(signinErr).not.to.exist;

                // Save a new message
                agent.post('/api/messages').send(message).expect(200).end(done);
              });
          })
          .catch(function (saveErr) {
            if (typeof done === 'function') return done(saveErr);
            throw saveErr;
          });
      },
      function (saveErr) {
        if (typeof done === 'function') return done(saveErr);
        throw saveErr;
      },
    );
  });
  it('should be able to send basic correctly formatted html in an message', function (done) {
    agent
      .post('/api/auth/signin')
      .send(credentials)
      .expect(200)
      .end(function (signinErr) {
        // Handle signin error
        if (signinErr) return done(signinErr);

        // Create html in message
        const htmlMessage = message;
        htmlMessage.content =
          '<p>' +
          '<b>bold</b><br />' +
          '<i>italic</i><br />' +
          '<u>underline</u><br />' +
          '</p>' +
          '<blockquote>blockquote</blockquote>' +
          '<ul><li>list item</li></ul>' +
          '<p><a href="https://www.trustroots.org/">link</a></p>';

        // Save a new message
        agent
          .post('/api/messages')
          .send(htmlMessage)
          .expect(200)
          .end(function (messageSaveErr) {
            // Handle message save error
            if (messageSaveErr) return done(messageSaveErr);

            // Get a list of messages
            agent
              .get('/api/messages/' + userToId)
              .end(function (messagesGetErr, messagesGetRes) {
                // Handle message get error
                if (messagesGetErr) return done(messagesGetErr);

                // Get messages list
                const thread = messagesGetRes.body;
                if (!thread[0] || !thread[0].content) {
                  return done(
                    new Error('Missing messages from the message thread.'),
                  );
                } else {
                  // Set assertions
                  expect(thread[0].content).toBe(htmlMessage.content);

                  // Call the assertion callback
                  return done();
                }
              });
          });
      });
  });
  it('should be able to send wrongly formatted html in an message and get back clean html', function (done) {
    agent
      .post('/api/auth/signin')
      .send(credentials)
      .expect(200)
      .end(function (signinErr) {
        // Handle signin error
        if (signinErr) return done(signinErr);

        // Create html in message
        const htmlMessage = message;
        htmlMessage.content =
          '<strong>strong</strong><br><img src="http://www.trustroots.org/">' +
          '<foo>blockquote</foo><p>' +
          '<script></script>' +
          '<a href="https://www.trustroots.org/">link</a>' +
          'www.trustroots.org <iframe/>';

        // Save a new message
        agent
          .post('/api/messages')
          .send(htmlMessage)
          .expect(200)
          .end(function (messageSaveErr) {
            // Handle message save error
            if (messageSaveErr) return done(messageSaveErr);

            // Get a list of messages
            agent
              .get('/api/messages/' + userToId)
              .end(function (messagesGetErr, messagesGetRes) {
                // Handle message get error
                if (messagesGetErr) return done(messagesGetErr);

                // Get messages list
                const thread = messagesGetRes.body;
                if (!thread[0] || !thread[0].content) {
                  return done(
                    new Error('Missing messages from the message thread.'),
                  );
                } else {
                  // Set assertions
                  const output =
                    '<b>strong</b>' +
                    '<br />blockquote' +
                    '<p>' +
                    '<a href="https://www.trustroots.org/">link</a>' +
                    '<a href="http://www.trustroots.org">www.trustroots.org</a>' +
                    ' </p>';
                  expect(thread[0].content).toBe(output);

                  // Call the assertion callback
                  return done();
                }
              });
          });
      });
  });

  // Related to https://mathiasbynens.github.io/rel-noopener/
  it('should be able to send link tag with target="_blank" attribute and get back link without it.', function (done) {
    agent
      .post('/api/auth/signin')
      .send(credentials)
      .expect(200)
      .end(function (signinErr) {
        // Handle signin error
        if (signinErr) return done(signinErr);

        // Create html in message
        const htmlMessage = message;
        htmlMessage.content =
          '<a href="https://www.trustroots.org/" target="_blank">This is nice!</a>';

        // Save a new message
        agent
          .post('/api/messages')
          .send(htmlMessage)
          .expect(200)
          .end(function (messageSaveErr) {
            // Handle message save error
            if (messageSaveErr) return done(messageSaveErr);

            // Get a list of messages
            agent
              .get('/api/messages/' + userToId)
              .end(function (messagesGetErr, messagesGetRes) {
                // Handle message get error
                if (messagesGetErr) return done(messagesGetErr);

                // Get messages list
                const thread = messagesGetRes.body;
                if (!thread[0] || !thread[0].content) {
                  return done(
                    new Error('Missing messages from the message thread.'),
                  );
                } else {
                  // Set assertions
                  expect(thread[0].content).toBe(
                    '<a href="https://www.trustroots.org/">This is nice!</a>',
                  );

                  // Call the assertion callback
                  return done();
                }
              });
          });
      });
  });
  it('should be able to send 25 messages and reading them should return messages in paginated order', function (done) {
    agent
      .post('/api/auth/signin')
      .send(credentials)
      .expect(200)
      .end(function (signinErr) {
        // Handle signin error
        if (signinErr) return done(signinErr);

        async function sendMessages(): Promise<void> {
          for (let count = 1; count <= 25; count++) {
            await agent
              .post('/api/messages')
              .send({ ...message, content: 'Message content ' + count })
              .expect(200);
          }
        }
        sendMessages().then(() => {
          // Get a list of messages
          agent
            .get('/api/messages/' + userToId)
            .expect(200)
            .end(function (messagesGetErr, messagesGetRes) {
              // Handle message read error
              if (messagesGetErr) return done(messagesGetErr);

              // Check for pagination header
              const url =
                (config.https ? 'https' : 'http') + '://' + config.domain;
              expect(messagesGetRes.headers.link).toBe(
                '<' +
                  url +
                  '/api/messages/' +
                  userToId +
                  '?page=2&limit=20>; rel="next"',
              );

              // Get messages list
              const thread = messagesGetRes.body;
              if (!thread[0] || !thread[0].content) {
                return done(
                  new Error('Missing messages from the message thread.'),
                );
              } else {
                // Pagination gives 20 messages at once
                expect(thread.length).toBe(20);

                // Set assertions for first and last message
                expect(thread[0].content).toBe('Message content 25');
                expect(thread[19].content).toBe('Message content 6');

                // Get the 2nd page
                agent
                  .get('/api/messages/' + userToId + '?page=2&limit=20')
                  .expect(200)
                  .end(function (messagesGetErr, messagesGetRes) {
                    // Handle message read error
                    if (messagesGetErr) return done(messagesGetErr);

                    // There are no more pages to paginate, link header shouldn't exist
                    expect(messagesGetRes.headers.link).not.to.exist;

                    // Get messages list
                    const thread = messagesGetRes.body;
                    if (!thread[0] || !thread[0].content) {
                      return done(
                        new Error('Missing messages from the message thread.'),
                      );
                    } else {
                      // Pagination gives 20 messages at once but there are only 5 left for the 2nd page
                      expect(thread.length).toBe(5);

                      // Set assertions for first and last message
                      expect(thread[0].content).toBe('Message content 5');
                      expect(thread[4].content).toBe('Message content 1');

                      // Call the assertion callback
                      return done();
                    }
                  });
              }
            });
        }, done);
      });
  });
  it('should not be able to send a message to myself', function (done) {
    agent
      .post('/api/auth/signin')
      .send(credentials)
      .expect(200)
      .end(function (signinErr, signinRes) {
        // Handle signin error
        if (signinErr) return done(signinErr);

        // Get user id
        const userFromId = signinRes.body._id;
        const messageToMyself = message;
        messageToMyself.userTo = userFromId;

        // Save a new message
        agent
          .post('/api/messages')
          .send(messageToMyself)
          .expect(403)
          .end(function (messageSaveErr, messageSaveRes) {
            expect(messageSaveRes.body.message).toBe(
              'Recepient cannot be currently authenticated user.',
            );

            // Call the assertion callback
            return done(messageSaveErr);
          });
      });
  });
  it('should not be able to send a message without `userTo` field', function (done) {
    agent
      .post('/api/auth/signin')
      .send(credentials)
      .expect(200)
      .end(function (signinErr) {
        // Handle signin error
        if (signinErr) return done(signinErr);
        delete message.userTo;
        agent
          .post('/api/messages')
          .send(message)
          .expect(400)
          .end(function (messageSaveErr, messageSaveRes) {
            expect(messageSaveRes.body.message).toBe('Missing `userTo` field.');

            // Call the assertion callback
            return done(messageSaveErr);
          });
      });
  });
  it('should get error if trying to send with invalid `userTo` id', function (done) {
    agent
      .post('/api/auth/signin')
      .send(credentials)
      .expect(200)
      .end(function (signinErr) {
        // Handle signin error
        if (signinErr) return done(signinErr);
        message.userTo = '123';
        agent
          .post('/api/messages')
          .send(message)
          .expect(400)
          .end(function (messageSaveErr, messageSaveRes) {
            expect(messageSaveRes.body.message).toBe('Cannot interpret id.');

            // Call the assertion callback
            return done(messageSaveErr);
          });
      });
  });
  it('should not be able to send a message to non-existing user', function (done) {
    agent
      .post('/api/auth/signin')
      .send(credentials)
      .expect(200)
      .end(function (signinErr) {
        // Handle signin error
        if (signinErr) return done(signinErr);
        message.userTo = '507f1f77bcf86cd799439011';
        agent
          .post('/api/messages')
          .send(message)
          .expect(404)
          .end(function (messageSaveErr, messageSaveRes) {
            expect(messageSaveRes.body.message).toBe(
              'Member you are writing to does not exist.',
            );

            // Call the assertion callback
            return done(messageSaveErr);
          });
      });
  });
  it('should not be able to send a message to non-public user', function (done) {
    User.findByIdAndUpdate(userToId, {
      $set: {
        public: false,
      },
    })
      .then(function () {
        agent
          .post('/api/auth/signin')
          .send(credentials)
          .expect(200)
          .end(function (signinErr) {
            // Handle signin error
            if (signinErr) return done(signinErr);
            agent
              .post('/api/messages')
              .send(message)
              .expect(404)
              .end(function (messageSaveErr, messageSaveRes) {
                expect(messageSaveRes.body.message).toBe(
                  'Member you are writing to does not exist.',
                );

                // Call the assertion callback
                return done(messageSaveErr);
              });
          });
      })
      .catch(err => done(err));
  });
  it('should not be able to send a message when I have too short description', function (done) {
    agent
      .post('/api/auth/signin')
      .send(credentials)
      .expect(200)
      .end(function (signinErr) {
        // Handle signin error
        if (signinErr) return done(signinErr);

        // Update my description to be very short
        userFrom.description = 'short';
        userFrom
          .save()
          .then(function (userFromSaveRes) {
            expect(userFromSaveRes.description!).toBe('short');

            // Save a new message
            agent
              .post('/api/messages')
              .send(message)
              .expect(400)
              .end(function (messageSaveErr, messageSaveRes) {
                expect(messageSaveRes.body.error).toBe('empty-profile');
                expect(messageSaveRes.body.limit).toBe(
                  config.profileMinimumLength,
                );
                expect(messageSaveRes.body.message).toBe(
                  'Please write longer profile description before you send messages.',
                );

                // Call the assertion callback
                return done(messageSaveErr);
              });
          })
          .catch(err => done(err));
      });
  });
  it('should be able to send a message when I have too short description but another user wrote me first', function (done) {
    // Save message to this user from other user
    const newMessage = new Message({
      content: 'Enabling the latent trust between humans.',
      userFrom: userToId,
      userTo: userFromId,
      created: new Date(),
      read: true,
      notified: true,
    });
    newMessage
      .save()
      .then(function (newMessageRes) {
        const newThread = new Thread({
          userFrom: userToId,
          userTo: userFromId,
          updated: new Date(),
          message: newMessageRes._id,
          read: true,
        });
        newThread
          .save()
          .then(function () {
            // Sign in
            agent
              .post('/api/auth/signin')
              .send(credentials)
              .expect(200)
              .end(function (signinErr) {
                // Handle signin error
                if (signinErr) return done(signinErr);

                // Update my description to be very short
                userFrom.description = 'short';
                userFrom
                  .save()
                  .then(function (userFromSaveRes) {
                    expect(userFromSaveRes.description!).toBe('short');

                    // Save a new message
                    agent
                      .post('/api/messages')
                      .send(message)
                      .expect(200)
                      .end(function (messageSaveErr, messageSaveRes) {
                        // Set assertions
                        expect(messageSaveRes.body.userFrom._id).toBe(
                          userFromId.toString(),
                        );
                        expect(messageSaveRes.body.userTo._id).toBe(
                          userToId.toString(),
                        );
                        expect(messageSaveRes.body.content).toBe(
                          'Message content',
                        );
                        expect(messageSaveRes.body.read).toBe(false);
                        expect(messageSaveRes.body.notified).not.to.exist;

                        // Call the assertion callback
                        return done(messageSaveErr);
                      });
                  })
                  .catch(function (err) {
                    if (typeof done === 'function') return done(err);
                    throw err;
                  });
              });
          })
          .catch(function (newThreadErr) {
            if (typeof done === 'function') return done(newThreadErr);
            throw newThreadErr;
          }); // newThread
      })
      .catch(newMessageErr => done(newMessageErr)); // newMessage
  });
  it('should be able to check for unread message count if logged in', function (done) {
    // Sign in
    agent
      .post('/api/auth/signin')
      .send(credentials)
      .expect(200)
      .end(function (signinErr) {
        // Handle signin error
        if (signinErr) return done(signinErr);
        agent
          .get('/api/messages-count')
          .expect(200)
          .end(function (countReadErr, countReadRes) {
            expect(countReadRes.body.unread).toBe(0);

            // Call the assertion callback
            return done(countReadErr);
          });
      });
  });
  it('should be able to check for unread message count if logged in', function (done) {
    // Save message to this user from other user
    const newMessage1 = new Message({
      content: 'Enabling the latent trust between humans.',
      userFrom: userToId,
      userTo: userFromId,
      created: new Date(),
      read: false,
      notified: true,
    });
    const newMessage2 = new Message({
      content: 'Another one!',
      userFrom: userToId,
      userTo: userFromId,
      created: new Date(),
      read: false,
      notified: true,
    });
    newMessage1.save().then(
      function () {
        const newMessage1Err = null;

        // Handle save error
        if (newMessage1Err) return done(newMessage1Err);
        newMessage2
          .save()
          .then(function (newMessage2Res) {
            const newMessage2Err = null;

            // Handle save error
            if (newMessage2Err) return done(newMessage2Err);
            const newThread = new Thread({
              userFrom: userToId,
              userTo: userFromId,
              updated: new Date(),
              message: newMessage2Res._id,
              read: false,
            });
            newThread
              .save()
              .then(function () {
                // Sign in
                agent
                  .post('/api/auth/signin')
                  .send(credentials)
                  .expect(200)
                  .end(function (signinErr) {
                    // Handle signin error
                    if (signinErr) return done(signinErr);
                    agent
                      .get('/api/messages-count')
                      .expect(200)
                      .end(function (countReadErr, countReadRes) {
                        // Although we saved two messages,
                        // but because we saved them to same thread,
                        // we should get `1` as a count.
                        expect(countReadRes.body.unread).toBe(1);

                        // Call the assertion callback
                        return done(countReadErr);
                      });
                  });
              })
              .catch(function (newThreadErr) {
                if (typeof done === 'function') return done(newThreadErr);
                throw newThreadErr;
              });
          })
          .catch(function (newMessage2Err) {
            if (typeof done === 'function') return done(newMessage2Err);
            throw newMessage2Err;
          });
      },
      function (newMessage1Err) {
        if (typeof done === 'function') return done(newMessage1Err);
        throw newMessage1Err;
      },
    );
  });
  it('should be able to read sync endpoint and show messages sent from currently authenticated user', function (done) {
    // Save message to this user from other user
    const newMessage1 = new Message({
      content: 'One',
      userFrom: userFromId,
      userTo: userToId,
      created: new Date('2016-06-06T19:00:00.174Z'),
      read: false,
      notified: true,
    });
    const newMessage2 = new Message({
      content: 'Two',
      userFrom: userFromId,
      userTo: userToId,
      created: addMinutes(new Date('2016-06-06T19:00:00.174Z'), 30),
      read: false,
      notified: true,
    });
    newMessage1.save().then(
      function () {
        const newMessage1Err = null;

        // Handle save error
        if (newMessage1Err) return done(newMessage1Err);
        newMessage2
          .save()
          .then(function (newMessage2Res) {
            const newMessage2Err = null;

            // Handle save error
            if (newMessage2Err) return done(newMessage2Err);
            const newThread = new Thread({
              userFrom: userFromId,
              userTo: userToId,
              updated: addMinutes(new Date('2016-06-06T19:00:00.174Z'), 30),
              message: newMessage2Res._id,
              read: false,
            });
            newThread
              .save()
              .then(function () {
                // Sign in
                agent
                  .post('/api/auth/signin')
                  .send(credentials)
                  .expect(200)
                  .end(function (signinErr) {
                    // Handle signin error
                    if (signinErr) return done(signinErr);
                    agent
                      .get('/api/messages-sync')
                      .expect(200)
                      .end(function (syncReadErr, syncReadRes) {
                        expect(syncReadRes.body.messages[userFromId.toString()])
                          .not.to.exist;
                        const messages =
                          syncReadRes.body.messages[userToId.toString()];
                        expect(messages.length).toBe(2);
                        expect(messages[0]._id).to.exist;
                        expect(messages[0].created).to.exist;
                        expect(messages[0].read).toBe(false);
                        expect(messages[0].userTo).toBe(userToId.toString());
                        expect(messages[0].userFrom).toBe(
                          userFromId.toString(),
                        );
                        expect(messages[0].content).toBe('Two');
                        expect(messages[1]._id).to.exist;
                        expect(messages[1].created).to.exist;
                        expect(messages[1].read).toBe(false);
                        expect(messages[1].userTo).toBe(userToId.toString());
                        expect(messages[1].userFrom).toBe(
                          userFromId.toString(),
                        );
                        expect(messages[1].content).toBe('One');
                        const users = syncReadRes.body.users;
                        expect(users.length).toBe(2);
                        const syncedUserFrom = users.find(
                          (user: { _id: string }) =>
                            user._id === userFromId.toString(),
                        );
                        const syncedUserTo = users.find(
                          (user: { _id: string }) =>
                            user._id === userToId.toString(),
                        );
                        expect(syncedUserFrom).to.exist;
                        expect(syncedUserFrom.username).toBe(userFrom.username);
                        expect(syncedUserFrom.emailHash).to.exist;
                        expect(syncedUserFrom.displayName).to.exist;
                        expect(syncedUserFrom.avatarUploaded).to.exist;
                        expect(syncedUserFrom.avatarSource).to.exist;
                        expect(syncedUserTo).to.exist;
                        expect(syncedUserTo.username).toBe(userTo.username);
                        expect(syncedUserTo.emailHash).to.exist;
                        expect(syncedUserTo.displayName).to.exist;
                        expect(syncedUserTo.avatarUploaded).to.exist;
                        expect(syncedUserTo.avatarSource).to.exist;

                        // Call the assertion callback
                        return done(syncReadErr);
                      });
                  });
              })
              .catch(function (newThreadErr) {
                if (typeof done === 'function') return done(newThreadErr);
                throw newThreadErr;
              });
          })
          .catch(function (newMessage2Err) {
            if (typeof done === 'function') return done(newMessage2Err);
            throw newMessage2Err;
          });
      },
      function (newMessage1Err) {
        if (typeof done === 'function') return done(newMessage1Err);
        throw newMessage1Err;
      },
    );
  });
  it('should be able to read sync endpoint and show messages sent to currently authenticated user', function (done) {
    // Save message to this user from other user
    const newMessage1 = new Message({
      content: 'One',
      userFrom: userToId,
      userTo: userFromId,
      created: new Date('2016-06-06T19:00:00.174Z'),
      read: false,
      notified: true,
    });
    const newMessage2 = new Message({
      content: 'Two',
      userFrom: userToId,
      userTo: userFromId,
      created: addMinutes(new Date('2016-06-06T19:00:00.174Z'), 30),
      read: false,
      notified: true,
    });
    newMessage1.save().then(
      function () {
        const newMessage1Err = null;

        // Handle save error
        if (newMessage1Err) return done(newMessage1Err);
        newMessage2
          .save()
          .then(function (newMessage2Res) {
            const newMessage2Err = null;

            // Handle save error
            if (newMessage2Err) return done(newMessage2Err);
            const newThread = new Thread({
              userFrom: userToId,
              userTo: userFromId,
              updated: new Date(),
              message: newMessage2Res._id,
              read: false,
            });
            newThread
              .save()
              .then(function () {
                // Sign in
                agent
                  .post('/api/auth/signin')
                  .send(credentials)
                  .expect(200)
                  .end(function (signinErr) {
                    // Handle signin error
                    if (signinErr) return done(signinErr);
                    agent
                      .get('/api/messages-sync')
                      .expect(200)
                      .end(function (syncReadErr, syncReadRes) {
                        expect(syncReadRes.body.messages[userToId.toString()])
                          .not.to.exist;
                        const messages =
                          syncReadRes.body.messages[userFromId.toString()];
                        expect(messages.length).toBe(2);
                        expect(messages[0]._id).to.exist;
                        expect(messages[0].created).to.exist;
                        expect(messages[0].read).toBe(false);
                        expect(messages[0].userFrom).toBe(userToId.toString());
                        expect(messages[0].userTo).toBe(userFromId.toString());
                        expect(messages[0].content).toBe('Two');
                        expect(messages[1]._id).to.exist;
                        expect(messages[1].created).to.exist;
                        expect(messages[1].read).toBe(false);
                        expect(messages[1].userFrom).toBe(userToId.toString());
                        expect(messages[1].userTo).toBe(userFromId.toString());
                        expect(messages[1].content).toBe('One');
                        const users = syncReadRes.body.users;
                        expect(users.length).toBe(2);
                        expect(users[0]._id).toBe(userFromId.toString());
                        expect(users[0].username).toBe(userFrom.username);
                        expect(users[0].emailHash).to.exist;
                        expect(users[0].displayName).to.exist;
                        expect(users[0].avatarUploaded).to.exist;
                        expect(users[0].avatarSource).to.exist;
                        expect(users[1]._id).toBe(userToId.toString());
                        expect(users[1].username).toBe(userTo.username);
                        expect(users[1].emailHash).to.exist;
                        expect(users[1].displayName).to.exist;
                        expect(users[1].avatarUploaded).to.exist;
                        expect(users[1].avatarSource).to.exist;

                        // Call the assertion callback
                        return done(syncReadErr);
                      });
                  });
              })
              .catch(function (newThreadErr) {
                if (typeof done === 'function') return done(newThreadErr);
                throw newThreadErr;
              });
          })
          .catch(function (newMessage2Err) {
            if (typeof done === 'function') return done(newMessage2Err);
            throw newMessage2Err;
          });
      },
      function (newMessage1Err) {
        if (typeof done === 'function') return done(newMessage1Err);
        throw newMessage1Err;
      },
    );
  });
  it('should be able to read sync endpoint when with role "shadowban"', function (done) {
    userFrom.roles = ['user', 'shadowban'];
    userFrom.save().then(
      function () {
        const saveErr = null;

        expect(saveErr).not.to.exist;
        agent
          .post('/api/auth/signin')
          .send(credentials)
          .expect(200)
          .end(function (signinErr) {
            expect(signinErr).not.to.exist;
            agent
              .post('/api/messages')
              .send(message)
              .expect(200)
              .end(function (messageSaveErr) {
                expect(messageSaveErr).not.to.exist;
                agent
                  .get('/api/messages-sync')
                  .expect(200)
                  .end(function (syncReadErr, syncReadRes) {
                    if (syncReadErr) return done(syncReadErr);
                    expect(syncReadRes.body.messages).to.exist;
                    expect(syncReadRes.body.users).to.exist;
                    expect(syncReadRes.body.messages[userToId.toString()]).to
                      .exist;
                    expect(
                      syncReadRes.body.messages[userToId.toString()].length,
                    ).toBe(1);
                    done();
                  });
              });
          });
      },
      function (saveErr) {
        if (typeof done === 'function') return done(saveErr);
        throw saveErr;
      },
    );
  });
  it('should not deliver shadowbanned sender messages to recipient thread', function (done) {
    userFrom.roles = ['user', 'shadowban'];
    userFrom.save().then(
      function () {
        const saveErr = null;

        expect(saveErr).not.to.exist;
        agent
          .post('/api/auth/signin')
          .send(credentials)
          .expect(200)
          .end(function (signinErr) {
            expect(signinErr).not.to.exist;
            agent
              .post('/api/messages')
              .send(message)
              .expect(200)
              .end(function (messageSaveErr) {
                expect(messageSaveErr).not.to.exist;
                const recipientAgent: TestAgent = request.agent(app);
                recipientAgent
                  .post('/api/auth/signin')
                  .send({
                    username: userTo.username,
                    password: 'password123',
                  })
                  .expect(200)
                  .end(function (recipientSigninErr) {
                    expect(recipientSigninErr).not.to.exist;
                    recipientAgent
                      .get('/api/messages/' + userFromId)
                      .expect(200)
                      .end(function (messagesGetErr, messagesGetRes) {
                        expect(messagesGetErr).not.to.exist;
                        expect(messagesGetRes.body.length).toBe(0);
                        done();
                      });
                  });
              });
          });
      },
      function (saveErr) {
        if (typeof done === 'function') return done(saveErr);
        throw saveErr;
      },
    );
  });
  it('should not deliver shadowbanned sender messages to recipient sync', function (done) {
    userFrom.roles = ['user', 'shadowban'];
    userFrom.save().then(
      function () {
        const saveErr = null;

        expect(saveErr).not.to.exist;
        agent
          .post('/api/auth/signin')
          .send(credentials)
          .expect(200)
          .end(function (signinErr) {
            expect(signinErr).not.to.exist;
            agent
              .post('/api/messages')
              .send(message)
              .expect(200)
              .end(function (messageSaveErr) {
                expect(messageSaveErr).not.to.exist;
                const recipientAgent: TestAgent = request.agent(app);
                recipientAgent
                  .post('/api/auth/signin')
                  .send({
                    username: userTo.username,
                    password: 'password123',
                  })
                  .expect(200)
                  .end(function (recipientSigninErr) {
                    expect(recipientSigninErr).not.to.exist;
                    recipientAgent
                      .get('/api/messages-sync')
                      .expect(200)
                      .end(function (syncReadErr, syncReadRes) {
                        if (syncReadErr) return done(syncReadErr);
                        expect(syncReadRes.body.messages[userFromId.toString()])
                          .not.to.exist;
                        done();
                      });
                  });
              });
          });
      },
      function (saveErr) {
        if (typeof done === 'function') return done(saveErr);
        throw saveErr;
      },
    );
  });

  it('keeps the real-life meeting checkbox private to each participant', async function () {
    await agent.post('/api/auth/signin').send(credentials).expect(200);
    await agent.get('/api/messages/not-an-id/met-in-real-life').expect(400);
    await agent
      .get(
        '/api/messages/' + new mongoose.Types.ObjectId() + '/met-in-real-life',
      )
      .expect(404);
    await agent.post('/api/messages').send(message).expect(200);

    const markerUrl = '/api/messages/' + userToId + '/met-in-real-life';
    await agent
      .get(markerUrl)
      .expect(200)
      .expect({ confirmedByMe: false, metInRealLife: false });
    const confirmMeeting = () =>
      agent.put(markerUrl).send({ metInRealLife: true });
    const [firstMember, secondMember] = [userFromId, userToId]
      .map(String)
      .sort();
    const pair = { firstMember, secondMember };

    const update = stubMethod(Relationship, 'updateOne').mockThrow(
      new Error('Write unavailable'),
    );
    try {
      await confirmMeeting().expect(500);
      expect(await Relationship.countDocuments(pair)).toBe(0);
    } finally {
      update.mockRestore();
    }

    const confirmSuccessfully = () =>
      confirmMeeting()
        .expect(200)
        .expect({ confirmedByMe: true, metInRealLife: false });
    await Promise.all([confirmSuccessfully(), confirmSuccessfully()]);
    const indexes = await Relationship.collection.indexes();
    expect(
      indexes.find(index => index.name === 'firstMember_1_secondMember_1')
        ?.unique,
    ).toBe(true);
    expect(await Relationship.countDocuments(pair)).toBe(1);
    await agent
      .get(markerUrl)
      .expect(200)
      .expect({ confirmedByMe: true, metInRealLife: false });
    await agent
      .put('/api/messages/' + userToId + '/met-in-real-life')
      .send({ metInRealLife: 'yes' })
      .expect(400)
      .expect({ message: 'metInRealLife must be a boolean.' });
    await agent
      .put('/api/messages/' + userToId + '/met-in-real-life')
      .send({ metInRealLife: false })
      .expect(200)
      .expect({ confirmedByMe: false, metInRealLife: false });

    const recipientAgent: TestAgent = request.agent(app);
    await recipientAgent
      .post('/api/auth/signin')
      .send({ username: userTo.username, password: 'password123' })
      .expect(200);
    await recipientAgent
      .get('/api/messages/' + userFromId + '/met-in-real-life')
      .expect(200)
      .expect({ confirmedByMe: false, metInRealLife: false });
  });
  it('withholds the meeting status when the other participant blocks the viewer', async () => {
    await agent.post('/api/auth/signin').send(credentials).expect(200);
    await agent.post('/api/messages').send(message).expect(200);
    await User.updateOne({ _id: userToId }, { blocked: [userFromId] });
    const url = '/api/messages/' + userToId + '/met-in-real-life';
    await agent.get(url).expect(404);
    await agent.put(url).send({ metInRealLife: true }).expect(404);
  });
  it('counts a meeting when both members published that they met', async () => {
    await agent.post('/api/auth/signin').send(credentials).expect(200);
    await agent.post('/api/messages').send(message).expect(200);
    await Experience.create({
      userFrom: userFromId,
      userTo: userToId,
      public: true,
      interactions: { met: true, guest: false, host: false },
      recommend: 'unknown',
    });

    await agent
      .get('/api/messages/' + userToId + '/met-in-real-life')
      .expect(200)
      .expect({ confirmedByMe: false, metInRealLife: false });
    const recipient = request.agent(app);
    await recipient
      .post('/api/auth/signin')
      .send({ username: userTo.username, password: 'password123' })
      .expect(200);
    const url = '/api/messages/' + userFromId + '/met-in-real-life';
    await recipient
      .get(url)
      .expect(200)
      .expect({ confirmedByMe: false, metInRealLife: false });
    await recipient
      .put(url)
      .send({ metInRealLife: true, user: userFromId })
      .expect(200)
      .expect({ confirmedByMe: true, metInRealLife: false });
    await agent
      .get('/api/messages/' + userToId + '/met-in-real-life')
      .expect(200)
      .expect({ confirmedByMe: false, metInRealLife: false });
    await Experience.create({
      userFrom: userToId,
      userTo: userFromId,
      public: true,
      interactions: { met: true, guest: false, host: false },
      recommend: 'unknown',
    });
    await agent
      .get('/api/messages/' + userToId + '/met-in-real-life')
      .expect(200)
      .expect({ confirmedByMe: true, metInRealLife: true });
    await recipient
      .get(url)
      .expect(200)
      .expect({ confirmedByMe: true, metInRealLife: true });
    await agent
      .put('/api/messages/' + userToId + '/met-in-real-life')
      .send({ metInRealLife: false })
      .expect(200)
      .expect({ confirmedByMe: false, metInRealLife: false });
    await recipient
      .get(url)
      .expect(200)
      .expect({ confirmedByMe: true, metInRealLife: false });
  });
});
