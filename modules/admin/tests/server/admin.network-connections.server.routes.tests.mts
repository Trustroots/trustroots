import { expect } from 'vitest';
import type {
  TestExpressApp,
  TestAgent,
} from '../../../../testutils/server/model-contracts.mts';
import mongoose from 'mongoose';
import request from 'supertest';
import assert from 'node:assert/strict';
import express from '../../../../config/lib/express.mts';
import * as utils from '../../../../testutils/server/data.server.testutil.mts';

describe('Admin network connections routes', () => {
  let app: TestExpressApp;
  let adminAgent: TestAgent;
  let supportAgent: TestAgent;
  let regularAgent: TestAgent;
  let welcomeAgent: TestAgent;
  let savedUsers: Array<{ _id: import('mongoose').Types.ObjectId }>;

  before(async () => {
    app = await express.init(mongoose.connection);
  });

  beforeEach(async () => {
    const users = utils.generateUsersWithSharedPassword(4);
    users[0]!.roles = ['user', 'admin'];
    users[1]!.roles = ['user', 'support-team'];
    users[2]!.roles = ['user'];
    users[3]!.roles = ['user', 'welcome-team'];
    savedUsers = await utils.saveUsersWithCachedPasswords(users);
    adminAgent = request.agent(app);
    supportAgent = request.agent(app);
    regularAgent = request.agent(app);
    welcomeAgent = request.agent(app);
    await utils.signIn(users[0]!, adminAgent);
    await utils.signIn(users[1]!, supportAgent);
    await utils.signIn(users[2]!, regularAgent);
    await utils.signIn(users[3]!, welcomeAgent);
  });

  afterEach(utils.clearDatabase);

  it('finds previous and current email addresses for staff only', async () => {
    const id = savedUsers[2]!._id;
    await mongoose.connection.collection('users').updateOne(
      { _id: id },
      {
        $set: {
          email: 'current@example.test',
          connectionSearchKeys: ['email:previous@example.test'],
        },
      },
    );
    for (const address of ['previous@example.test', 'current@example.test']) {
      const response = await supportAgent
        .post('/api/admin/network-connections')
        .send({ network: 'email', identifier: address.toUpperCase() })
        .expect('Cache-Control', 'private, no-store')
        .expect(200);
      const [match] = response.body.members;
      assert.deepEqual(
        response.body.members.map((member: { _id: string }) => member._id),
        [String(id)],
      );
      assert.equal(match.identifier, address);
      assert.equal(match.current, address.startsWith('current'));
      await regularAgent
        .post('/api/admin/network-connections')
        .send({ network: 'email', identifier: address })
        .expect(403);
    }
  });

  it('allows administrators and support staff, and rejects other roles', async () => {
    await request(app).post('/api/admin/network-connections').expect(403);
    await request(app)
      .get(`/api/admin/network-connections/${new mongoose.Types.ObjectId()}`)
      .expect(403);
    await regularAgent.post('/api/admin/network-connections').expect(403);
    await regularAgent
      .get(`/api/admin/network-connections/${new mongoose.Types.ObjectId()}`)
      .expect(403);
    await welcomeAgent
      .post('/api/admin/network-connections')
      .send({ network: 'github', identifier: 'member' })
      .expect(403);

    await supportAgent
      .post('/api/admin/network-connections')
      .send({ network: 'github', identifier: 'member' })
      .expect(200);
    await adminAgent
      .post('/api/admin/network-connections')
      .send({ network: 'github', identifier: 'member' })
      .expect(200);
  });

  it('returns newest connection history first in stable pages of 50', async () => {
    const memberId = new mongoose.Types.ObjectId();
    const history = Array.from({ length: 51 }, (_, index) => ({
      network: 'facebook',
      oldIdentifier: index === 0 ? null : `profile-${index - 1}`,
      newIdentifier: `profile-${index}`,
      changedAt: new Date(Date.UTC(2020, 0, index)),
      initial: index === 0,
    }));
    await mongoose.connection.collection('users').insertOne({
      _id: memberId,
      username: 'history-member',
      displayName: 'History Member',
      email: 'history-member@example.test',
      roles: ['user'],
      extSitesCouchers: 'current-couchers-profile',
      connectionHistory: history,
      connectionSearchKeys: ['facebook:profile-50'],
    });

    const firstResponse = await adminAgent
      .get(`/api/admin/network-connections/${memberId}?page=1`)
      .expect(200);
    const firstPage = firstResponse.body as {
      current: Array<{ network: string; identifier: string }>;
      history: Array<{ newIdentifier: string }>;
      page: number;
      hasNextPage: boolean;
    };
    expect(firstPage.page).toBe(1);
    expect(firstPage.history.length).toBe(50);
    expect(firstPage.history[0]!.newIdentifier).toBe('profile-50');
    expect(firstPage.history[49]!.newIdentifier).toBe('profile-1');
    expect(firstPage.current).toContainEqual({
      network: 'couchers',
      identifier: 'current-couchers-profile',
    });
    expect(firstPage.hasNextPage).toBe(true);

    const secondResponse = await supportAgent
      .get(`/api/admin/network-connections/${memberId}?page=2`)
      .expect(200);
    const secondPage = secondResponse.body as {
      history: Array<{ newIdentifier: string }>;
      page: number;
      hasNextPage: boolean;
    };
    expect(secondPage.page).toBe(2);
    expect(secondPage.history.length).toBe(1);
    expect(secondPage.history[0]!.newIdentifier).toBe('profile-0');
    expect(secondPage.hasNextPage).toBe(false);

    await mongoose.connection
      .collection('users')
      .updateOne({ _id: memberId }, { $pop: { connectionHistory: -1 } });
    const finalPage = await supportAgent
      .get(`/api/admin/network-connections/${memberId}`)
      .expect(200);
    assert.equal(finalPage.body.history.length, 50);
    assert.equal(finalPage.body.hasNextPage, false);
  });

  it('returns an empty history for a member without stored history', async () => {
    const id = savedUsers[2]!._id;
    await mongoose.connection
      .collection('users')
      .updateOne({ _id: id }, { $unset: { connectionHistory: 1 } });
    const response = await supportAgent
      .get(`/api/admin/network-connections/${id}`)
      .expect(200);
    assert.deepEqual(response.body.history, []);
    assert.equal(response.body.hasNextPage, false);
  });

  it('finds exact current and historical matches from profile URLs without duplicate member rows', async () => {
    const currentId = new mongoose.Types.ObjectId('000000000000000000000001');
    const historicalId = new mongoose.Types.ObjectId(
      '000000000000000000000002',
    );
    await mongoose.connection.collection('users').insertMany([
      {
        _id: currentId,
        username: 'current-match',
        displayName: 'Current Match',
        email: 'current-match@example.test',
        roles: ['user'],
        additionalProvidersData: { github: { login: 'RiverGuide' } },
        connectionHistory: [
          {
            network: 'github',
            oldIdentifier: null,
            newIdentifier: 'RiverGuide',
            changedAt: new Date('2024-01-01T00:00:00.000Z'),
            initial: true,
          },
        ],
        // Duplicate stored keys still produce one row for this member.
        connectionSearchKeys: ['github:riverguide', 'github:riverguide'],
      },
      {
        _id: historicalId,
        username: 'historical-match',
        displayName: 'Historical Match',
        email: 'historical-match@example.test',
        roles: ['user'],
        additionalProvidersData: { github: { login: 'DifferentHandle' } },
        connectionHistory: [
          {
            network: 'github',
            oldIdentifier: 'RiverGuide',
            newIdentifier: 'DifferentHandle',
            changedAt: new Date('2025-01-01T00:00:00.000Z'),
            initial: false,
          },
        ],
        connectionSearchKeys: ['github:riverguide', 'github:differenthandle'],
      },
    ]);

    const response = await supportAgent
      .post('/api/admin/network-connections')
      .send({ network: 'github', identifier: 'https://github.com/RiverGuide' })
      .expect(200);
    const body = response.body as {
      members: Array<{
        _id: string;
        username: string;
        identifier: string;
        current: boolean;
      }>;
      page: number;
      hasNextPage: boolean;
    };
    expect(body.members.map(member => member._id)).toEqual([
      currentId.toString(),
      historicalId.toString(),
    ]);
    expect(body.members.length).toBe(2);
    expect(body.members[0]!.username).toBe('current-match');
    expect(body.members[0]!.identifier).toBe('riverguide');
    expect(body.members[0]!.current).toBe(true);
    expect(body.members[1]!.username).toBe('historical-match');
    expect(body.members[1]!.current).toBe(false);
    expect(body.page).toBe(1);
    expect(body.hasNextPage).toBe(false);

    const auditEntries = await mongoose
      .model('AuditLog')
      .find({ user: savedUsers[1]!._id })
      .lean<Array<{ route?: string; query: unknown }>>();
    const searchAudit = auditEntries.find(entry =>
      entry.route?.endsWith('/network-connections'),
    );
    assert.ok(searchAudit);
    assert.deepStrictEqual(searchAudit.query, {
      page: 1,
      network: 'github',
    });
    assert.equal(JSON.stringify(searchAudit).includes('riverguide'), false);

    const unmatched = await adminAgent
      .post('/api/admin/network-connections')
      .send({
        network: 'github',
        identifier: 'https://github.com/no-such-member',
      })
      .expect(200);
    expect((unmatched.body as { members: unknown[] }).members.length).toBe(0);
  });

  it('paginates 51 matching members returned by MongoDB', async () => {
    const members = Array.from({ length: 51 }, (_, index) => ({
      _id: new mongoose.Types.ObjectId(
        (index + 100).toString(16).padStart(24, '0'),
      ),
      username: `bulk-member-${index}`,
      displayName: `Bulk Member ${index}`,
      email: `bulk-member-${index}@example.test`,
      roles: ['user'],
      additionalProvidersData: { github: { login: 'bulk-handle' } },
      connectionHistory: [],
      connectionSearchKeys: ['github:bulk-handle'],
    }));
    await mongoose.connection.collection('users').insertMany(members);

    const firstResponse = await supportAgent
      .post('/api/admin/network-connections')
      .send({ network: 'github', identifier: 'bulk-handle', page: '1' })
      .expect(200);
    const firstPage = firstResponse.body as {
      members: Array<{ _id: string; current: boolean }>;
      page: number;
      hasNextPage: boolean;
    };
    expect(firstPage.page).toBe(1);
    expect(firstPage.members.length).toBe(50);
    expect(firstPage.members[0]!._id).toBe(members[0]!._id.toString());
    expect(firstPage.members.every(member => member.current)).toBe(true);
    expect(firstPage.hasNextPage).toBe(true);

    const secondResponse = await adminAgent
      .post('/api/admin/network-connections')
      .send({ network: 'github', identifier: 'bulk-handle', page: '2' })
      .expect(200);
    const secondPage = secondResponse.body as {
      members: Array<{ _id: string; current: boolean }>;
      page: number;
      hasNextPage: boolean;
    };
    expect(secondPage.page).toBe(2);
    expect(secondPage.members.length).toBe(1);
    expect(secondPage.members[0]!._id).toBe(members[50]!._id.toString());
    expect(secondPage.members[0]!.current).toBe(true);
    expect(secondPage.hasNextPage).toBe(false);

    await mongoose.connection
      .collection('users')
      .deleteOne({ _id: members[50]!._id });
    const finalPage = await supportAgent
      .post('/api/admin/network-connections')
      .send({ network: 'github', identifier: 'bulk-handle' })
      .expect(200);
    assert.equal(finalPage.body.members.length, 50);
    assert.equal(finalPage.body.hasNextPage, false);
  });

  it('validates search and history requests at the route boundary', async () => {
    const invalidSearch = await supportAgent
      .post('/api/admin/network-connections')
      .send({ network: 'unknown', identifier: 'member' })
      .expect(400);
    expect(invalidSearch.body.message).toBe('Invalid connection search.');

    const missingHistory = await adminAgent
      .get(`/api/admin/network-connections/${new mongoose.Types.ObjectId()}`)
      .expect(404);
    expect(missingHistory.body.message).toBe('Member not found.');

    // A non-member path cannot be interpreted as an ObjectId by the controller.
    const invalidHistory = await adminAgent
      .get('/api/admin/network-connections/not-an-id')
      .expect(400);
    expect(invalidHistory.body.message).toBe(
      'Invalid connection history request.',
    );
  });
});
