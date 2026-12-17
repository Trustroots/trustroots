import { expect } from 'vitest';
import request from 'supertest';
import { differenceInHours, sub } from 'date-fns';
import mongoose from 'mongoose';
import express from './../../../../config/lib/express.mts';
import * as utils from '../../../../testutils/server/data.server.testutil.mts';
import type {
  Credentials,
  MessageModel,
  MessageRecord,
  ReferenceThreadModel,
  ReferenceThreadRecord,
  TestAgent,
  TestExpressApp,
  ThreadModel,
  ThreadRecord,
  UserModel,
  UserModelDocument,
  UserRecord,
} from '../../../../testutils/server/model-contracts.mts';

const User = mongoose.model<UserRecord, UserModel>('User');
const Message = mongoose.model<MessageRecord, MessageModel>('Message');
const Thread = mongoose.model<ThreadRecord, ThreadModel>('Thread');
const ReferenceThread = mongoose.model<
  ReferenceThreadRecord,
  ReferenceThreadModel
>('ReferenceThread');

/**
 * Globals
 */
let app: TestExpressApp;
let agent: TestAgent;
let userFrom: UserModelDocument;
let referenceUserFromId: UserModelDocument['_id'];
let referenceUserFromCredentials: Credentials;
let userTo: UserModelDocument;
let referenceUserToId: UserModelDocument['_id'];
let userNonPublic: UserModelDocument;
let referenceUserNonPublicId: UserModelDocument['_id'];
let referenceUserNonpublicCredentials: Credentials;
let referenceThread: Omit<
  ReferenceThreadRecord,
  'thread' | 'userFrom' | 'userTo'
> &
  Partial<Pick<ReferenceThreadRecord, 'thread' | 'userFrom' | 'userTo'>>;
let message: Omit<MessageRecord, 'userFrom' | 'userTo'> & {
  userFrom: MessageRecord['userFrom'] | null;
  userTo: MessageRecord['userTo'] | null;
  notified: boolean;
};
let thread: Omit<ThreadRecord, 'message' | 'userFrom' | 'userTo'> & {
  message: ThreadRecord['message'] | null;
  userFrom: ThreadRecord['userFrom'] | null;
  userTo: ThreadRecord['userTo'] | null;
};
let threadId: import('mongoose').Types.ObjectId;
let threadNonpublicId: import('mongoose').Types.ObjectId;

/**
 * Message routes tests
 */
describe('Reference Thread CRUD tests', function () {
  before(function (done) {
    (async () => {
      // Get application
      app = await express.init(mongoose.connection);
      agent = request.agent(app);
      done();
    })().catch(done);
  });
  beforeEach(function (done) {
    // Create userFrom credentials
    referenceUserFromCredentials = {
      username: 'userfrom',
      password: 'password123!',
    };
    referenceUserNonpublicCredentials = {
      username: 'usernonpublic',
      password: 'password123!',
    };
    userFrom = new User({
      firstName: 'Full',
      lastName: 'Name',
      displayName: 'Full Name',
      email: 'user_from@test.com',
      username: referenceUserFromCredentials.username,
      password: referenceUserFromCredentials.password,
      provider: 'local',
      public: true,
    });
    userTo = new User({
      firstName: 'Full',
      lastName: 'Name',
      displayName: 'Full Name',
      email: 'user_to@test.com',
      username: 'userto',
      password: 'password123!',
      provider: 'local',
      public: true,
    });
    userNonPublic = new User({
      firstName: 'Full',
      lastName: 'Name',
      displayName: 'Full Name',
      email: 'userNonPublic@test.com',
      username: referenceUserNonpublicCredentials.username,
      password: referenceUserNonpublicCredentials.password,
      provider: 'local',
      public: false,
    });
    message = {
      content: 'Lorem ipsum',
      notified: true,
      userTo: null,
      userFrom: null,
      read: true,
      created: new Date(),
    };
    thread = {
      message: null,
      userTo: null,
      userFrom: null,
      read: true,
      updated: new Date(),
    };
    referenceThread = {
      // thread: null,
      // userFrom: null,
      // userTo: null,
      reference: 'yes',
      created: new Date(),
    };

    // Create users, messages and prepare references

    (async () => {
      referenceUserNonPublicId = (
        await utils.saveUserWithCachedPassword(userNonPublic)
      )._id;
      referenceUserFromId = (await utils.saveUserWithCachedPassword(userFrom))
        ._id;
      referenceUserToId = (await utils.saveUserWithCachedPassword(userTo))._id;
      referenceThread.userTo = referenceUserToId;
      // The reference author receives the messages in both conversations.
      message.userTo = referenceUserFromId;
      message.userFrom = referenceUserToId;
      thread.userTo = referenceUserFromId;
      thread.userFrom = referenceUserToId;
      thread.message = (await new Message(message).save())._id;
      threadId = (await new Thread(thread).save())._id;
      message.userTo = referenceUserNonPublicId;
      thread.userTo = referenceUserNonPublicId;
      thread.message = (await new Message(message).save())._id;
      threadNonpublicId = (await new Thread(thread).save())._id;
    })().then(() => done(), done);
  });
  afterEach(utils.clearDatabase);
  it("does not expose another member's reference thread", async () => {
    referenceThread.userFrom = referenceUserNonPublicId;
    referenceThread.thread = threadNonpublicId;
    await new ReferenceThread(referenceThread).save();

    await agent
      .post('/api/auth/signin')
      .send(referenceUserFromCredentials)
      .expect(200);
    const response = await agent
      .get('/api/references-thread/' + referenceUserToId)
      .expect(404);
    expect(response.body.message).toBe('Not found.');
    expect(response.body.allowCreatingReference).toBe(true);

    await agent
      .post('/api/auth/signin')
      .send(referenceUserNonpublicCredentials)
      .expect(200);
    const participantResponse = await agent
      .get('/api/references-thread/' + referenceUserToId)
      .expect(200);
    expect(participantResponse.body.userFrom).toBe(
      referenceUserNonPublicId.toString(),
    );
    expect(participantResponse.body.thread).toBe(threadNonpublicId.toString());
  });
  it('should not be able to create reference if not logged in', function (done) {
    agent
      .post('/api/references-thread')
      .send(referenceThread)
      .expect(403)
      .end(function (referenceSaveErr, referenceSaveRes) {
        expect(referenceSaveRes.body.message).toBe('Forbidden.');

        // Call the assertion callback
        return done(referenceSaveErr);
      });
  });
  it('should not be able to create reference for myself', function (done) {
    agent
      .post('/api/auth/signin')
      .send(referenceUserFromCredentials)
      .expect(200)
      .end(function (signinErr) {
        // Handle signin error
        if (signinErr) return done(signinErr);

        // Save a new reference
        referenceThread.userTo = referenceUserFromId;
        agent
          .post('/api/references-thread')
          .send(referenceThread)
          .expect(400)
          .end(function (referenceSaveErr, referenceSaveRes) {
            // Handle reference save error
            if (referenceSaveErr) return done(referenceSaveErr);
            expect(referenceSaveRes.body.message).toBe(
              'Thread does not exist.',
            );
            return done();
          });
      });
  });
  it('should be able to create reference if logged in', function (done) {
    agent
      .post('/api/auth/signin')
      .send(referenceUserFromCredentials)
      .expect(200)
      .end(function (signinErr) {
        // Handle signin error
        if (signinErr) return done(signinErr);

        // Save a new reference
        agent
          .post('/api/references-thread')
          .send(referenceThread)
          .expect(200)
          .end(function (referenceSaveErr, referenceSaveRes) {
            // Handle reference save error
            if (referenceSaveErr) return done(referenceSaveErr);
            expect(referenceSaveRes.body.userFrom).toBe(
              referenceUserFromId.toString(),
            );
            expect(referenceSaveRes.body.userTo).toBe(
              referenceUserToId.toString(),
            );
            expect(referenceSaveRes.body.thread).toBe(threadId.toString());
            expect(referenceSaveRes.body.reference).toBe('yes');
            expect(referenceSaveRes.body.created).to.exist;
            return done();
          });
      });
  });
  it('should be able to create two references and receive only latest one when reading', function (done) {
    agent
      .post('/api/auth/signin')
      .send(referenceUserFromCredentials)
      .expect(200)
      .end(function (signinErr) {
        // Handle signin error
        if (signinErr) return done(signinErr);
        referenceThread.reference = 'yes';
        referenceThread.userFrom = referenceUserFromId;
        referenceThread.thread = threadId;

        // Set date to past for reference to be saved directly to the DB:
        referenceThread.created = sub(new Date(), {
          hours: 24,
        });

        // Save 1st new reference ("yes") directly to the DB:
        new ReferenceThread(referenceThread).save().then(
          function () {
            const referenceThreadErr = null;

            if (referenceThreadErr) return done(referenceThreadErr);

            // Save 2st new reference ("no") via API
            referenceThread.reference = 'no';
            agent
              .post('/api/references-thread')
              .send(referenceThread)
              .expect(200)
              .end(function (referenceSaveErr) {
                // Handle reference save error
                if (referenceSaveErr) return done(referenceSaveErr);

                // Check DB has two entries
                ReferenceThread.find({
                  userFrom: referenceUserFromId,
                })
                  .sort('-created') // Latest first
                  .exec()
                  .then(function (referenceThreadFindRes) {
                    const referenceThreadFindErr = null;

                    if (referenceThreadFindErr) return done(referenceSaveErr);

                    // We should have two references
                    expect(referenceThreadFindRes.length).toBe(2);

                    // They should be identical...
                    expect(referenceThreadFindRes[0].userTo.toString()).toBe(
                      referenceThreadFindRes[1].userTo.toString(),
                    );
                    expect(referenceThreadFindRes[0].userFrom.toString()).toBe(
                      referenceThreadFindRes[1].userFrom.toString(),
                    );
                    expect(referenceThreadFindRes[0].thread.toString()).toBe(
                      referenceThreadFindRes[1].thread.toString(),
                    );

                    // Apart from this:
                    expect(referenceThreadFindRes[0].reference).toBe('no');
                    expect(referenceThreadFindRes[1].reference).toBe('yes');

                    // Dates should have ~24h difference (when rounded, there might be a few seconds extra due time it takes to run tests)
                    expect(
                      differenceInHours(
                        new Date(),
                        referenceThreadFindRes[1].created!,
                      ),
                    ).toBe(24);

                    // Read reference
                    agent
                      .get('/api/references-thread/' + referenceUserToId)
                      .expect(200)
                      .end(function (referenceReadErr, referenceReadRes) {
                        if (referenceReadErr) return done(referenceReadErr);
                        expect(referenceReadRes.body.userFrom).toBe(
                          referenceUserFromId.toString(),
                        );
                        expect(referenceReadRes.body.userTo).toBe(
                          referenceUserToId.toString(),
                        );
                        expect(referenceReadRes.body.thread).toBe(
                          threadId.toString(),
                        );
                        expect(referenceReadRes.body.reference).toBe('no');
                        expect(referenceReadRes.body.created).to.exist;

                        // Call the assertion callback
                        return done();
                      });
                  })
                  .catch(function (referenceThreadFindErr) {
                    if (typeof done === 'function')
                      return done(referenceThreadFindErr);
                    throw referenceThreadFindErr;
                  });
              });
          },
          function (referenceThreadErr) {
            if (typeof done === 'function') return done(referenceThreadErr);
            throw referenceThreadErr;
          },
        );
      });
  });
});
