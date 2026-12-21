import { expect, vi } from 'vitest';
import { restoreMocks } from '../../../../testutils/server/mocks.mts';
import type {
  TestAgent,
  TestExpressApp,
  UserDocument,
} from '../../../../testutils/server/model-contracts.mts';
import mongoose from 'mongoose';
import request from 'supertest';
import * as utils from '../../../../testutils/server/data.server.testutil.mts';
import userProfile from './../../../users/server/controllers/users.profile.server.controller.mts';
import express from './../../../../config/lib/express.mts';
interface ExperienceListItem {
  userFrom: { _id: string; avatarVersion?: string };
  userTo: { _id: string };
  replyBlocked?: true;
  response: {
    created: string;
    interactions: { met: boolean; guest: boolean; host: boolean };
    recommend: 'no' | 'yes' | 'unknown';
  } | null;
}
describe('Read experiences by userTo Id', () => {
  let app: TestExpressApp;
  let agent: TestAgent;
  let users: UserDocument[];
  before(async function () {
    app = await express.init(mongoose.connection);
    agent = request.agent(app);
  });
  // GET /experiences?userFrom=:UserId&userTo=:UserId

  // logged in public user can read all public experiences by userTo
  // ...                   can read all public and private experiences to self
  // ...                   can not read private experiences to self
  // when userFrom or userTo doesn't exist, we simply return empty list
  const _usersPublic = utils.generateUsersWithSharedPassword(6, {
    public: true,
  });
  const _usersPrivate = utils.generateUsersWithSharedPassword(3, {
    public: false,
    username: 'nonpublic',
    email: 'nonpublic@example.com',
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
   *   0 1 2 3 4 5
   * 0 . T T F . .
   * 1 T . T F . .
   * 2 . . . . . .
   * 3 . . . . . .
   * 4 T T . . . .
   * 5 F F . . . .
   */
  const experienceData: Parameters<typeof utils.generateExperiences>[1] = [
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
    [1, 2],
    [
      1,
      3,
      {
        public: false,
      },
    ],
    [4, 0],
    [4, 1],
    [
      5,
      0,
      {
        public: false,
      },
    ],
    [
      5,
      1,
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
    it('returns only the authenticated author’s pending and unremoved Experiences', async () => {
      const experiences = mongoose.connection.collection('experiences');
      await experiences.insertMany([
        {
          userFrom: users[0]._id,
          userTo: users[4]._id,
          public: false,
          created: new Date('2020-01-01T00:00:00Z'),
          feedbackPublic: 'A pending account for this test.',
          interactions: { met: true, guest: false, host: false },
          recommend: 'unknown',
        },
        {
          userFrom: users[0]._id,
          userTo: users[5]._id,
          public: false,
          created: new Date('2020-01-01T00:00:00Z'),
          removedAt: new Date(),
          interactions: { met: true, guest: false, host: false },
          recommend: 'unknown',
        },
      ]);
      const { body } = await agent
        .get('/api/experiences')
        .query({ userTo: String(users[0]._id), view: 'pending-authored' })
        .expect(200);
      expect(body).toHaveLength(2);
      expect(body).toMatchObject([
        {
          userFrom: { _id: String(users[0]._id) },
          userTo: { _id: String(users[3]._id) },
          public: false,
          response: null,
        },
        {
          userFrom: { _id: String(users[0]._id) },
          userTo: { _id: String(users[4]._id) },
          public: false,
          response: null,
          feedbackPublic: 'A pending account for this test.',
        },
      ]);
    });

    it('denies accessing another member’s pending authored Experiences', async () => {
      const { body } = await agent
        .get('/api/experiences')
        .query({ userTo: String(users[1]._id), view: 'pending-authored' })
        .expect(404);
      expect(body).toEqual({ message: 'Not found.' });
    });
    it('[param userTo] respond with all public experiences to userTo', async () => {
      const { body } = await agent
        .get(`/api/experiences?userTo=${users[1]._id}`)
        .expect(200);

      // user0 and user4 shared public experiencdes with user1,
      // private experiences are not returned
      expect(body).toBeInstanceOf(Array);
      expect(body).toHaveLength(2);
    });
    it('the experiences in response have expected structure, userFrom & userTo have miniProfile', async () => {
      const { body } = await agent
        .get(`/api/experiences?userTo=${users[1]._id}`)
        .expect(200);
      for (const ref of body) {
        const expectedMiniFields = userProfile.userMiniProfileFields
          .split(' ')
          .slice(2, -1)
          .filter(field => field !== 'avatarVersion');
        expect(ref.userFrom).toBeInstanceOf(Object);
        for (const key of expectedMiniFields)
          expect(ref.userFrom).toHaveProperty(key);
        expect(ref.userFrom).not.toHaveProperty('avatarVersion');
        expect(ref.userTo).toBeInstanceOf(Object);
        for (const key of expectedMiniFields)
          expect(ref.userTo).toHaveProperty(key);
        expect(ref.userTo).not.toHaveProperty('avatarVersion');
        expect(ref).toHaveProperty(
          ['interactions', 'met'],
          expect.any(Boolean),
        );
        expect(ref).toHaveProperty(
          ['interactions', 'guest'],
          expect.any(Boolean),
        );
        expect(ref).toHaveProperty(
          ['interactions', 'host'],
          expect.any(Boolean),
        );
        expect(ref).toHaveProperty('public', true);
        expect(ref).toHaveProperty('created', new Date().toISOString());
        expect(ref.recommend).toBeOneOf(['no', 'yes', 'unknown']);
        expect(ref._id).toMatch(/[0-9a-f]{24}/);
      }
      const withResponse = body.find(
        (ref: ExperienceListItem) => ref.userFrom._id === users[0].id,
      );
      const withoutResponse = body.find(
        (ref: ExperienceListItem) => ref.userFrom._id === users[4].id,
      );
      const response = withResponse.response;
      expect(response).toHaveProperty('created', new Date().toISOString());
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
      expect(response.recommend).toBeOneOf(['no', 'yes', 'unknown']);
      expect(withoutResponse.response).toEqual(null);
      expect(withResponse.userTo._id).toEqual(users[1].id);
      expect(withoutResponse.userTo._id).toEqual(users[1].id);
    });
    it('includes an avatar version when a member has a versioned avatar', async () => {
      const version = 'a'.repeat(32);
      users[0].avatarVersion = version;
      await users[0].save();
      const { body } = await agent
        .get(`/api/experiences?userTo=${users[1]._id}`)
        .expect(200);
      const experience = body.find(
        (ref: ExperienceListItem) =>
          String(ref.userFrom._id) === String(users[0]._id),
      );
      expect(experience).not.toBeUndefined();
      expect(experience.userFrom.avatarVersion).toEqual(version);
    });
    it('only tells the recipient when a removed reciprocal Experience blocks another reply', async () => {
      const experiences = mongoose.connection.collection('experiences');
      const removedAt = new Date();
      await experiences.updateOne(
        { userFrom: users[0]._id, userTo: users[1]._id },
        { $set: { removedAt } },
      );
      await experiences.insertMany([
        { userFrom: users[2]._id, userTo: users[1]._id, removedAt },
        { userFrom: users[2]._id, userTo: users[4]._id, removedAt },
        {
          userFrom: users[2]._id,
          userTo: users[0]._id,
          created: removedAt,
          public: true,
          interactions: { met: true, host: false, guest: false },
          recommend: 'yes',
        },
      ]);

      const distinct = vi.spyOn(mongoose.model('Experience'), 'distinct');
      const profile = `/api/experiences?userTo=${users[0]._id}`;
      const { body: ownerRows } = await agent.get(profile).expect(200);
      const ownerRow = ownerRows.find(
        (ref: ExperienceListItem) => ref.userFrom._id === users[1].id,
      );
      expect(ownerRow).toMatchObject({ response: null, replyBlocked: true });
      expect(
        ownerRows.find(
          (ref: ExperienceListItem) => ref.userFrom._id === users[4].id,
        ),
      ).not.toHaveProperty('replyBlocked');
      expect(
        ownerRows.find(
          (ref: ExperienceListItem) => ref.userFrom._id === users[2].id,
        )?.response,
      ).toBeTruthy();
      expect(distinct.mock.calls[0]).toEqual([
        'userTo',
        {
          userFrom: users[0]._id,
          userTo: {
            $in: expect.arrayContaining([
              users[1]._id,
              users[4]._id,
              users[5]._id,
            ]),
          },
          removedAt: { $exists: true },
        },
      ]);
      expect(distinct.mock.calls[0][1]).toHaveProperty(
        ['userTo', '$in', 'length'],
        3,
      );

      const visitor = request.agent(app);
      await utils.signIn(_users[2], visitor);
      const { body: visitorRows } = await visitor.get(profile).expect(200);
      const visitorRow = visitorRows.find(
        (ref: ExperienceListItem) => ref.userFrom._id === users[1].id,
      );
      expect(visitorRow).toMatchObject({ response: null });
      expect(visitorRow).not.toHaveProperty('replyBlocked');
      expect(distinct.mock.calls.length).toBe(1);
    });
    it('[param userTo] userTo is self, respond with all public and pending experiences to userTo', async () => {
      const { body } = await agent
        .get(`/api/experiences?userTo=${users[0]._id}`)
        .expect(200);

      // user1 and user4 shared public experiences, user5 shared a private one
      expect(body).toBeInstanceOf(Array);
      expect(body).toHaveLength(3);
    });
    it('userTo is self, private experience has only limited fields', async () => {
      const { body } = await agent
        .get(`/api/experiences?userTo=${users[0]._id}`)
        .expect(200);
      const experiencesBySender = new Map<string, ExperienceListItem>(
        body.map((ref: ExperienceListItem) => [String(ref.userFrom._id), ref]),
      );
      const publicExperiences = [users[1], users[4]].map(user =>
        experiencesBySender.get(String(user._id)),
      );
      for (const ref of publicExperiences) {
        for (const key of [
          '_id',
          'userFrom',
          'userTo',
          'public',
          'created',
          'recommend',
          'response',
        ])
          expect(ref).toHaveProperty(key);
        expect(ref).toHaveProperty(['interactions', 'met']);
        expect(ref).toHaveProperty(['interactions', 'guest']);
        expect(ref).toHaveProperty(['interactions', 'host']);
      }
      const privateExperience = experiencesBySender.get(String(users[5]._id));
      expect(Object.keys(privateExperience!).sort()).toEqual(
        ['_id', 'userFrom', 'userTo', 'public', 'created', 'response'].sort(),
      );
      expect(publicExperiences[0]!.response).not.toEqual(null);
      expect(publicExperiences[1]!.response).toEqual(null);
      expect(privateExperience!.response).toEqual(null);
      for (const experience of [
        publicExperiences[0]!,
        publicExperiences[1]!,
        privateExperience!,
      ]) {
        expect(experience.userTo._id).toEqual(users[0].id);
      }
    });
    it('[param userTo] response should contain private experience from self', async () => {
      const { body } = await agent
        .get(`/api/experiences?userTo=${users[3]._id}`)
        .expect(200);
      expect(body[0].userFrom._id).toEqual(users[0].id);
      expect(body[0].userTo._id).toEqual(users[3].id);
      expect(body[0].response).toBeNull();
      expect(body[0].public).toBe(false);
      for (const key of ['_id', 'created', 'recommend', 'interactions'])
        expect(body[0]).toHaveProperty(key);
    });
    it('[no params] 400 and error', async () => {
      const { body } = await agent.get('/api/experiences').expect(400);
      expect(body).toEqual({
        message: 'Bad request.',
        details: {
          userTo: 'missing',
        },
      });
    });
    it('[invalid params] 400 and error', async () => {
      const { body } = await agent.get('/api/experiences?userTo=1').expect(400);
      expect(body).toEqual({
        message: 'Bad request.',
        details: {
          userTo: 'invalid',
        },
      });
    });
  });
});
