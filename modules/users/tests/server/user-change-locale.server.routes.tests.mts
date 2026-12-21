import { expect } from 'vitest';
import mongoose from 'mongoose';
import request from 'supertest';
import * as utils from '../../../../testutils/server/data.server.testutil.mts';
import express from '../../../../config/lib/express.mts';
import type {
  UserModel,
  UserRecord,
} from '../../../../testutils/server/model-contracts.mts';

const User = mongoose.model<UserRecord, UserModel>('User');
const publicUsers = utils.generateUsers(1, { public: true });
const nonpublicUsers = utils.generateUsers(1, {
  public: false,
});
nonpublicUsers[0].username = 'nonpublic';
nonpublicUsers[0].email = 'nonpublic@example.com';
const appPromise = express.init(mongoose.connection);
let agent: ReturnType<typeof request.agent>;

before(async function () {
  agent = request.agent(await appPromise);
});
describe('User account: change locale', () => {
  let users: Awaited<ReturnType<typeof utils.saveUsers>>;

  // save users
  beforeEach(async () => {
    users = await utils.saveUsers([...publicUsers, ...nonpublicUsers]);
  });
  afterEach(utils.clearDatabase);
  context('logged in', () => {
    beforeEach(async () => {
      await utils.signIn(publicUsers[0], agent);
    });
    afterEach(async () => {
      await utils.signOut(agent);
    });
    context('valid value', () => {
      it('200 and save the new locale to user model', async () => {
        const { username } = users[0];
        const userBefore = await User.findOne({
          username,
        }).lean();
        expect(userBefore).toHaveProperty('locale', '');
        const { body } = await agent
          .put('/api/users')
          .send({
            locale: 'cs',
          })
          .expect(200);
        expect(body).toHaveProperty('locale', 'cs');
        const userAfter = await User.findOne({
          username,
        }).lean();
        expect(userAfter).toHaveProperty('locale', 'cs');
      });
    });
    context('invalid value', () => {
      it('[number] 400', async () => {
        await agent
          .put('/api/users')
          .send({
            locale: 1111,
          })
          .expect(400);
      });
      it('[invalid string] 400', async () => {
        await agent
          .put('/api/users')
          .send({
            locale: 'invalid string',
          })
          .expect(400);
      });
    });
  });
  context('logged in as nonpublic user', () => {
    beforeEach(async () => {
      await utils.signIn(nonpublicUsers[0], agent);
    });
    afterEach(async () => {
      await utils.signOut(agent);
    });
    it('can update, too', async () => {
      const { username } = nonpublicUsers[0];
      const userBefore = await User.findOne({
        username,
      }).lean();
      expect(userBefore).toHaveProperty('locale', '');
      await agent
        .put('/api/users')
        .send({
          locale: 'en',
        })
        .expect(200);
      const userAfter = await User.findOne({
        username,
      }).lean();
      expect(userAfter).toHaveProperty('locale', 'en');
    });
  });
});
describe('User account: read locale', () => {
  const publicUsers = utils.generateUsers(2, {
    public: true,
    locale: 'en',
  });

  // save users
  beforeEach(async () => {
    await utils.saveUsers(publicUsers);
  });
  afterEach(utils.clearDatabase);
  context('logged in', () => {
    beforeEach(async () => {
      await utils.signIn(publicUsers[0], agent);
    });
    afterEach(async () => {
      await utils.signOut(agent);
    });
    it("response body of /api/users/:username shouldn't include locale", async () => {
      const otherUser = publicUsers[1];
      const { body } = await agent
        .get(`/api/users/${otherUser.username}`)
        .expect(200);
      expect(body).not.toHaveProperty('locale');
    });
  });
});
