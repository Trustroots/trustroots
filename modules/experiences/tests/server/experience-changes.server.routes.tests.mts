import { expect, vi } from 'vitest';
import {
  matchesCalls,
  stubMethod,
} from '../../../../testutils/server/mocks.mts';
import type {
  ExperienceDocument,
  ExperienceModel,
  ExperienceRecord,
  TestAgent,
  TestExpressApp,
  UserDocument,
  UserModel,
  UserRecord,
} from '../../../../testutils/server/model-contracts.mts';
import crypto from 'crypto';
import mongoose from 'mongoose';
import request from 'supertest';

import express from '../../../../config/lib/express.mts';
import * as utils from '../../../../testutils/server/data.server.testutil.mts';
import statistics from '../../../statistics/server/controllers/statistics.server.controller.mts';
import publishExperiences from '../../server/jobs/experiences-publish.server.job.mts';
import adminChanges from '../../../admin/server/controllers/admin.experience-changes.server.controller.mts';
import memberChanges from '../../server/controllers/experience-changes.server.controller.mts';

const Experience = mongoose.model<ExperienceRecord, ExperienceModel>(
  'Experience',
);
const ExperienceChangeLink = mongoose.model('ExperienceChangeLink');
const ExperienceChangeRequest = mongoose.model('ExperienceChangeRequest');
const AuditLog = mongoose.model('AuditLog');
const User = mongoose.model<UserRecord, UserModel>('User');
type ExperienceStatistics = {
  total: number;
  realLifeConnections: { total: number };
};
type StatisticsController = {
  getExperienceStatistics(
    since: Date,
    callback: (error: Error | null, result: ExperienceStatistics) => void,
  ): void;
};
const typedStatistics = statistics as unknown as StatisticsController;
type PublishExperiencesJob = (
  job: null,
  done: (error: Error | null) => void,
) => void;
const typedPublishExperiences =
  publishExperiences as unknown as PublishExperiencesJob;
type MemberRequest = Parameters<typeof memberChanges.submit>[0];
type AdminIssueRequest = Parameters<typeof adminChanges.issueLink>[0];
type AdminFindRequest = Parameters<typeof adminChanges.findExperiences>[0];
type AdminListRequest = Parameters<typeof adminChanges.listRequests>[0];
type AdminDecisionRequest = Parameters<typeof adminChanges.decide>[0];
interface TestResponse {
  status(code: number): TestResponse;
  json(body: unknown): TestResponse;
  send(body: unknown): TestResponse;
}
const createTestResponse = () => {
  const statusSpy = vi.fn();
  const jsonSpy = vi.fn();
  const sendSpy = vi.fn();
  const response: TestResponse = {
    status(code) {
      statusSpy(code);
      return response;
    },
    json(body) {
      jsonSpy(body);
      return response;
    },
    send(body) {
      sendSpy(body);
      return response;
    },
  };
  return { response, statusSpy, jsonSpy, sendSpy };
};

describe('Experience change requests', () => {
  let app: TestExpressApp;
  let adminAgent: TestAgent;
  let authorAgent: TestAgent;
  let recipientAgent: TestAgent;
  let unrelatedAgent: TestAgent;

  before(async () => {
    app = await express.init(mongoose.connection);
    adminAgent = request.agent(app);
    authorAgent = request.agent(app);
    recipientAgent = request.agent(app);
    unrelatedAgent = request.agent(app);
  });
  const users = utils.generateUsersWithSharedPassword(4, { public: true });
  users[0].roles = ['user', 'admin'];

  let author: UserDocument;
  let recipient: UserDocument;
  let experience: ExperienceDocument;

  async function issue(memberId: string) {
    const response = await adminAgent
      .post(`/api/admin/experiences/${experience._id}/change-links`)
      .send({ memberId })
      .expect(201);
    const secret = new URL(
      response.body.path,
      'https://example.test',
    ).searchParams.get('secret');
    if (secret === null) throw new Error('Expected an issued change secret');
    return secret;
  }

  const secretHeader = (secret: string) => ({
    'X-Experience-Change-Secret': secret,
  });
  const authorIdentity = () => ({
    _id: new mongoose.Types.ObjectId(author._id.toString()),
  });

  beforeEach(async () => {
    [, author, recipient] = await utils.saveUsersWithCachedPasswords(users);
    experience = await Experience.create({
      userFrom: author._id,
      userTo: recipient._id,
      public: true,
      interactions: { met: true, host: false, guest: false },
      recommend: 'yes',
      feedbackPublic: 'An anonymous original Experience.',
    });
    await utils.signIn(users[0], adminAgent);
    await utils.signIn(users[1], authorAgent);
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await Promise.all([
      utils.signOut(adminAgent),
      utils.signOut(authorAgent),
      utils.signOut(recipientAgent),
      utils.signOut(unrelatedAgent),
    ]);
    await utils.clearDatabase();
  });

  for (const kind of ['edit', 'remove']) {
    it(`requires a different support member to approve ${kind}`, async () => {
      const issuer = await User.findOneAndUpdate(
        { username: users[3].username },
        { $set: { roles: ['user', 'support-team'] } },
        { new: true },
      );
      if (!issuer) throw new Error('Expected support issuer');
      await utils.signIn(users[3], unrelatedAgent);
      const issued = await unrelatedAgent
        .post(`/api/admin/experiences/${experience._id}/change-links`)
        .send({ memberId: String(author._id) })
        .expect(201);
      const secret = new URL(
        issued.body.path,
        'https://example.test',
      ).searchParams.get('secret');
      if (!secret) throw new Error('Expected secret');
      const body =
        kind === 'edit'
          ? {
              kind,
              proposed: {
                feedbackPublic: 'Anonymous updated feedback.',
                recommend: 'no',
                interactions: { met: true, host: false, guest: false },
              },
            }
          : { kind };
      const submitted = await authorAgent
        .post(`/api/experiences/${experience._id}/change-requests`)
        .set(secretHeader(secret))
        .send(body)
        .expect(201);
      const saved = await ExperienceChangeRequest.findById(submitted.body._id);
      expect(String(saved!.linkIssuedBy)).toBe(String(issuer._id));
      const path = `/api/admin/experience-change-requests/${submitted.body._id}/decision`;
      await unrelatedAgent.post(path).send({ decision: 'approve' }).expect(403);
      const pending = await ExperienceChangeRequest.findById(
        submitted.body._id,
      );
      expect(pending!.status).toBe('pending');
      const queue = await unrelatedAgent
        .get('/api/admin/experience-change-requests')
        .expect(200);
      expect(queue.body[0].canApprove).toBe(false);
      expect(queue.body[0].canReview).toBe(true);
      // A new issuer must not replace attribution on an already submitted request.
      await issue(String(author._id));
      await unrelatedAgent.post(path).send({ decision: 'approve' }).expect(403);
      const [peerFixture] = utils.generateUsersWithSharedPassword(1, {
        public: true,
      });
      if (!peerFixture) throw new Error('Expected a peer member');
      peerFixture.roles = ['user', 'support-team'];
      await utils.saveUsersWithCachedPasswords([peerFixture]);
      const peerAgent = request.agent(app);
      await utils.signIn(peerFixture, peerAgent);
      const peerQueue = await peerAgent
        .get('/api/admin/experience-change-requests')
        .expect(200);
      expect(peerQueue.body[0].canApprove).toBe(true);
      expect(peerQueue.body[0].canReview).toBe(true);
      await peerAgent.post(path).send({ decision: 'approve' }).expect(200);
      await utils.signOut(peerAgent);
    });
  }

  it('allows issuer rejection and administrator approval of legacy requests', async () => {
    await User.updateOne(
      { username: users[3].username },
      { $set: { roles: ['user', 'support-team'] } },
    );
    await utils.signIn(users[3], unrelatedAgent);
    const legacy = await ExperienceChangeRequest.create({
      experience: experience._id,
      requester: author._id,
      kind: 'remove',
    });
    const path = `/api/admin/experience-change-requests/${legacy._id}/decision`;
    await unrelatedAgent.post(path).send({ decision: 'approve' }).expect(403);
    await adminAgent.post(path).send({ decision: 'approve' }).expect(200);
    const rejection = await ExperienceChangeRequest.create({
      experience: experience._id,
      requester: author._id,
      kind: 'remove',
      linkIssuedBy: (await User.findOne({ username: users[3].username }))!._id,
    });
    await unrelatedAgent
      .post(`/api/admin/experience-change-requests/${rejection._id}/decision`)
      .send({ decision: 'reject' })
      .expect(200);
  });

  it('stops support members changing an Experience on their own profile', async () => {
    const denial =
      'Support members cannot change Experiences on their own profile.';
    await User.updateOne(
      { _id: author._id },
      { $set: { roles: ['user', 'support-team'] } },
    );
    await utils.signIn(users[1], authorAgent);
    const ownSearch = await authorAgent
      .get('/api/admin/experiences')
      .query({ username: author.username })
      .expect(200);
    expect(ownSearch.body[0].canIssue).toBe(false);
    await authorAgent
      .post(`/api/admin/experiences/${experience._id}/change-links`)
      .send({ memberId: String(author._id) })
      .expect(403)
      .expect({ message: denial });

    await User.updateOne(
      { username: users[3].username },
      { $set: { roles: ['user', 'support-team'] } },
    );
    await utils.signIn(users[3], unrelatedAgent);
    const peerSearch = await unrelatedAgent
      .get('/api/admin/experiences')
      .query({ username: author.username })
      .expect(200);
    expect(peerSearch.body[0].canIssue).toBe(true);
    const issued = await unrelatedAgent
      .post(`/api/admin/experiences/${experience._id}/change-links`)
      .send({ memberId: String(author._id) })
      .expect(201);
    const secret = new URL(
      issued.body.path,
      'https://example.test',
    ).searchParams.get('secret');
    if (!secret) throw new Error('Expected secret');
    const submitted = await authorAgent
      .post(`/api/experiences/${experience._id}/change-requests`)
      .set(secretHeader(secret))
      .send({
        kind: 'edit',
        proposed: {
          feedbackPublic: 'Anonymous updated feedback.',
          recommend: 'no',
          interactions: { met: true, host: false, guest: false },
        },
      })
      .expect(201);
    const path = `/api/admin/experience-change-requests/${submitted.body._id}/decision`;
    await authorAgent
      .post(path)
      .send({ decision: 'approve' })
      .expect(403)
      .expect({ message: denial });
    await authorAgent
      .post(path)
      .send({ decision: 'reject' })
      .expect(403)
      .expect({ message: denial });
    const ownQueue = await authorAgent
      .get('/api/admin/experience-change-requests')
      .expect(200);
    expect(ownQueue.body[0].canReview).toBe(false);
    expect(ownQueue.body[0].canApprove).toBe(false);
    const pending = await ExperienceChangeRequest.findById(submitted.body._id);
    expect(pending!.status).toBe('pending');

    await User.updateOne(
      { _id: recipient._id },
      { $set: { roles: ['user', 'support-team'] } },
    );
    await utils.signIn(users[2], recipientAgent);
    await recipientAgent
      .post(`/api/admin/experiences/${experience._id}/change-links`)
      .send({ memberId: String(recipient._id) })
      .expect(403)
      .expect({ message: denial });
    for (const decision of ['approve', 'reject']) {
      await recipientAgent
        .post(path)
        .send({ decision })
        .expect(403)
        .expect({ message: denial });
    }

    await User.updateOne(
      { _id: author._id },
      { $set: { roles: ['user', 'admin'] } },
    );
    await utils.signIn(users[1], authorAgent);
    await authorAgent.post(path).send({ decision: 'approve' }).expect(200);
  });

  it('lets uninvolved support review requests with deleted references', async () => {
    const secret = await issue(String(author._id));
    const submitted = await authorAgent
      .post(`/api/experiences/${experience._id}/change-requests`)
      .set(secretHeader(secret))
      .send({ kind: 'remove' })
      .expect(201);
    await User.updateOne(
      { username: users[3].username },
      { $set: { roles: ['user', 'support-team'] } },
    );
    await utils.signIn(users[3], unrelatedAgent);
    await User.deleteOne({ _id: recipient._id });
    const search = await unrelatedAgent
      .get('/api/admin/experiences')
      .query({ username: author.username })
      .expect(200);
    expect(search.body[0].canIssue).toBe(true);
    const queue = await unrelatedAgent
      .get('/api/admin/experience-change-requests')
      .expect(200);
    expect(queue.body[0].canReview).toBe(true);
    await Experience.deleteOne({ _id: experience._id });
    const orphanedQueue = await unrelatedAgent
      .get('/api/admin/experience-change-requests')
      .expect(200);
    expect(orphanedQueue.body[0].canReview).toBe(true);
    await unrelatedAgent
      .post(
        `/api/admin/experience-change-requests/${submitted.body._id}/decision`,
      )
      .send({ decision: 'reject' })
      .expect(200);
  });

  it('returns a conflict if another reviewer claims the request after permission checks', async () => {
    const secret = await issue(String(author._id));
    const submitted = await authorAgent
      .post(`/api/experiences/${experience._id}/change-requests`)
      .set(secretHeader(secret))
      .send({ kind: 'remove' })
      .expect(201);
    const query = ExperienceChangeRequest.findOneAndUpdate({}, {});
    stubMethod(query, 'exec').mockResolvedValue(null);
    stubMethod(ExperienceChangeRequest, 'findOneAndUpdate').mockReturnValue(
      query,
    );
    await adminAgent
      .post(
        `/api/admin/experience-change-requests/${submitted.body._id}/decision`,
      )
      .send({ decision: 'approve' })
      .expect(409);
    const pending = await ExperienceChangeRequest.findById(submitted.body._id);
    expect(pending!.status).toBe('pending');
  });

  it('issues a scoped link, keeps an edit pending, and applies an approved edit', async () => {
    const search = await adminAgent
      .get('/api/admin/experiences')
      .query({ username: users[1].username })
      .expect(200);
    const searchResults = search.body as Array<{ _id: string }>;
    expect(searchResults.map(item => item._id)).toContain(
      String(experience._id),
    );

    const secret = await issue(author._id.toString());
    const link = await ExperienceChangeLink.findOne({
      experience: experience._id,
      member: author._id,
    }).lean<{ tokenHash: string }>();
    if (!link) throw new Error('Expected an experience change link');
    expect(link.tokenHash).toBe(
      crypto.createHash('sha256').update(secret).digest('hex'),
    );
    expect(link.tokenHash).not.toBe(secret);
    const audit = await AuditLog.findOne({
      route: '/api/admin/experiences/:id/change-links',
    }).lean();
    expect(JSON.stringify(audit)).not.toContain(secret);

    const access = await authorAgent
      .get(`/api/experiences/${experience._id}/change-access`)
      .set(secretHeader(secret))
      .expect(200);
    expect(access.body.canEdit).toBe(true);
    await Experience.updateOne(
      { _id: experience._id },
      { $set: { feedbackPublic: '' } },
    );
    const emptyFeedback = await authorAgent
      .get(`/api/experiences/${experience._id}/change-access`)
      .set(secretHeader(secret))
      .expect(200);
    expect(emptyFeedback.body.feedbackPublic).toBe('');
    await Experience.updateOne(
      { _id: experience._id },
      { $set: { feedbackPublic: 'An anonymous original Experience.' } },
    );

    const proposed = {
      feedbackPublic: 'An anonymous revised Experience.',
      recommend: 'no',
      interactions: { met: true, host: true, guest: false },
    };
    const submitted = await authorAgent
      .post(`/api/experiences/${experience._id}/change-requests`)
      .set(secretHeader(secret))
      .send({ kind: 'edit', proposed })
      .expect(201);
    expect(submitted.body.status).toBe('pending');

    const unchanged = await Experience.findById(experience._id).lean();
    if (!unchanged) throw new Error('Expected the original Experience');
    expect(unchanged.feedbackPublic!).toBe('An anonymous original Experience.');
    expect(unchanged.recommend!).toBe('yes');

    await authorAgent
      .post(`/api/experiences/${experience._id}/change-requests`)
      .set(secretHeader(secret))
      .send({ kind: 'remove' })
      .expect(409);

    const queue = await adminAgent
      .get('/api/admin/experience-change-requests')
      .expect(200);
    expect(queue.body).toHaveLength(1);
    expect(queue.body[0].proposed.feedbackPublic).toBe(proposed.feedbackPublic);
    expect(queue.body[0].experience.userFrom.username).toBe(author.username);
    expect(queue.body[0].experience.userTo.username).toBe(recipient.username);

    await adminAgent
      .post(
        `/api/admin/experience-change-requests/${submitted.body._id}/decision`,
      )
      .send({ decision: 'approve' })
      .expect(200);

    const reviewed = await adminAgent
      .get('/api/admin/experience-change-requests')
      .expect(200);
    expect(reviewed.body).toHaveLength(1);
    expect(reviewed.body[0].status).toBe('approved');
    expect(reviewed.body[0].experience.userFrom.username).toBe(author.username);
    expect(reviewed.body[0].experience.userTo.username).toBe(
      recipient.username,
    );

    await ExperienceChangeRequest.updateOne(
      { _id: String(submitted.body._id) },
      {
        $set: {
          reviewedAt: new Date(Date.now() - 8 * 24 * 60 * 60 * 1000),
        },
      },
    );
    const agedOut = await adminAgent
      .get('/api/admin/experience-change-requests')
      .expect(200);
    expect(agedOut.body).toEqual([]);
    await ExperienceChangeRequest.updateOne(
      { _id: String(submitted.body._id) },
      { $set: { reviewedAt: new Date() } },
    );

    const approved = await Experience.findById(experience._id).lean();
    if (!approved) throw new Error('Expected the approved Experience');
    expect(approved.feedbackPublic!).toBe(proposed.feedbackPublic);
    expect(approved.recommend!).toBe('no');
    expect(approved.public!).toBe(true);
    expect(approved.created!.toISOString()).toBe(
      experience.created!.toISOString(),
    );

    const mine = await authorAgent
      .get(`/api/experiences/${experience._id}/change-requests/mine`)
      .expect(200);
    expect(mine.body.status).toBe('approved');
    await ExperienceChangeLink.updateOne(
      { experience: experience._id, member: author._id },
      { $set: { expiresAt: new Date(0) } },
    );
    const statusAfterExpiry = await authorAgent
      .get(`/api/experiences/${experience._id}/change-requests/mine`)
      .expect(200);
    expect(statusAfterExpiry.body.status).toBe('approved');
    await adminAgent
      .post(
        `/api/admin/experience-change-requests/${submitted.body._id}/decision`,
      )
      .send({ decision: 'approve' })
      .expect(409);
  });

  it('allows the recipient to request removal, then hides only the approved Experience', async () => {
    await utils.signIn(users[2], recipientAgent);
    experience.public = false;
    experience.created = new Date(0);
    await experience.save();
    const reciprocal = await Experience.create({
      userFrom: recipient._id,
      userTo: author._id,
      public: true,
      interactions: { met: true, host: false, guest: true },
      recommend: 'yes',
      feedbackPublic: 'An anonymous reciprocal Experience.',
    });
    const search = await adminAgent
      .get('/api/admin/experiences')
      .query({ username: users[2].username })
      .expect(200);
    const searchResults = search.body as Array<{ _id: string }>;
    expect(searchResults.map(item => item._id)).toContain(
      String(experience._id),
    );
    const secret = await issue(recipient._id.toString());

    const access = await recipientAgent
      .get(`/api/experiences/${experience._id}/change-access`)
      .set(secretHeader(secret))
      .expect(200);
    expect(access.body.canEdit).toBe(false);
    expect(access.body).not.toHaveProperty('feedbackPublic');
    await recipientAgent
      .post(`/api/experiences/${experience._id}/change-requests`)
      .set(secretHeader(secret))
      .send({
        kind: 'edit',
        proposed: {
          feedbackPublic: 'Changed',
          recommend: 'no',
          interactions: { met: true, host: false, guest: false },
        },
      })
      .expect(403);

    const submitted = await recipientAgent
      .post(`/api/experiences/${experience._id}/change-requests`)
      .set(secretHeader(secret))
      .send({ kind: 'remove' })
      .expect(201);
    await adminAgent
      .post(
        `/api/admin/experience-change-requests/${submitted.body._id}/decision`,
      )
      .send({ decision: 'reject' })
      .expect(200);
    const rejectedRemoval = await Experience.findById(experience._id).lean();
    if (!rejectedRemoval) throw new Error('Expected the original Experience');
    expect(rejectedRemoval).not.toHaveProperty('removedAt');
    const second = await recipientAgent
      .post(`/api/experiences/${experience._id}/change-requests`)
      .set(secretHeader(secret))
      .send({ kind: 'remove' })
      .expect(201);
    await adminAgent
      .post(`/api/admin/experience-change-requests/${second.body._id}/decision`)
      .send({ decision: 'approve' })
      .expect(200);

    const removed = await Experience.findById(experience._id).lean();
    if (!removed) throw new Error('Expected the removed Experience');
    expect(removed.removedAt!).toBeInstanceOf(Date);
    const reciprocalAfterRemoval = await Experience.findById(
      reciprocal._id,
    ).lean();
    if (!reciprocalAfterRemoval)
      throw new Error('Expected the reciprocal Experience');
    expect(reciprocalAfterRemoval.public!).toBe(true);
    await authorAgent.get(`/api/experiences/${experience._id}`).expect(404);
    await authorAgent.get(`/api/experiences/${reciprocal._id}`).expect(200);
    const listed = await recipientAgent
      .get('/api/experiences')
      .query({ userTo: recipient._id.toString() })
      .expect(200);
    expect(
      (listed.body as Array<{ _id: string }>).map(item => item._id),
    ).not.toContain(String(experience._id));
    const count = await recipientAgent
      .get('/api/experiences/count')
      .query({ userTo: recipient._id.toString() })
      .expect(200);
    expect(count.body.count).toBe(0);
    const counts = await new Promise<ExperienceStatistics>(
      (resolve, reject) => {
        typedStatistics.getExperienceStatistics(
          new Date(0),
          (error, result) => {
            if (error) reject(error);
            else resolve(result);
          },
        );
      },
    );
    expect(counts.total).toBe(1);
    expect(counts.realLifeConnections.total).toBe(1);
    await new Promise<void>((resolve, reject) => {
      typedPublishExperiences(null, error => {
        if (error) reject(error);
        else resolve();
      });
    });
    const unpublished = await Experience.findById(experience._id).lean();
    if (!unpublished) throw new Error('Expected the unpublished Experience');
    expect(unpublished.public!).toBe(false);
    await authorAgent
      .post('/api/experiences')
      .send({
        userTo: recipient._id,
        interactions: { met: true, host: false, guest: false },
        recommend: 'yes',
        feedbackPublic: 'An anonymous replacement Experience.',
      })
      .expect(409);
    const mine = await recipientAgent
      .get(`/api/experiences/${experience._id}/change-requests/mine`)
      .expect(200);
    expect(mine.body.status).toBe('approved');
    await recipientAgent
      .get(`/api/experiences/${experience._id}/change-access`)
      .set(secretHeader(secret))
      .expect(404);
  });

  it('rejects expired, replaced, unrelated, and unauthorised links', async () => {
    await utils.signIn(users[2], recipientAgent);
    await utils.signIn(users[3], unrelatedAgent);
    const first = await issue(author._id.toString());
    const second = await issue(author._id.toString());
    expect(first).not.toBe(second);
    await authorAgent
      .get(`/api/experiences/${experience._id}/change-access`)
      .set(secretHeader(first))
      .expect(403);
    await recipientAgent
      .get(`/api/experiences/${experience._id}/change-access`)
      .set(secretHeader(second))
      .expect(403);
    author.public = false;
    await author.save();
    await authorAgent
      .get(`/api/experiences/${experience._id}/change-access`)
      .set(secretHeader(second))
      .expect(200);
    const recipientSecret = await issue(recipient._id.toString());
    const recipientAccess = await recipientAgent
      .get(`/api/experiences/${experience._id}/change-access`)
      .set(secretHeader(recipientSecret))
      .expect(200);
    expect(recipientAccess.body.canEdit).toBe(false);
    expect(recipientAccess.body.feedbackPublic).toBe(
      'An anonymous original Experience.',
    );
    await unrelatedAgent
      .get(`/api/experiences/${experience._id}/change-access`)
      .set(secretHeader(second))
      .expect(404);
    await ExperienceChangeLink.updateOne(
      { experience: experience._id, member: author._id },
      { $set: { expiresAt: new Date(0) } },
    );
    await authorAgent
      .post(`/api/experiences/${experience._id}/change-requests`)
      .set(secretHeader(second))
      .send({ kind: 'remove' })
      .expect(403);
    await authorAgent
      .get(`/api/experiences/${experience._id}/change-requests/mine`)
      .expect(200);
    const none = await ExperienceChangeRequest.countDocuments();
    expect(none).toBe(0);

    await authorAgent.get('/api/admin/experience-change-requests').expect(403);
    await authorAgent
      .post(`/api/admin/experiences/${experience._id}/change-links`)
      .send({ memberId: author._id })
      .expect(403);
  });

  it('validates admin selection and member change payloads', async () => {
    await adminAgent.get('/api/admin/experiences').expect(400);
    await adminAgent
      .get('/api/admin/experiences')
      .query({ username: 'x'.repeat(101) })
      .expect(400);
    const unknown = await adminAgent
      .get('/api/admin/experiences')
      .query({ username: 'fictional-nobody' })
      .expect(200);
    expect(unknown.body).toEqual([]);
    await adminAgent
      .post('/api/admin/experiences/invalid/change-links')
      .send({ memberId: author._id })
      .expect(400);
    await adminAgent
      .post(`/api/admin/experiences/${experience._id}/change-links`)
      .send({ memberId: 'invalid' })
      .expect(400);
    await adminAgent
      .post(`/api/admin/experiences/${experience._id}/change-links`)
      .send({ memberId: 123 })
      .expect(400);
    await adminAgent
      .post(`/api/admin/experiences/${experience._id}/change-links`)
      .send({ memberId: {} })
      .expect(400);
    await adminAgent
      .post(
        `/api/admin/experiences/${new mongoose.Types.ObjectId()}/change-links`,
      )
      .send({ memberId: author._id })
      .expect(404);
    await adminAgent
      .post(`/api/admin/experiences/${experience._id}/change-links`)
      .send({ memberId: new mongoose.Types.ObjectId() })
      .expect(400);
    await adminAgent
      .post('/api/admin/experience-change-requests/invalid/decision')
      .send({ decision: 'approve' })
      .expect(400);
    await adminAgent
      .post(
        `/api/admin/experience-change-requests/${new mongoose.Types.ObjectId()}/decision`,
      )
      .send({ decision: 'invalid' })
      .expect(400);

    const secret = await issue(author._id.toString());
    await authorAgent
      .get('/api/experiences/invalid/change-access')
      .set(secretHeader(secret))
      .expect(400);
    await authorAgent
      .get('/api/experiences/invalid/change-requests/mine')
      .expect(400);
    await authorAgent
      .get(`/api/experiences/${experience._id}/change-access`)
      .expect(403);
    await authorAgent
      .get(`/api/experiences/${experience._id}/change-access`)
      .set(secretHeader('invalid'))
      .expect(403);
    await authorAgent
      .post(`/api/experiences/${experience._id}/change-requests`)
      .set(secretHeader(secret))
      .send({ kind: 'invalid' })
      .expect(400);
    await authorAgent
      .post('/api/experiences/invalid/change-requests')
      .set(secretHeader(secret))
      .send({ kind: 'remove' })
      .expect(400);
    await authorAgent
      .post(`/api/experiences/${experience._id}/change-requests`)
      .set(secretHeader(secret))
      .send({ kind: 'remove', proposed: {} })
      .expect(400);
    for (const proposed of [
      undefined,
      'not-an-object',
      {
        feedbackPublic: 'Changed',
        recommend: 'invalid',
        interactions: { met: true, host: false, guest: false },
      },
      {
        feedbackPublic: 'Changed',
        recommend: 'no',
        interactions: { met: 'yes', host: false, guest: false },
      },
      {
        feedbackPublic: 'Changed',
        recommend: 'no',
        interactions: null,
      },
      {
        feedbackPublic: 'Changed',
        recommend: 'no',
        interactions: { met: false, host: false, guest: false },
      },
      {
        feedbackPublic: 'x'.repeat(3000),
        recommend: 'no',
        interactions: { met: true, host: false, guest: false },
      },
    ]) {
      await authorAgent
        .post(`/api/experiences/${experience._id}/change-requests`)
        .set(secretHeader(secret))
        .send({ kind: 'edit', proposed })
        .expect(400);
    }
  });

  it('passes null and missing request bodies through the controller error path', async () => {
    const secret = await issue(author._id.toString());
    const next = vi.fn();
    const { response } = createTestResponse();

    await memberChanges.submit(
      {
        params: { id: String(experience._id) },
        body: null,
        user: authorIdentity(),
        get: () => secret,
      },
      response,
      next,
    );
    expect(next).toHaveBeenCalledTimes(1);
    expect(next.mock.calls[0][0]).toBeInstanceOf(TypeError);

    next.mockClear();
    await adminChanges.issueLink(
      {
        params: { id: String(experience._id) },
        body: undefined,
        query: {},
        user: authorIdentity(),
      },
      response,
      next,
    );
    expect(next).toHaveBeenCalledTimes(1);
    expect(next.mock.calls[0][0]).toBeInstanceOf(TypeError);
  });

  it('checks invalid admin IDs before reading null request bodies', async () => {
    const next = vi.fn();
    const { response, statusSpy, jsonSpy } = createTestResponse();

    await adminChanges.issueLink(
      {
        params: { id: 'invalid' },
        query: {},
        body: null,
        user: authorIdentity(),
      },
      response,
      next,
    );
    expect(matchesCalls(statusSpy, 'calledWith', [400])).toBe(true);
    expect(
      matchesCalls(jsonSpy, 'calledWith', [
        { message: 'Invalid Experience or member.' },
      ]),
    ).toBe(true);
    expect(next).not.toHaveBeenCalled();

    statusSpy.mockClear();
    jsonSpy.mockClear();
    await adminChanges.decide(
      {
        params: { id: 'invalid' },
        query: {},
        body: null,
        user: authorIdentity(),
      },
      response,
      next,
    );
    expect(matchesCalls(statusSpy, 'calledWith', [400])).toBe(true);
    expect(
      matchesCalls(jsonSpy, 'calledWith', [
        { message: 'Invalid review decision.' },
      ]),
    ).toBe(true);
    expect(next).not.toHaveBeenCalled();
  });

  it('reports processing and keeps unavailable Experiences rejectable', async () => {
    const secret = await issue(author._id.toString());
    const submitted = await authorAgent
      .post(`/api/experiences/${experience._id}/change-requests`)
      .set(secretHeader(secret))
      .send({ kind: 'remove' })
      .expect(201);
    await ExperienceChangeRequest.updateOne(
      { _id: String(submitted.body._id) },
      { $set: { status: 'processing' } },
    );
    const mine = await authorAgent
      .get(`/api/experiences/${experience._id}/change-requests/mine`)
      .expect(200);
    expect(mine.body.status).toBe('processing');
    await ExperienceChangeRequest.updateOne(
      { _id: String(submitted.body._id) },
      { $set: { status: 'pending' } },
    );
    await Experience.updateOne(
      { _id: experience._id },
      { $set: { removedAt: new Date() } },
    );
    await adminAgent
      .post(
        `/api/admin/experience-change-requests/${submitted.body._id}/decision`,
      )
      .send({ decision: 'approve' })
      .expect(409);
    const pending = await ExperienceChangeRequest.findById(submitted.body._id);
    if (!pending) throw new Error('Expected the request to remain pending');
    expect(pending.status).toBe('pending');
  });

  it('returns a conflict when a concurrent request wins the unique index', async () => {
    const secret = await issue(author._id.toString());
    stubMethod(ExperienceChangeRequest, 'create').mockRejectedValue({
      code: 11000,
    });
    await authorAgent
      .post(`/api/experiences/${experience._id}/change-requests`)
      .set(secretHeader(secret))
      .send({ kind: 'remove' })
      .expect(409);
  });

  it('preserves the error path for nullish and primitive create rejections', async () => {
    const secret = await issue(author._id.toString());
    const { response } = createTestResponse();
    const request: MemberRequest = {
      params: { id: String(experience._id) },
      body: { kind: 'remove' },
      user: authorIdentity(),
      get: () => secret,
    };

    for (const error of [null, undefined]) {
      stubMethod(ExperienceChangeRequest, 'create').mockImplementation(() =>
        Promise.reject(error),
      );
      let rejected: unknown;
      try {
        await memberChanges.submit(request, response, vi.fn());
      } catch (caught) {
        rejected = caught;
      }
      if (!(rejected instanceof TypeError)) {
        throw new Error('Expected the rejected handler to throw a TypeError');
      }
      expect(rejected).toBeInstanceOf(TypeError);
      vi.restoreAllMocks();
    }

    const primitiveError = 'Database unavailable';
    const next = vi.fn();
    stubMethod(ExperienceChangeRequest, 'create').mockImplementation(() =>
      Promise.reject(primitiveError),
    );
    await memberChanges.submit(request, response, next);
    expect(next).toHaveBeenCalledExactlyOnceWith(primitiveError);
    vi.restoreAllMocks();
  });

  it('passes database failures to the API error handler', async () => {
    const error = new Error('Database unavailable');
    const next = vi.fn();
    stubMethod(Experience, 'findById').mockThrow(error);
    const memberRequest: MemberRequest = {
      params: { id: String(experience._id) },
      body: undefined,
      user: authorIdentity(),
      get: () => undefined,
    };
    await memberChanges.readAccess(
      memberRequest,
      createTestResponse().response,
      next,
    );
    await memberChanges.readMine(
      memberRequest,
      createTestResponse().response,
      next,
    );
    await memberChanges.submit(
      memberRequest,
      createTestResponse().response,
      next,
    );
    expect(next.mock.calls.length).toBe(3);
    expect(matchesCalls(next, 'alwaysCalledWithExactly', [error])).toBe(true);
    vi.restoreAllMocks();

    stubMethod(User, 'findOne').mockThrow(error);
    await adminChanges.findExperiences(
      {
        params: {},
        query: { username: 'fictional' },
        body: undefined,
        user: authorIdentity(),
      } satisfies AdminFindRequest,
      createTestResponse().response,
      next,
    );
    vi.restoreAllMocks();
    stubMethod(Experience, 'findOne').mockThrow(error);
    await adminChanges.issueLink(
      {
        params: { id: String(experience._id) },
        body: { memberId: String(author._id) },
        query: {},
        user: authorIdentity(),
      } satisfies AdminIssueRequest,
      createTestResponse().response,
      next,
    );
    vi.restoreAllMocks();
    stubMethod(ExperienceChangeRequest, 'find').mockThrow(error);
    await adminChanges.listRequests(
      {
        params: {},
        query: {},
        body: undefined,
        user: authorIdentity(),
      } satisfies AdminListRequest,
      createTestResponse().response,
      next,
    );
    vi.restoreAllMocks();
    stubMethod(ExperienceChangeRequest, 'findOne').mockThrow(error);
    await adminChanges.decide(
      {
        params: { id: String(experience._id) },
        body: { decision: 'approve' },
        query: {},
        user: authorIdentity(),
      } satisfies AdminDecisionRequest,
      createTestResponse().response,
      next,
    );
    expect(next.mock.calls.length).toBe(7);
    expect(matchesCalls(next, 'alwaysCalledWithExactly', [error])).toBe(true);
  });

  it('can approve an unchanged edit even when MongoDB modifies no values', async () => {
    experience.feedbackPublic = '';
    await experience.save();
    const secret = await issue(String(author._id));
    const proposed = {
      feedbackPublic: experience.feedbackPublic,
      recommend: experience.recommend,
      interactions: { met: true, host: false, guest: false },
    };
    const submitted = await authorAgent
      .post(`/api/experiences/${experience._id}/change-requests`)
      .set(secretHeader(secret))
      .send({ kind: 'edit', proposed })
      .expect(201);
    await adminAgent
      .post(
        `/api/admin/experience-change-requests/${submitted.body._id}/decision`,
      )
      .send({ decision: 'approve' })
      .expect(200);
    const reviewed = await ExperienceChangeRequest.findById(submitted.body._id);
    expect(reviewed.status).toBe('approved');
    expect(reviewed.active).toBe(false);
  });
  it('can retry edit approval after the experience changed but saving the decision failed', async () => {
    const pending = await ExperienceChangeRequest.create({
      experience: experience._id,
      requester: author._id,
      kind: 'edit',
      proposed: {
        feedbackPublic: 'An anonymous revised Experience.',
        recommend: 'no',
        interactions: { met: true, host: false, guest: true },
      },
    });
    const failedQuery = ExperienceChangeRequest.updateOne({}, {});
    stubMethod(failedQuery, 'exec').mockRejectedValue(
      new Error('Temporary decision write failure'),
    );
    const save = vi.spyOn(ExperienceChangeRequest, 'updateOne');
    save.mockReturnValueOnce(failedQuery);
    const decisionUrl = `/api/admin/experience-change-requests/${pending._id}/decision`;
    await adminAgent
      .post(decisionUrl)
      .send({ decision: 'approve' })
      .expect(500);

    // The queue reads live values, not a snapshot from before the edit.
    const queue = await adminAgent
      .get('/api/admin/experience-change-requests')
      .expect(200);
    expect(queue.body).toHaveLength(1);
    expect(queue.body[0].status).toBe('processing');
    expect(queue.body[0].experience.feedbackPublic).toBe(
      queue.body[0].proposed.feedbackPublic,
    );
    expect(queue.body[0].experience.recommend).toBe(
      queue.body[0].proposed.recommend,
    );
    await adminAgent.post(decisionUrl).send({ decision: 'reject' }).expect(409);
    const applied = await Experience.findById(experience._id)
      .select('+appliedChangeRequests')
      .lean<{ appliedChangeRequests: import('mongoose').Types.ObjectId[] }>();
    expect(applied!.appliedChangeRequests.map(String)).toEqual([
      String(pending._id),
    ]);
    // Retry must not overwrite subsequent changes after an uncertain response.
    await Experience.updateOne(
      { _id: experience._id },
      { $set: { feedbackPublic: 'A later anonymous correction.' } },
    );

    await adminAgent
      .post(decisionUrl)
      .send({ decision: 'approve' })
      .expect(200);
    const reviewed = await ExperienceChangeRequest.findById(pending._id);
    expect(reviewed.status).toBe('approved');
    expect(reviewed.active).toBe(false);
    expect(
      (await Experience.findById(experience._id).orFail()).feedbackPublic!,
    ).toBe('A later anonymous correction.');
    const emptyQueue = await adminAgent
      .get('/api/admin/experience-change-requests')
      .expect(200);
    expect(emptyQueue.body[0].status).toBe('approved');
  });
  it('finishes removal after a decision write failure without changing its original audit details', async () => {
    const pending = await ExperienceChangeRequest.create({
      experience: experience._id,
      requester: author._id,
      kind: 'remove',
    });
    const failedQuery = ExperienceChangeRequest.updateOne({}, {});
    stubMethod(failedQuery, 'exec').mockRejectedValue(
      new Error('Decision unavailable'),
    );
    const finalise = vi.spyOn(ExperienceChangeRequest, 'updateOne');
    finalise.mockReturnValueOnce(failedQuery);
    const url = `/api/admin/experience-change-requests/${pending._id}/decision`;
    await adminAgent.post(url).send({ decision: 'approve' }).expect(500);
    const removed = await Experience.findById(experience._id).lean().orFail();
    await adminAgent.post(url).send({ decision: 'reject' }).expect(409);
    await adminAgent.post(url).send({ decision: 'approve' }).expect(200);
    const retried = await Experience.findById(experience._id).lean().orFail();
    expect(retried.removedAt!.toISOString()).toBe(
      removed.removedAt!.toISOString(),
    );
    expect(String(retried.removedBy)).toBe(String(removed.removedBy));
    expect((await ExperienceChangeRequest.findById(pending._id)).status).toBe(
      'approved',
    );
  });
  it('recovers a lost Experience write response and keeps the original comparison', async () => {
    const secret = await issue(String(author._id));
    const submitted = await authorAgent
      .post(`/api/experiences/${experience._id}/change-requests`)
      .set(secretHeader(secret))
      .send({
        kind: 'edit',
        proposed: {
          feedbackPublic: 'Revised feedback',
          recommend: 'no',
          interactions: { met: true, host: false, guest: false },
        },
      })
      .expect(201);
    const write = Experience.updateOne.bind(Experience);
    const stub = stubMethod(Experience, 'updateOne').mockImplementation(
      (...args) => {
        const query = write(...(args as Parameters<typeof write>));
        const exec = query.exec.bind(query);
        stubMethod(query, 'exec').mockImplementation(async () => {
          await exec();
          throw new Error('Response lost');
        });
        return query;
      },
    );
    const url = `/api/admin/experience-change-requests/${submitted.body._id}/decision`;
    await adminAgent.post(url).send({ decision: 'approve' }).expect(500);
    stub.mockRestore();
    const queue = await adminAgent
      .get('/api/admin/experience-change-requests')
      .expect(200);
    expect(queue.body[0].original.feedbackPublic).toBe(
      'An anonymous original Experience.',
    );
    expect(queue.body[0].experience.feedbackPublic).toBe('Revised feedback');
    await adminAgent.post(url).send({ decision: 'reject' }).expect(409);
    await adminAgent.post(url).send({ decision: 'approve' }).expect(200);
  });
  it('retries an approval whose Experience write failed before applying anything', async () => {
    const pending = await ExperienceChangeRequest.create({
      experience: experience._id,
      requester: author._id,
      kind: 'remove',
      status: 'processing',
    });
    const failedQuery = Experience.updateOne({}, {});
    stubMethod(failedQuery, 'exec').mockRejectedValue(
      new Error('Write unavailable'),
    );
    const stub = stubMethod(Experience, 'updateOne').mockReturnValue(
      failedQuery,
    );
    const url = `/api/admin/experience-change-requests/${pending._id}/decision`;
    await adminAgent.post(url).send({ decision: 'approve' }).expect(500);
    stub.mockRestore();
    expect(
      await Experience.findById(experience._id).lean().orFail(),
    ).not.toHaveProperty('removedAt');
    await adminAgent.post(url).send({ decision: 'approve' }).expect(200);
    expect(
      (await Experience.findById(experience._id).lean().orFail()).removedAt!,
    ).toBeInstanceOf(Date);
  });
});
