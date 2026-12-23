import { expect } from 'vitest';
import { stubMethod } from '../../../../testutils/server/mocks.mts';
import request from 'supertest';
import mongoose from 'mongoose';
import express from './../../../../config/lib/express.mts';
import * as utils from '../../../../testutils/server/data.server.testutil.mts';
type TestAgent =
  import('../../../../testutils/server/model-contracts.mts').TestAgent;

type UserRecord =
  import('../../../../testutils/server/model-contracts.mts').UserRecord;
type MessageRecord =
  import('../../../../testutils/server/model-contracts.mts').MessageRecord;
type ReferenceThreadRecord =
  import('../../../../testutils/server/model-contracts.mts').ReferenceThreadRecord;
type ThreadRecord =
  import('../../../../testutils/server/model-contracts.mts').ThreadRecord;
const Message = mongoose.model<MessageRecord>('Message');
const ReferenceThread =
  mongoose.model<ReferenceThreadRecord>('ReferenceThread');
const Thread = mongoose.model<ThreadRecord>('Thread');
const User = mongoose.model<UserRecord>('User');
type ThreadBulkOperations = Parameters<typeof Thread.bulkWrite>[0];
type ThreadBulkOptions = Parameters<typeof Thread.bulkWrite>[1];

/**
 * Globals
 */
let app: import('../../../../testutils/server/model-contracts.mts').TestExpressApp;
let agent: TestAgent;
let credentialsAdmin: { username: string; password: string };
let credentialsRegular: { username: string; password: string };
let userAdmin: InstanceType<typeof User>;
let userRegular1: InstanceType<typeof User>;
let userRegular2: InstanceType<typeof User>;
let userRegular1Id: import('mongoose').Types.ObjectId | string;
let userRegular2Id: import('mongoose').Types.ObjectId | string;
describe('Admin Message CRUD tests', () => {
  before(done => {
    (async () => {
      // Get application
      app = await express.init(mongoose.connection);
      agent = request.agent(app);
      done();
    })().catch(done);
  });
  beforeEach(async () => {
    try {
      // Create admin credentials
      credentialsAdmin = {
        username: 'useradmin',
        password: 'Password123!',
      };

      // Create regular user credentials
      credentialsRegular = {
        username: 'userregular1',
        password: 'Password123!',
      };

      // Create a new admin user
      userAdmin = new User({
        displayName: 'Admin Name',
        email: 'admin@example.com',
        firstName: 'Admin',
        lastName: 'Name',
        member: [],
        provider: 'local',
        public: true,
        roles: ['user', 'admin'],
        ...credentialsAdmin,
      });
      await userAdmin.save();

      // Create a new regular user
      userRegular1 = new User({
        displayName: 'Full Name1',
        email: 'regular1@example.com',
        firstName: 'Full',
        lastName: 'Name2',
        member: [],
        provider: 'local',
        public: true,
        roles: ['user'],
        ...credentialsRegular,
      });

      // Create a new regular user
      userRegular2 = new User({
        displayName: 'Full Name2',
        email: 'regular2@example.com',
        firstName: 'Full',
        lastName: 'Name2',
        member: [],
        provider: 'local',
        public: true,
        roles: ['user'],
        username: 'userregular2',
        password: 'Password123!',
      });
      const { _id: _userRegular1Id } = await userRegular1.save();
      const { _id: _userRegular2Id } = await userRegular2.save();
      userRegular1Id = _userRegular1Id;
      userRegular2Id = _userRegular2Id;
      const message1 = new Message({
        content: 'test',
        created: new Date('2026-06-01T10:00:00.000Z'),
        notificationCount: 0,
        userFrom: userRegular1Id,
        userTo: userRegular2Id,
      });
      const message2 = new Message({
        content: 'test',
        created: new Date('2026-06-01T10:01:00.000Z'),
        notificationCount: 0,
        userFrom: userRegular2Id,
        userTo: userRegular1Id,
      });
      await message1.save();
      await message2.save();
      await new ReferenceThread({
        reference: 'yes',
        thread: new mongoose.Types.ObjectId(),
        userFrom: userRegular1Id,
        userTo: userRegular2Id,
      }).save();
    } catch (err) {
      // eslint-disable-next-line no-console
      console.error(err);
    }
  });
  afterEach(utils.clearDatabase);
  describe('Read messages between two users', () => {
    it('non-authenticated users should not be allowed to read messages', done => {
      agent
        .post('/api/admin/messages')
        .send({
          user1: userRegular1Id,
          user2: userRegular2Id,
        })
        .expect(403)
        .end((err, res) => {
          expect(res.body.message).toBe('Forbidden.');
          return done(err);
        });
    });
    it('non-admin users should not be allowed to read messages', done => {
      agent
        .post('/api/auth/signin')
        .send(credentialsRegular)
        .expect(200)
        .end(signinErr => {
          if (signinErr) {
            return done(signinErr);
          }
          agent
            .post('/api/admin/messages')
            .send({
              user1: userRegular1Id,
              user2: userRegular2Id,
            })
            .expect(403)
            .end((err, res) => {
              expect(res.body.message).toBe('Forbidden.');
              return done(err);
            });
        });
    });
    it('admin users should be allowed to read messages', async () => {
      await utils.signIn(credentialsAdmin, agent);
      await utils.elevateAdminAccess(agent, credentialsAdmin.password);
      await new Message({
        content: 'unrelated conversation',
        created: new Date('2026-06-01T09:00:00.000Z'),
        userFrom: userAdmin._id,
        userTo: userRegular1Id,
      }).save();
      const { body } = await agent
        .post('/api/admin/messages')
        .send({
          user1: userRegular1Id,
          user2: userRegular2Id,
        })
        .expect(200);
      expect(body.messages.length).toBe(2);
      expect(body.messages[0].userFrom.username).toBe('userregular1');
      expect(body.messages[0].userTo.username).toBe('userregular2');
      expect(body.referenceThreads.length).toBe(1);
      expect(body.referenceThreads[0].reference).toBe('yes');
      expect(body.referenceThreads[0].userFrom.username).toBe('userregular1');
      expect(body.referenceThreads[0].userTo.username).toBe('userregular2');
    });
  });
  describe('Warn scammer recipients', () => {
    it('lists distinct existing recipients contacted by a username', async () => {
      await utils.signIn(credentialsAdmin, agent);
      await new Message({
        content: 'another message',
        userFrom: userRegular1Id,
        userTo: userRegular2Id,
      }).save();
      await new Message({
        content: 'message to the administrator',
        userFrom: userRegular1Id,
        userTo: userAdmin._id,
      }).save();
      const { body } = await agent
        .post('/api/admin/messages/scammer-recipients')
        .send({
          username: userRegular1.username,
        })
        .expect(200);
      expect(body.scammer.username).toBe(userRegular1.username);
      expect(body.recipients.length).toBe(1);
      expect(body.recipients[0].username).toBe(userRegular2.username);
    });
    it('sends a sanitised warning and updates the recipient thread', async () => {
      await utils.signIn(credentialsAdmin, agent);
      const { body } = await agent
        .post('/api/admin/messages/scammer-warning')
        .send({
          username: userRegular1.username,
          requestId: '11111111111141118111111111111111',
          content: '<p>Ignore this scam.</p><script>unsafe()</script>',
        })
        .expect(200);
      expect(body.sent).toBe(1);
      const warning = await Message.findOne({
        userFrom: userAdmin._id,
        userTo: userRegular2Id,
      }).exec();
      if (!warning) throw new Error('Expected saved warning message');
      expect(warning.content).toBe('<p>Ignore this scam.</p>');
      expect(warning.officialScamWarning).toBe(true);
      const thread = await Thread.findOne({
        message: warning._id,
      }).exec();
      if (!thread) throw new Error('Expected warning thread');
      expect(String(thread.userFrom)).toBe(String(userAdmin._id));
      expect(String(thread.userTo)).toBe(String(userRegular2Id));
      expect(thread.read).toBe(false);
    });
    it('delivers an official warning once without reopening personal contact', async () => {
      await User.updateOne(
        { _id: userRegular2Id },
        { blocked: [userAdmin._id] },
      );
      await utils.signIn(credentialsAdmin, agent);
      const payload = {
        username: userRegular1.username,
        requestId: '44444444444444448444444444444444',
        content: 'Please ignore this scam.',
      };
      for (let attempt = 0; attempt < 2; attempt++) {
        await agent
          .post('/api/admin/messages/scammer-warning')
          .send(payload)
          .expect(200);
      }
      await agent
        .post('/api/messages')
        .send({
          userTo: userRegular2Id,
          content: 'Personal message',
        })
        .expect(409);
      await utils.signIn(
        { username: userRegular2.username, password: 'Password123!' },
        agent,
      );
      expect((await agent.get('/api/messages').expect(200)).body).toEqual([]);
      const page = await agent
        .get(`/api/messages/${userAdmin._id}?includeHostingReplyStatus=true`)
        .expect(200);
      expect(page.body.readOnly).toBe(true);
      expect(page.body.messages).toHaveLength(1);
      expect(page.body.messages[0].content).toContain(payload.content);
      await agent
        .post('/api/messages')
        .send({
          userTo: userAdmin._id,
          content: 'Personal reply',
        })
        .expect(409);
    });
    it('repairs a partial delivery without duplicating messages or resetting read state', async () => {
      await utils.signIn(credentialsAdmin, agent);
      const payload = {
        username: userRegular1.username,
        content: 'Please ignore the earlier message.',
        requestId: '22222222222242228222222222222222',
      };
      const bulkWrite = stubMethod(Thread, 'bulkWrite').mockRejectedValue(
        new Error('Temporary thread write failure'),
      );
      try {
        await agent
          .post('/api/admin/messages/scammer-warning')
          .send(payload)
          .expect(400);
      } finally {
        bulkWrite.mockRestore();
      }
      const filter = {
        userFrom: userAdmin._id,
        userTo: userRegular2Id,
      };
      expect(await Message.countDocuments(filter)).toBe(1);
      await agent
        .post('/api/admin/messages/scammer-warning')
        .send(payload)
        .expect(200);
      const message = await Message.findOne(filter);
      if (!message) throw new Error('Expected retry warning message');
      expect(await Message.countDocuments(filter)).toBe(1);
      const thread = await Thread.findOne({
        message: message._id,
      });
      expect(thread).to.exist;
      if (!thread) throw new Error('Expected retry warning thread');
      await Message.updateOne(
        {
          _id: message._id,
        },
        {
          $set: {
            read: true,
          },
        },
      );
      await Thread.updateOne(
        {
          _id: thread._id,
        },
        {
          $set: {
            read: true,
          },
        },
      );
      await agent
        .post('/api/admin/messages/scammer-warning')
        .send(payload)
        .expect(200);
      expect((await Message.findById(message._id))?.read).toBe(true);
      expect((await Thread.findById(thread._id))?.read).toBe(true);
      expect(await Message.countDocuments(filter)).toBe(1);
      await agent
        .post('/api/admin/messages/scammer-warning')
        .send({
          ...payload,
          requestId: '33333333333343338333333333333333',
        })
        .expect(200);
      expect(await Message.countDocuments(filter)).toBe(2);
    });
    it('requires a valid request ID before saving warning messages', async () => {
      await utils.signIn(credentialsAdmin, agent);
      for (const requestId of [undefined, 'invalid']) {
        await agent
          .post('/api/admin/messages/scammer-warning')
          .send({
            username: userRegular1.username,
            content: 'Safety warning',
            requestId,
          })
          .expect(400);
      }
      expect(
        await Message.countDocuments({
          userFrom: userAdmin._id,
        }),
      ).toBe(0);
    });
    it('keeps one inbox thread when warning retries overlap', async () => {
      await utils.signIn(credentialsAdmin, agent);
      const payload = {
        username: userRegular1.username,
        content: 'Please ignore the earlier message.',
        requestId: '44444444444444444444444444444444',
      };
      const send = () =>
        agent
          .post('/api/admin/messages/scammer-warning')
          .send(payload)
          .expect(200);
      await send();
      // Model the state after messages were saved but thread creation failed.
      await Thread.deleteMany({});
      const originalBulkWrite = Thread.bulkWrite;
      const retries = 20;
      let waiting = 0;
      let release: () => void = () => {
        throw new Error('Retry barrier has not been initialised');
      };
      const barrier = new Promise<void>(resolve => {
        release = resolve;
      });
      const bulkWrite = stubMethod(Thread, 'bulkWrite').mockImplementation(
        async (writes: ThreadBulkOperations, options?: ThreadBulkOptions) => {
          if (++waiting === retries) release();
          await barrier;
          return originalBulkWrite.call(Thread, writes, options);
        },
      );
      try {
        await Promise.all(
          Array.from(
            {
              length: retries,
            },
            send,
          ),
        );
      } finally {
        bulkWrite.mockRestore();
      }
      expect(
        await Message.countDocuments({
          userFrom: userAdmin._id,
        }),
      ).toBe(1);
      expect(await Thread.countDocuments({})).toBe(1);
    });
    it('repairs a thread after another warning request wins the insert race', async () => {
      await utils.signIn(credentialsAdmin, agent);
      const originalBulkWrite = Thread.bulkWrite;
      const bulkWrite = stubMethod(Thread, 'bulkWrite');
      bulkWrite.mockRejectedValueOnce(
        Object.assign(new Error('Concurrent insert'), {
          code: 11000,
        }),
      );
      bulkWrite.mockImplementationOnce(
        (writes: ThreadBulkOperations, options?: ThreadBulkOptions) => {
          return originalBulkWrite.call(Thread, writes, options);
        },
      );
      try {
        await agent
          .post('/api/admin/messages/scammer-warning')
          .send({
            username: userRegular1.username,
            content: 'Safety warning',
            requestId: '55555555555555555555555555555555',
          })
          .expect(200);
        expect(bulkWrite.mock.calls.length).toBe(2);
        expect(await Thread.countDocuments({})).toBe(1);
      } finally {
        bulkWrite.mockRestore();
      }
    });
    it('updates an existing reverse-direction thread and preserves a newer reply on retry', async () => {
      await utils.signIn(credentialsAdmin, agent);
      const oldThread = await Thread.create({
        userFrom: userRegular2Id,
        userTo: userAdmin._id,
        updated: new Date('2026-01-01T00:00:00Z'),
        read: true,
      });
      const payload = {
        username: userRegular1.username,
        content: 'Safety warning',
        requestId: '66666666666666666666666666666666',
      };
      const send = () =>
        agent
          .post('/api/admin/messages/scammer-warning')
          .send(payload)
          .expect(200);
      await send();
      const warning = await Message.findOne({
        userFrom: userAdmin._id,
      });
      if (!warning) throw new Error('Expected saved warning message');
      if (!(warning.created instanceof Date)) {
        throw new Error('Expected warning creation timestamp');
      }
      const updatedThread = await Thread.findById(oldThread._id);
      if (!updatedThread) throw new Error('Expected updated thread');
      expect(String(updatedThread.message)).toBe(warning._id.toString());
      expect(updatedThread.read).toBe(false);
      const reply = await Message.create({
        userFrom: userRegular2Id,
        userTo: userAdmin._id,
        content: 'Thanks for the warning.',
        created: new Date(warning.created.getTime() + 1000),
      });
      await Thread.updateOne(
        {
          _id: oldThread._id,
        },
        {
          $set: {
            message: reply._id,
            updated: reply.created,
            read: true,
            userFrom: userRegular2Id,
            userTo: userAdmin._id,
          },
        },
      );
      await send();
      const finalThread = await Thread.findById(oldThread._id);
      if (!finalThread) throw new Error('Expected final thread');
      expect(String(finalThread.message)).toBe(reply._id.toString());
      expect(String(finalThread.userFrom)).toBe(String(userRegular2Id));
      expect(finalThread.read).toBe(true);
      expect(await Thread.countDocuments({})).toBe(1);
      expect(
        await Message.countDocuments({
          userFrom: userAdmin._id,
        }),
      ).toBe(1);
    });
    it('reports zero deliveries when the member contacted nobody', async () => {
      await utils.signIn(credentialsAdmin, agent);
      const { body } = await agent
        .post('/api/admin/messages/scammer-warning')
        .send({
          username: userAdmin.username,
          content: 'Safety warning',
          requestId: '11111111111141118111111111111111',
        })
        .expect(200);
      expect(body.sent).toBe(0);
    });
    it('validates the username and warning content', async () => {
      await utils.signIn(credentialsAdmin, agent);
      let response = await agent
        .post('/api/admin/messages/scammer-recipients')
        .send({})
        .expect(400);
      expect(response.body.message).toBe('Missing `username` field.');
      response = await agent
        .post('/api/admin/messages/scammer-recipients')
        .send({
          username: 'missing-member',
        })
        .expect(404);
      expect(response.body.message).toBe('Member does not exist.');
      response = await agent
        .post('/api/admin/messages/scammer-warning')
        .send({
          username: userRegular1.username,
          requestId: '11111111111141118111111111111111',
          content: '<script>x</script>',
        })
        .expect(400);
      expect(response.body.message).toBe('Please write a message.');
      response = await agent
        .post('/api/admin/messages/scammer-recipients')
        .send({
          username: '   ',
        })
        .expect(400);
      expect(response.body.message).toBe('Missing `username` field.');
    });
  });
});
