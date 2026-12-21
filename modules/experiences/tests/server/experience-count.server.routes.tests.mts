import { expect } from 'vitest';
import type { ExperienceDataEntry } from '../../../../testutils/common/data.common.testutil.mts';
import type {
  TestAgent,
  TestExpressApp,
  UserDocument,
} from '../../../../testutils/server/model-contracts.mts';
import mongoose from 'mongoose';
import request from 'supertest';
import * as utils from '../../../../testutils/server/data.server.testutil.mts';
import express from './../../../../config/lib/express.mts';
describe('Read count of experiences received by user', () => {
  let app: TestExpressApp;
  let agent: TestAgent;
  before(async function () {
    app = await express.init(mongoose.connection);
    agent = request.agent(app);
  });
  // GET /experiences/count?userTo=:UserId

  let users: UserDocument[];
  const _usersPublic = utils.generateUsersWithSharedPassword(6, {
    public: true,
  });
  const _usersPrivate = utils.generateUsersWithSharedPassword(3, {
    public: false,
  });
  const _users = [..._usersPublic, ..._usersPrivate];

  /**
   * array of [userFrom, userTo, values]
   *
   * Overview of the experienceData
   * - row: userFrom - index of user within array of users provided to utils.generateExperiences()
   * - column: userTo - same as row
   * - T: experience exists and is public
   * - F: experience exists and is not public
   * - .: experience doesn't exist
   *
   *   0 1 2 3 4 5
   * 0 . T T F F T
   * 1 T . T T . T
   * 2 T . . T F T
   * 3 T . F . . .
   * 4 F . . . . .
   * 5 T . . . . .
   */
  const experienceData: ExperienceDataEntry[] = [
    [0, 1],
    [0, 2],
    [
      0,
      3,
      {
        public: false,
      },
    ],
    [
      0,
      4,
      {
        public: false,
      },
    ],
    [0, 5],
    [1, 0],
    [1, 2],
    [1, 3],
    [1, 5],
    [2, 0],
    [2, 3],
    [
      2,
      4,
      {
        public: false,
      },
    ],
    [2, 5],
    [3, 0],
    [
      3,
      2,
      {
        public: false,
      },
    ],
    [
      4,
      0,
      {
        public: false,
      },
    ],
    [5, 0],
  ];
  const credentialsPublic = {
    username: _usersPublic[0].username,
    password: _usersPublic[0].password,
  };
  beforeEach(async () => {
    users = await utils.saveUsersWithCachedPasswords(
      _users.map(user => ({
        ...user,
        username: user.username,
        password: user.password,
      })),
    );
    const _experiences = utils.generateExperiences(users, experienceData);
    await utils.saveExperiences(_experiences);
  });
  afterEach(utils.clearDatabase);
  context('logged in as public user', () => {
    beforeEach(async () => {
      await utils.signIn(credentialsPublic, agent);
    });
    afterEach(async () => {
      await utils.signOut(agent);
    });
    it('respond with all public experiences to userTo', async () => {
      const { body } = await agent
        .get(`/api/experiences/count?userTo=${users[2]._id}`)
        .expect(200);

      // user2 has received 2 public and 1 non-public experience
      expect(body.count).toBe(2);
      expect(body.hasPending).not.to.exist;
    });
    it('private experiences are included when own profile', async () => {
      const { body } = await agent
        .get(`/api/experiences/count?userTo=${users[0]._id}`)
        .expect(200);
      expect(body.count).toBe(5);
      expect(body.hasPending).toBe(true);
    });
    it('does not count removed experiences', async () => {
      await mongoose
        .model('Experience')
        .updateOne(
          { userFrom: users[0]._id, userTo: users[2]._id },
          { $set: { removedAt: new Date() } },
        );

      const { body } = await agent
        .get(`/api/experiences/count?userTo=${users[2]._id}`)
        .expect(200);

      expect(body.count).toBe(1);
    });
    it('[no params] 400 and error', async () => {
      const { body } = await agent.get('/api/experiences/count').expect(400);
      expect(body.message).toBe('Missing or invalid `userTo` request param');
    });
    it('[invalid params] 400 and error', async () => {
      const { body } = await agent
        .get('/api/experiences/count?userTo=1')
        .expect(400);
      expect(body.message).toBe('Missing or invalid `userTo` request param');
    });
  });
});
