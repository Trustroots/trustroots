import { expect } from 'vitest';
import request from 'supertest';
import mongoose from 'mongoose';
import express from './../../../../config/lib/express.mts';
import * as utils from '../../../../testutils/server/data.server.testutil.mts';
import type { Application } from 'express';
import type {
  ThreadModel,
  ThreadRecord,
  UserDocument,
} from '../../../../testutils/server/model-contracts.mts';

const Thread = mongoose.model<ThreadRecord, ThreadModel>('Thread');
describe('Admin Thread CRUD tests', () => {
  let app: Application;
  let agent: ReturnType<typeof request.agent>;
  let users: UserDocument[];
  let userRegular1Id: UserDocument['_id'];
  let userRegular2Id: UserDocument['_id'];

  before(async function () {
    app = await express.init(mongoose.connection);
    agent = request.agent(app);
  });
  // Get application
  const _usersRaw = utils.generateUsers(3);
  _usersRaw[0].roles = ['user', 'admin'];
  const credentialsAdmin = {
    username: _usersRaw[0].username,
    password: _usersRaw[0].password,
  };
  const credentialsRegular = {
    username: _usersRaw[1].username,
    password: _usersRaw[1].password,
  };
  beforeEach(async () => {
    users = await utils.saveUsers(_usersRaw);
    userRegular1Id = users[1]._id;
    userRegular2Id = users[2]._id;
  });
  afterEach(utils.clearDatabase);
  beforeEach(async () => {
    const message1 = new Thread({
      content: 'test',
      notificationCount: 0,
      userFrom: userRegular1Id,
      userTo: userRegular2Id,
    });
    const message2 = new Thread({
      content: 'test',
      notificationCount: 0,
      userFrom: userRegular2Id,
      userTo: userRegular1Id,
    });
    await message1.save();
    await message2.save();
  });
  describe("Read user's threads", () => {
    it('non-authenticated users should not be allowed to read threads', (done: TestDone) => {
      agent
        .post('/api/admin/threads')
        .send({
          userId: userRegular1Id,
        })
        .expect(403)
        .end((err: Error | null, res: import('supertest').Response) => {
          expect(res.body.message).toBe('Forbidden.');
          return done(err);
        });
    });
    describe('As authenticated user...', () => {
      afterEach(async () => {
        await utils.signOut(agent);
      });
      it('non-admin users should not be allowed to read threads', async () => {
        await utils.signIn(credentialsRegular, agent);
        const { body } = await agent
          .post('/api/admin/threads')
          .send({
            userId: userRegular1Id,
          })
          .expect(403);
        expect(body.message).toBe('Forbidden.');
      });

      it('lets Support read an unreported pair without disclosing email or changing read state', async () => {
        await mongoose.connection
          .collection('users')
          .updateOne(
            { _id: userRegular1Id },
            { $set: { roles: ['user', 'support-team'] } },
          );
        const otherMember = new mongoose.Types.ObjectId();
        await mongoose.connection
          .collection('threads')
          .updateOne(
            { userFrom: userRegular2Id, userTo: userRegular1Id },
            { $set: { userTo: otherMember, read: false } },
          );
        const pair = { userFrom: otherMember, userTo: userRegular2Id };
        const { insertedId } = await mongoose.connection
          .collection('messages')
          .insertOne({
            ...pair,
            content: 'Fictional retained reply',
            created: new Date(),
            read: false,
            shadowHidden: true,
          });

        await utils.signIn(credentialsRegular, agent);
        const { body: threads } = await agent
          .post('/api/admin/threads')
          .send({ username: _usersRaw[2].username })
          .expect(200);
        const retainedThread = threads.find(
          (item: { userTo: string }) => item.userTo === otherMember.toString(),
        );
        expect(retainedThread.userToProfile).toEqual([]);
        for (const thread of threads) {
          for (const recipient of thread.userToProfile) {
            expect(recipient).not.toHaveProperty('email');
          }
        }
        const { body } = await agent
          .post('/api/admin/messages')
          .send({ user1: otherMember, user2: userRegular2Id })
          .expect(200);
        expect(body.messages[0].content).toBe('Fictional retained reply');
        const message = await mongoose.connection
          .collection('messages')
          .findOne({ _id: insertedId });
        expect(message?.read).toBe(false);
        const audit = await mongoose.connection
          .collection('auditlogs')
          .findOne({
            user: userRegular1Id,
            route: '/api/admin/messages',
            body: {
              user1: otherMember.toString(),
              user2: userRegular2Id.toString(),
            },
          });
        expect(Boolean(audit)).toBe(true);
      });

      it('admin users should be allowed to read threads by user ID', async () => {
        await utils.signIn(credentialsAdmin, agent);
        const { body } = await agent
          .post('/api/admin/threads')
          .send({
            userId: userRegular1Id,
          })
          .expect(200);
        expect(body.length).toBe(2);
        expect(body[0].userToProfile[0]._id).toBeOneOf([
          users[1]._id.toString(),
          users[2]._id.toString(),
        ]);
        expect(body[0].userToProfile[0].email).toBeOneOf([
          users[1].email,
          users[2].email,
        ]);
      });
      it('includes actual bidirectional message dates and votes for each thread', async () => {
        const thread = await Thread.findOne({
          userFrom: userRegular1Id,
          userTo: userRegular2Id,
        });
        const first = new Date('2026-10-01T08:09:10Z');
        const last = new Date('2026-10-20T18:30:45Z');
        const votedAt = new Date('2026-10-21T09:11:12Z');
        await mongoose.connection.collection('messages').insertMany([
          {
            userFrom: userRegular1Id,
            userTo: userRegular2Id,
            created: first,
            content: 'Fictional first message',
          },
          {
            userFrom: userRegular2Id,
            userTo: userRegular1Id,
            created: last,
            content: 'Fictional reply',
          },
          {
            userFrom: userRegular1Id,
            userTo: users[0]._id,
            created: new Date('2026-01-01T00:00:00Z'),
            content: 'Unrelated message',
          },
        ]);
        await mongoose.connection.collection('referencethreads').insertOne({
          thread: thread!._id,
          userFrom: userRegular2Id,
          userTo: userRegular1Id,
          reference: 'no',
          created: votedAt,
        });
        await utils.signIn(credentialsAdmin, agent);
        const { body } = await agent
          .post('/api/admin/threads')
          .send({ username: _usersRaw[1].username })
          .expect(200);
        for (const item of body) {
          expect(item.firstMessage).toBe(first.toISOString());
          expect(item.lastMessage).toBe(last.toISOString());
        }
        const voted = body.find(
          (item: { _id: string }) => item._id === thread!._id.toString(),
        );
        expect(voted.votes.length).toBe(1);
        expect(voted.votes[0].reference).toBe('no');
        expect(voted.votes[0].created).toBe(votedAt.toISOString());
        expect(voted.votes[0].userFrom).toBe(userRegular2Id.toString());
        expect(
          body.find(
            (item: { _id: string }) => item._id !== thread!._id.toString(),
          ).votes.length,
        ).toBe(0);
      });
      it('admin users should get an error for an invalid user ID', async () => {
        await utils.signIn(credentialsAdmin, agent);
        const { body } = await agent
          .post('/api/admin/threads')
          .send({
            userId: 'not-a-valid-id',
          })
          .expect(400);
        expect(body.message).toBe('Cannot interpret id.');
      });
      it('admin users should get an error when no user is provided', async () => {
        await utils.signIn(credentialsAdmin, agent);
        const { body } = await agent
          .post('/api/admin/threads')
          .send({})
          .expect(400);
        expect(body.message).toBe('Cannot interpret id.');
      });
      it('admin users should be allowed to read threads by username', async () => {
        await utils.signIn(credentialsAdmin, agent);
        const { body } = await agent
          .post('/api/admin/threads')
          .send({
            username: _usersRaw[1].username,
          })
          .expect(200);
        expect(body.length).toBe(2);
        expect(body[0].userToProfile[0].username).toBeOneOf([
          users[1].username,
          users[2].username,
        ]);
      });
    });
  });
});
