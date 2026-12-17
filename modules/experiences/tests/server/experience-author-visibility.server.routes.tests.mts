import { expect } from 'vitest';
import type {
  ExperienceModel,
  ExperienceRecord,
  TestAgent,
  UserDocument,
} from '../../../../testutils/server/model-contracts.mts';
import mongoose from 'mongoose';
import request from 'supertest';
import * as utils from '../../../../testutils/server/data.server.testutil.mts';
import express from './../../../../config/lib/express.mts';
import * as testutils from '../../../../testutils/server/server.testutil.mts';
const Experience = mongoose.model<ExperienceRecord, ExperienceModel>(
  'Experience',
);
type ExperienceListResponse = Array<{ userFrom: { _id: string } }>;
describe('Experience author moderation visibility', () => {
  let agent: TestAgent;
  before(async function () {
    agent = request.agent(await express.init(mongoose.connection));
  });
  const jobs = testutils.catchJobs();
  let users: UserDocument[];
  let credentials: ReturnType<typeof utils.generateUsersWithSharedPassword>;
  let experiences: Awaited<ReturnType<typeof utils.saveExperiences>>;
  beforeEach(async () => {
    credentials = utils.generateUsersWithSharedPassword(5, {
      public: true,
    });
    users = await utils.saveUsersWithCachedPasswords(credentials);
    experiences = await utils.saveExperiences(
      utils.generateExperiences(users, [
        [2, 1],
        [3, 1],
        [
          4,
          1,
          {
            public: false,
          },
        ],
        [1, 2],
      ]),
    );
    await utils.signIn(credentials[0], agent);
  });
  afterEach(async () => {
    await utils.signOut(agent);
    await utils.clearDatabase();
  });
  for (const role of ['suspended', 'shadowban']) {
    it(`rejects new experiences addressed to a ${role} member without sending email`, async () => {
      users[1].roles.push(role);
      await users[1].save();
      await agent
        .post('/api/experiences')
        .send({
          userTo: users[1].id,
          interactions: {
            met: true,
          },
          recommend: 'yes',
        })
        .expect(404);
      expect(await Experience.countDocuments()).toBe(4);
      expect(jobs).toHaveLength(0);
    });
    it(`hides ${role} authors from another member's profile and count, then restores them when unbanned`, async () => {
      for (const index of [2, 4]) {
        users[index].roles.push(role);
        await users[index].save();
      }
      const list = await agent
        .get(`/api/experiences?userTo=${users[1].id}`)
        .expect(200);
      expect(
        (list.body as ExperienceListResponse).map(
          experience => experience.userFrom._id,
        ),
      ).toEqual([users[3].id]);
      const count = await agent
        .get(`/api/experiences/count?userTo=${users[1].id}`)
        .expect(200);
      expect(count.body).toEqual({
        count: 1,
      });
      await agent.get(`/api/experiences/${experiences[0].id}`).expect(404);
      users[2].roles = ['user'];
      await users[2].save();
      const restoredList = await agent
        .get(`/api/experiences?userTo=${users[1].id}`)
        .expect(200);
      expect(restoredList.body).toHaveLength(2);
      const restoredCount = await agent
        .get(`/api/experiences/count?userTo=${users[1].id}`)
        .expect(200);
      expect(restoredCount.body).toEqual({
        count: 2,
      });
      await agent.get(`/api/experiences/${experiences[0].id}`).expect(200);
      expect(await Experience.countDocuments()).toBe(4);
    });
    it(`hides ${role} authors from the recipient's own profile, pending indicator and paired responses`, async () => {
      for (const index of [2, 4]) {
        users[index].roles.push(role);
        await users[index].save();
      }
      await utils.signOut(agent);
      await utils.signIn(credentials[1], agent);
      const list = await agent
        .get(`/api/experiences?userTo=${users[1].id}`)
        .expect(200);
      expect(
        (list.body as ExperienceListResponse).map(
          experience => experience.userFrom._id,
        ),
      ).toEqual([users[3].id]);
      const count = await agent
        .get(`/api/experiences/count?userTo=${users[1].id}`)
        .expect(200);
      expect(count.body).toEqual({
        count: 1,
        hasPending: false,
      });
      await agent.get(`/api/experiences/${experiences[2].id}`).expect(404);
      const detail = await agent
        .get(`/api/experiences/${experiences[3].id}`)
        .expect(200);
      expect(detail.body.response).toBeNull();
      const mine = await agent
        .get(`/api/my-experience?userWith=${users[2].id}`)
        .expect(200);
      expect(mine.body._id).toBe(experiences[3].id);
      expect(mine.body.response).toBeNull();
      await agent.get(`/api/my-experience?userWith=${users[4].id}`).expect(404);
    });
  }
  for (const oppositeVisibility of [null, false, true]) {
    it(`keeps a shadowbanned author's submission private and silent with opposite visibility ${oppositeVisibility}`, async () => {
      let opposite;
      if (oppositeVisibility !== null) {
        opposite = await new Experience({
          userFrom: users[1]._id,
          userTo: users[0]._id,
          public: oppositeVisibility,
          interactions: {
            met: true,
          },
          recommend: 'yes',
          feedbackPublic: 'Private reciprocal feedback.',
        }).save();
      }
      users[0].roles.push('shadowban');
      await users[0].save();
      const created = await agent
        .post('/api/experiences')
        .send({
          userTo: users[1].id,
          interactions: {
            met: true,
          },
          recommend: 'no',
          feedbackPublic: 'Hidden author feedback.',
        })
        .expect(201);
      expect(created.body.public).toBe(false);
      expect(created.body.response).toBeNull();
      expect(jobs).toHaveLength(0);
      if (opposite) {
        expect((await Experience.findById(opposite.id))?.public).toBe(
          oppositeVisibility,
        );
      }
      await utils.signOut(agent);
      await utils.signIn(credentials[1], agent);
      const received = await agent
        .get(`/api/experiences?userTo=${users[1].id}`)
        .expect(200);
      expect(
        (received.body as Array<{ _id: string }>).some(
          experience => experience._id === created.body._id,
        ),
      ).toBe(false);
      await agent.get(`/api/experiences/${created.body._id}`).expect(404);
      const mine = await agent
        .get(`/api/my-experience?userWith=${users[0].id}`)
        .expect(opposite ? 200 : 404);
      if (opposite) expect(mine.body.response).toBeNull();
    });
  }
  it('returns an empty list and zero count when all authors are hidden', async () => {
    users[2].roles.push('suspended');
    users[3].roles.push('shadowban');
    await users[2].save();
    await users[3].save();
    const list = await agent
      .get(`/api/experiences?userTo=${users[1].id}`)
      .expect(200);
    expect(list.body).toEqual([]);
    const count = await agent
      .get(`/api/experiences/count?userTo=${users[1].id}`)
      .expect(200);
    expect(count.body).toEqual({
      count: 0,
    });
  });
});
