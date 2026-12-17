import { expect, vi } from 'vitest';
import { restoreMocks } from '../../../../testutils/server/mocks.mts';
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
describe('Read my experience to userTo Id', () => {
  let app: TestExpressApp;
  let agent: TestAgent;
  before(async function () {
    app = await express.init(mongoose.connection);
    agent = request.agent(app);
  });
  // GET /my-experience&userTo=:UserId

  let users: UserDocument[];
  const _usersPublic = utils.generateUsersWithSharedPassword(6, {
    public: true,
  });
  const _usersPrivate = utils.generateUsersWithSharedPassword(1, {
    public: false,
  });
  const _users = [..._usersPublic, ..._usersPrivate];
  beforeEach(() => {
    vi.useFakeTimers({
      // MongoDB uses real time to expire authentication sessions.
      now: Date.now(),
      toFake: ['Date'],
    });
  });
  afterEach(() => {
    restoreMocks();
  });
  beforeEach(async () => {
    users = await utils.saveUsersWithCachedPasswords(_users);
  });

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
   *   0 1 2 3 4 5 6
   * 0 . T T F . . .
   * 1 T
   * 2 .
   * 3 .
   * 4 T
   * 5 F
   * 6 .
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
    [1, 0],
    [4, 0],
    [
      5,
      0,
      {
        public: false,
      },
    ],
  ];
  beforeEach(async () => {
    const _experiences = utils.generateExperiences(users, experienceData);
    await utils.saveExperiences(_experiences);
  });
  afterEach(utils.clearDatabase);
  context('logged in as public user', () => {
    beforeEach(function () {
      return utils.signIn.call(this, _usersPublic[0], agent);
    });
    afterEach(function () {
      return utils.signOut.call(this, agent);
    });
    it('[param userWith] 1: user who has also shared experience', async () => {
      const { body } = await agent
        .get(`/api/my-experience?userWith=${users[1]._id}`)
        .expect(200);
      expect(body).toHaveProperty(['interactions', 'met'], expect.any(Boolean));
      expect(body).toHaveProperty(
        ['interactions', 'guest'],
        expect.any(Boolean),
      );
      expect(body).toHaveProperty(
        ['interactions', 'host'],
        expect.any(Boolean),
      );
      expect(body).toHaveProperty('public', true);
      expect(body).toHaveProperty('created', new Date().toISOString());
      expect(body.recommend).toBeOneOf(['no', 'yes', 'unknown']);
      expect(body._id).toMatch(/[0-9a-f]{24}/);
      expect(body.userFrom).toMatch(/[0-9a-f]{24}/);
      expect(body.userTo).toMatch(/[0-9a-f]{24}/);
      const response = body.response;
      expect(response).toHaveProperty(
        ['interactions', 'met'],
        expect.any(Boolean),
      );
      expect(response).toHaveProperty(
        ['interactions', 'guest'],
        expect.any(Boolean),
      );
      expect(response).toHaveProperty(
        ['interactions', 'host'],
        expect.any(Boolean),
      );
      expect(response).toHaveProperty('created', new Date().toISOString());
      expect(response.recommend).toBeOneOf(['no', 'yes', 'unknown']);
      expect(response._id).toMatch(/[0-9a-f]{24}/);
    });
    it('[param userWith] 2: user who did not share experience', async () => {
      const { body } = await agent
        .get(`/api/my-experience?userWith=${users[2]._id}`)
        .expect(200);
      expect(body).toHaveProperty(['interactions', 'met'], expect.any(Boolean));
      expect(body).toHaveProperty(
        ['interactions', 'guest'],
        expect.any(Boolean),
      );
      expect(body).toHaveProperty(
        ['interactions', 'host'],
        expect.any(Boolean),
      );
      expect(body).toHaveProperty('public', true);
      expect(body).toHaveProperty('created', new Date().toISOString());
      expect(body.recommend).toBeOneOf(['no', 'yes', 'unknown']);
      expect(body._id).toMatch(/[0-9a-f]{24}/);
      expect(body.userFrom).toMatch(/[0-9a-f]{24}/);
      expect(body.userTo).toMatch(/[0-9a-f]{24}/);
      expect(body.response).toEqual(null);
    });
    it("[param userWith] 4: experience was shared with me - i didn't share one (published)", async () => {
      const { body } = await agent
        .get(`/api/my-experience?userWith=${users[4]._id}`)
        .expect(200);
      expect(body).toHaveProperty('public', true);
      expect(body.userTo).toEqual(users[0].id);
      expect(body.userFrom).toEqual(users[4].id);
      expect(body.response).toEqual(null);
    });
    it('[no params] 400 and error', async () => {
      const { body } = await agent.get('/api/my-experience').expect(400);
      expect(body).toEqual({
        message: 'Missing or invalid `userTo` request param',
      });
    });
  });
});
