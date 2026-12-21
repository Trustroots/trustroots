import { expect, vi, type Mock } from 'vitest';
import { stubMethod } from '../../../../testutils/server/mocks.mts';
import mongoose from 'mongoose';
import controller from '../../server/controllers/admin.audit-log.server.controller.mts';
import * as utils from '../../../../testutils/server/data.server.testutil.mts';
type UserRecord =
  import('../../../../testutils/server/model-contracts.mts').UserRecord;
type AuditLogRecord = {
  user: import('mongoose').Types.ObjectId;
  date?: Date;
  route?: string;
  body?: unknown;
  params?: unknown;
  query?: unknown;
  ip?: string;
};
type AuditHistoryItem = { user: { username: string }; body?: unknown };
type HistoricalActor = { username: string; roles?: string[] };
type MockResponse = {
  code: number;
  body: unknown;
  status(code: number): MockResponse;
  send(body: unknown): MockResponse;
  json(body: unknown): MockResponse;
};
const AuditLog = mongoose.model<AuditLogRecord>('AuditLog');
const User = mongoose.model<UserRecord>('User');
function response(): MockResponse {
  return {
    code: 200,
    body: null,
    status(code) {
      this.code = code;
      return this;
    },
    send(body) {
      this.body = body;
      return this;
    },
    json(body) {
      this.body = body;
      return this;
    },
  };
}
function historyBody(res: MockResponse): AuditHistoryItem[] {
  if (!Array.isArray(res.body)) throw new Error('Expected audit history array');
  if (!res.body.every(isAuditHistoryItem)) {
    throw new Error('Expected each history entry to have an actor username');
  }
  return res.body;
}
function actorsBody(res: MockResponse): HistoricalActor[] {
  if (!Array.isArray(res.body)) throw new Error('Expected actor array');
  if (!res.body.every(isHistoricalActor)) {
    throw new Error('Expected each actor to have a username and current roles');
  }
  return res.body;
}
function isAuditHistoryItem(item: unknown): item is AuditHistoryItem {
  if (typeof item !== 'object' || item === null || !('user' in item)) {
    return false;
  }
  const user = item.user;
  return (
    typeof user === 'object' &&
    user !== null &&
    'username' in user &&
    typeof user.username === 'string'
  );
}
function isHistoricalActor(actor: unknown): actor is HistoricalActor {
  return (
    typeof actor === 'object' &&
    actor !== null &&
    'username' in actor &&
    typeof actor.username === 'string' &&
    'roles' in actor &&
    Array.isArray(actor.roles) &&
    actor.roles.every(role => typeof role === 'string')
  );
}
describe('Audit history actor filters', () => {
  afterEach(async () => {
    vi.restoreAllMocks();
    await utils.clearDatabase();
  });
  it('filters history before limiting and intersects actor and current team', async () => {
    const members = utils.generateUsers(4);
    members[0].username = 'riveradmin';
    members[0].roles = ['user', 'admin'];
    members[1].username = 'forestwelcome';
    members[1].roles = ['user', 'welcome-team'];
    members[2].username = 'bothstaff';
    members[2].roles = ['user', 'admin', 'welcome-team'];
    const saved = await utils.saveUsers(members);
    await AuditLog.create([
      ...Array.from({ length: 101 }, (_, index) => ({
        user: saved[0]._id,
        date: new Date(2026, 0, index + 10),
        route: '/api/admin/users',
      })),
      {
        user: saved[1]._id,
        date: new Date('2025-01-01'),
        route: '/api/admin/acquisition-stories',
      },
      {
        user: saved[2]._id,
        date: new Date('2025-01-02'),
        route: '/api/admin/users',
      },
      {
        user: saved[3]._id,
        date: new Date('2025-01-03'),
        route: '/api/admin/users',
      },
    ]);
    const res = response();
    await controller.list({ query: { team: 'welcome-team' } }, res);
    expect(historyBody(res).map(item => item.user.username)).toEqual([
      'bothstaff',
      'forestwelcome',
    ]);
    await controller.list({ query: { username: '  FORESTWELCOME  ' } }, res);
    expect(historyBody(res).length).toBe(1);
    await controller.list(
      { query: { username: 'forestwelcome', team: 'admin' } },
      res,
    );
    expect(res.body).toEqual([]);
    await controller.list(
      { query: { username: 'bothstaff', team: 'admin' } },
      res,
    );
    expect(historyBody(res).length).toBe(1);
    await controller.list({ query: { team: 'admin' } }, res);
    expect(historyBody(res).length).toBe(100);
    expect(
      historyBody(res).every(item => item.user.username === 'riveradmin'),
    ).toBe(true);
    await controller.list({ query: { username: 'missingstaff' } }, res);
    expect(res.body).toEqual([]);
    await User.updateOne(
      { _id: saved[1]._id },
      { $pull: { roles: 'welcome-team' } },
    );
    await controller.list(
      { query: { username: 'forestwelcome', team: 'welcome-team' } },
      res,
    );
    expect(res.body).toEqual([]);
  });
  it('intersects moderation actions with actor, team and viewer filters', async () => {
    const members = utils.generateUsers(2);
    members[0].roles = ['user', 'admin', 'support-team'];
    members[1].roles = ['user', 'support-team'];
    const [viewer, support] = await utils.saveUsers(members);
    const route = '/api/admin/user/change-role';
    await AuditLog.create([
      { user: viewer._id, route, body: { role: 'shadowban', action: 'add' } },
      { user: support._id, route, body: { role: 'shadowban' } },
      {
        user: support._id,
        route,
        body: { role: 'shadowban', action: 'remove' },
      },
      { user: support._id, route, body: { role: 'suspended', action: 'add' } },
      {
        user: support._id,
        route: '/api/admin/users',
        body: { role: 'shadowban' },
      },
    ]);
    const req = {
      user: { _id: viewer._id },
      query: { team: 'support-team', action: 'shadowban', hideOwn: 'true' },
    };
    const res = response();
    await controller.list(req, res);
    expect(historyBody(res).map(item => item.user.username)).toEqual([
      support.username,
    ]);
    expect(historyBody(res)[0].body).toEqual({ role: 'shadowban' });
    await controller.list(
      { ...req, query: { ...req.query, username: viewer.username } },
      res,
    );
    expect(res.body).toEqual([]);
    await controller.list(
      { ...req, query: { ...req.query, hideOwn: 'false' } },
      res,
    );
    expect(historyBody(res).length).toBe(2);
    await controller.list(
      { ...req, query: { ...req.query, action: 'suspend' } },
      res,
    );
    expect(historyBody(res).map(item => item.user.username)).toEqual([
      support.username,
    ]);
    expect(historyBody(res)[0].body).toEqual({
      role: 'suspended',
      action: 'add',
    });
    await controller.list({ ...req, query: { action: '' } }, res);
    expect(res.code).toBe(200);
    expect(historyBody(res).length).toBe(5);
  });
  it('rejects unsupported teams and non-string filters', async () => {
    for (const query of [
      { team: 'unknown' },
      { username: ['river'] },
      { team: ['admin'] },
      { team: null },
      { action: ['shadowban'] },
      { action: 'remove' },
      { hideOwn: 'yes' },
    ]) {
      const res = response();
      await controller.list({ query }, res);
      expect(res.code).toBe(400);
      expect(res.body).toEqual({ message: 'Invalid audit log filters.' });
    }
  });
  it('reports a failed actor lookup', async () => {
    (stubMethod(User, 'find') as unknown as Mock).mockReturnValue({
      select: () => ({
        lean: async () => {
          throw new Error('Actor lookup failed');
        },
      }),
    });
    const res = response();
    await controller.list({ query: { username: 'river' } }, res);
    expect(res.code).toBe(400);
  });
  it('lists historical actors with current roles and no sensitive fields', async () => {
    const members = utils.generateUsers(3);
    members[0].username = 'riveradmin';
    members[0].roles = ['user', 'admin'];
    members[1].username = 'forestwelcome';
    members[1].roles = ['user', 'welcome-team'];
    const saved = await utils.saveUsers(members);
    await AuditLog.create([
      { user: saved[0]._id },
      { user: saved[0]._id },
      { user: saved[1]._id },
      { user: new mongoose.Types.ObjectId() },
    ]);
    const res = response();
    await controller.actors({}, res);
    expect(actorsBody(res).map(actor => actor.username)).toEqual([
      'forestwelcome',
      'riveradmin',
    ]);
    expect(actorsBody(res)[0].roles).toContain('welcome-team');
    expect(actorsBody(res)[0]).not.toHaveProperty('password');
  });
  it('returns no actor options without history', async () => {
    const res = response();
    await controller.actors({}, res);
    expect(res.body).toEqual([]);
  });
  it('reports failed history lookups', async () => {
    stubMethod(AuditLog, 'distinct').mockRejectedValue(
      new Error('History lookup failed'),
    );
    const res = response();
    await controller.actors({}, res);
    expect(res.code).toBe(400);
  });
});
