import { expect, vi } from 'vitest';
import { stubMethod } from '../../../../testutils/server/mocks.mts';
import { hashIpAddress } from '../../../core/server/services/ip-hash.server.service.mts';
import mongoose from 'mongoose';
import winston from 'winston';
import adminAuditLog from './../../server/controllers/admin.audit-log.server.controller.mts';
import * as utils from '../../../../testutils/server/data.server.testutil.mts';
import mockModule from '../../../../testutils/server/mock-module.mts';
/**
 * Unit tests for the admin audit log controller.
 */

type AuditLogController =
  typeof import('../../server/controllers/admin.audit-log.server.controller.mts');

type AuditLogRecord = {
  body: Record<string, unknown>;
  ipHash: string;
  route: string;
  user: import('mongoose').Types.ObjectId | { username: string };
  params?: Record<string, unknown>;
  query?: Record<string, unknown>;
};
type AuditLogModel = import('mongoose').Model<AuditLogRecord>;
type AuditLogItem = AuditLogRecord & { user: { username: string } };
type TestQuery<T> =
  import('../../../../testutils/server/model-contracts.mts').TestQuery<T>;
type AuditLogResponse = {
  statusCode: number;
  body: unknown;
  status(code: number): AuditLogResponse;
  send(body: unknown): AuditLogResponse;
  json(body: unknown): AuditLogResponse;
  waitForResponse(): Promise<AuditLogResponse>;
};

const AuditLog: AuditLogModel = mongoose.model<AuditLogRecord>('AuditLog');

function mockResponse(): AuditLogResponse {
  let resolveResponse: (response: AuditLogResponse) => void = () => {
    throw new Error('Response completion has not been initialised');
  };
  const promise = new Promise<AuditLogResponse>(resolve => {
    resolveResponse = resolve;
  });
  const res: AuditLogResponse = {
    statusCode: 200,
    body: null,
    status(code) {
      res.statusCode = code;
      return res;
    },
    send(body) {
      res.body = body;
      resolveResponse(res);
      return res;
    },
    json(body) {
      res.body = body;
      resolveResponse(res);
      return res;
    },
    waitForResponse() {
      return promise;
    },
  };
  return res;
}

function auditLogItems(value: unknown): AuditLogItem[] {
  if (
    !Array.isArray(value) ||
    !value.every(
      (item): item is AuditLogItem =>
        typeof item === 'object' &&
        item !== null &&
        'body' in item &&
        typeof item.body === 'object' &&
        item.body !== null &&
        'ipHash' in item &&
        typeof item.ipHash === 'string' &&
        'route' in item &&
        typeof item.route === 'string' &&
        'user' in item &&
        typeof item.user === 'object' &&
        item.user !== null &&
        'username' in item.user &&
        typeof item.user.username === 'string',
    )
  ) {
    throw new Error('Expected populated audit log entries');
  }
  return value;
}

function stubFind(execute: () => Promise<AuditLogRecord[] | null>): void {
  const query: TestQuery<AuditLogRecord[] | null> & {
    select(): TestQuery<AuditLogRecord[] | null>;
  } = {
    select() {
      return this;
    },
    sort() {
      return this;
    },
    limit() {
      return this;
    },
    populate() {
      return this;
    },
    exec: execute,
  };
  stubMethod(AuditLog, 'find').mockReturnValue(
    query as unknown as ReturnType<typeof AuditLog.find>,
  );
}

describe('Admin audit log controller unit tests', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    return utils.clearDatabase();
  });

  it('records only allowlisted thread ids for Support and everything for admins', async () => {
    const saved: Array<{ route: string; body: Record<string, unknown> }> = [];
    stubMethod(AuditLog.prototype, 'save').mockImplementation(function (
      this: InstanceType<AuditLogModel>,
    ) {
      saved.push({ route: this.route, body: this.body });
      return Promise.resolve(this);
    });
    const [a, b, c] = Array.from({ length: 3 }, () =>
      new mongoose.Types.ObjectId().toString(),
    );
    const inspect = (
      path: string,
      body: Record<string, unknown>,
      extra: { roles?: string[]; userIdFromUsername?: mongoose.Types.ObjectId },
    ) =>
      new Promise<void>(resolve =>
        adminAuditLog.recordThreadInspection(
          {
            body,
            params: {},
            query: {},
            route: { path },
            user: { _id: new mongoose.Types.ObjectId(), roles: extra.roles },
            userIdFromUsername: extra.userIdFromUsername,
            get: () => null,
            ip: '127.0.0.1',
          },
          mockResponse(),
          () => resolve(),
        ),
      );
    const support = { roles: ['support-team'] };

    await inspect(
      '/api/admin/threads',
      { userId: a, note: 'kept' },
      {
        roles: ['admin'],
      },
    );
    await inspect('/api/admin/threads', { userId: a, user1: b }, support);
    await inspect('/api/admin/messages', { user1: a, user2: b, userId: c }, {});
    await inspect(
      '/api/admin/messages',
      { user1: [a], user2: `x${b}` },
      support,
    );
    await inspect('/api/admin/messages', { user1: `${a}x` }, support);
    await inspect(
      '/api/admin/threads',
      {},
      {
        ...support,
        userIdFromUsername: new mongoose.Types.ObjectId(c),
      },
    );

    expect(saved).toEqual([
      { route: '/api/admin/threads', body: { userId: a, note: 'kept' } },
      { route: '/api/admin/threads', body: { userId: a } },
      { route: '/api/admin/messages', body: { user1: a, user2: b } },
      { route: '/api/admin/messages', body: {} },
      { route: '/api/admin/messages', body: {} },
      { route: '/api/admin/threads', body: { userId: c } },
    ]);
  });

  it('blocks Support thread reads when the audit write fails', async () => {
    stubMethod(AuditLog.prototype, 'save').mockRejectedValue(
      new Error('save failed'),
    );
    const logged = stubMethod(winston, 'log');
    const res = mockResponse();
    const next = vi.fn();
    adminAuditLog.recordThreadInspection(
      {
        body: { user1: new mongoose.Types.ObjectId().toString() },
        params: {},
        query: {},
        route: { path: '/api/admin/messages' },
        user: { _id: new mongoose.Types.ObjectId(), roles: ['support-team'] },
        get: () => null,
        ip: '127.0.0.1',
      },
      res,
      next,
    );
    const response = await res.waitForResponse();
    expect(response.statusCode).toBe(500);
    expect(response.body).toEqual({
      message: 'Unable to record thread access.',
    });
    expect(next).not.toHaveBeenCalled();
    const [level, message, meta] = logged.mock.calls.at(-1)! as unknown[];
    expect([level, message, Object.keys(meta as object)]).toEqual([
      'error',
      'Failed storing thread inspection audit entry.',
      ['error'],
    ]);
  });

  describe('record', () => {
    it('stores audit log entries and continues the middleware chain', async () => {
      const [user] = await utils.saveUsers(utils.generateUsers(1));
      let nextCalled = false;

      const req = {
        body: {
          action: 'search',
          ipAddress: '203.0.113.30',
          ipHash: 'untrusted',
        },
        params: {},
        query: { q: 'foo', ip: '203.0.113.30' },
        route: { path: '/api/admin/users' },
        user,
        get(header: string): string | null {
          if (header === 'X-Forwarded-For') {
            return '203.0.113.10';
          }
          return null;
        },
        ip: '127.0.0.1',
      };

      await new Promise<void>((resolve, reject) => {
        adminAuditLog.record(req, {}, (err?: Error | null) => {
          if (err) {
            return reject(err);
          }
          nextCalled = true;
          resolve();
        });
      });

      expect(nextCalled).toBe(true);

      const items = await AuditLog.find({ user: user._id }).exec();
      expect(items.length).toBe(1);
      expect(items[0].body).toEqual({ action: 'search' });
      expect(items[0].query).toEqual({ q: 'foo' });
      expect(items[0].toObject()).not.toHaveProperty('ip');
      expect(items[0].ipHash).toBe(hashIpAddress('127.0.0.1'));
    });

    it('prefers the Passenger client address over X-Forwarded-For', async () => {
      const [user] = await utils.saveUsers(utils.generateUsers(1));
      let nextCalled = false;

      const req = {
        body: { action: 'search' },
        params: {},
        query: {},
        route: { path: '/api/admin/users' },
        user,
        get(header: string): string | null {
          if (header === '!~Passenger-Client-Address') {
            return '10.0.0.1';
          }
          if (header === 'X-Forwarded-For') {
            return '203.0.113.10';
          }
          return null;
        },
        ip: '127.0.0.1',
      };

      await new Promise<void>((resolve, reject) => {
        adminAuditLog.record(req, {}, (err?: Error | null) => {
          if (err) {
            return reject(err);
          }
          nextCalled = true;
          resolve();
        });
      });

      expect(nextCalled).toBe(true);
      const items = await AuditLog.find({ user: user._id }).exec();
      expect(items[0].ipHash).toBe(hashIpAddress('10.0.0.1'));
    });

    it('still calls next when saving the audit log fails', async () => {
      const [user] = await utils.saveUsers(utils.generateUsers(1));
      stubMethod(AuditLog.prototype, 'save').mockRejectedValue(
        new Error('save failed'),
      );
      let nextCalled = false;

      await new Promise<void>(resolve => {
        adminAuditLog.record(
          {
            body: { action: 'search' },
            params: {},
            query: {},
            route: { path: '/api/admin/users' },
            user,
            get: () => null,
            ip: '127.0.0.1',
          },
          {},
          () => {
            nextCalled = true;
            resolve();
          },
        );
      });

      expect(nextCalled).toBe(true);
    });
  });

  describe('list', () => {
    it('excludes historical raw addresses before migration', async () => {
      const [user] = await utils.saveUsers(utils.generateUsers(1));
      await AuditLog.collection.insertOne({
        user: user._id,
        route: '/api/admin/users/by-last-ip-address',
        ip: '203.0.113.10',
        body: { ipAddress: '203.0.113.20', action: 'search' },
        query: { ip: '203.0.113.20', ipAddress: '203.0.113.20' },
      });
      const res = mockResponse();
      await adminAuditLog.list({}, res);
      const result = JSON.stringify(res.body);
      expect(result).toContain('search');
      expect(result).not.toContain('203.0.113.');
      expect(result).not.toContain('ipAddress');
    });

    it('returns stored audit log entries', async () => {
      const [user] = await utils.saveUsers(utils.generateUsers(1));

      await new AuditLog({
        user: user._id,
        route: '/api/admin/users',
        body: { action: 'search' },
        ipHash: hashIpAddress('127.0.0.1'),
      }).save();

      const res = mockResponse();
      adminAuditLog.list({}, res);
      await res.waitForResponse();

      const entries = auditLogItems(res.body);
      expect(entries.length).toBe(1);
      expect(entries[0].user.username).toBe(user.username);
    });

    it('returns an empty array when audit log lookup returns null', async () => {
      stubFind(async () => null);

      const res = mockResponse();
      adminAuditLog.list({}, res);
      await res.waitForResponse();

      expect(res.body).toEqual([]);
    });

    it('returns 400 when audit log lookup fails', async () => {
      stubFind(async () => {
        throw new Error('lookup failed');
      });

      const res = mockResponse();
      adminAuditLog.list({}, res);
      await res.waitForResponse();
      expect(res.statusCode).toBe(400);
    });
  });

  describe('behaviour against stored data', () => {
    it('logs a failed save with the error', async () => {
      const logged: Array<{ level: string; message: string; detail: unknown }> =
        [];
      const { default: controller } = await mockModule<{
        default: Pick<AuditLogController, 'record'>;
      }>(
        new URL(
          './../../server/controllers/admin.audit-log.server.controller.mts',
          import.meta.url,
        ),
        {
          '@trustroots/logger': (
            level: string,
            message: string,
            detail: unknown,
          ) => {
            logged.push({ level, message, detail });
          },
        },
      );
      const error = new Error('save failed');
      stubMethod(AuditLog.prototype, 'save').mockRejectedValue(error);

      await new Promise<void>(resolve => {
        controller.record(
          {
            body: {},
            params: {},
            query: {},
            route: { path: '/api/admin/users' },
            user: { _id: new mongoose.Types.ObjectId() },
            get: () => null,
            ip: '127.0.0.1',
          },
          {},
          () => resolve(),
        );
      });

      expect(logged).toEqual([
        {
          level: 'error',
          message: 'Failed storing audit log item to the DB. #fi2fb2',
          detail: { error },
        },
      ]);
    });

    it('rejects invalid filters with a message', async () => {
      for (const query of [{ team: null }, { team: 'unknown' }]) {
        const res = mockResponse();
        await adminAuditLog.list({ query: query as { team?: unknown } }, res);
        expect(res.statusCode).toBe(400);
        expect(res.body).toEqual({ message: 'Invalid audit log filters.' });
      }
    });

    it('filters by the support team', async () => {
      const members = utils.generateUsersWithSharedPassword(2);
      members[0].roles = ['user', 'support-team'];
      const [supporter, other] =
        await utils.saveUsersWithCachedPasswords(members);
      await AuditLog.create([
        { user: supporter._id, route: '/a' },
        { user: other._id, route: '/b' },
      ]);

      const res = mockResponse();
      await adminAuditLog.list({ query: { team: 'support-team' } }, res);

      expect(res.statusCode).toBe(200);
      expect(
        (res.body as Array<{ route: string }>).map(item => item.route),
      ).toEqual(['/a']);
    });

    it('lists entries of deleted actors without filters, newest id first on equal dates', async () => {
      const [user] = await utils.saveUsersWithCachedPasswords(
        utils.generateUsersWithSharedPassword(1),
      );
      const date = new Date('2026-10-01T00:00:00Z');
      const deletedActor = new mongoose.Types.ObjectId();
      await AuditLog.collection.insertMany([
        { user: user._id, route: '/first', date },
        { user: deletedActor, route: '/second', date },
        { user: user._id, route: '/third', date },
      ]);

      const res = mockResponse();
      await adminAuditLog.list({ query: {} }, res);

      const items = JSON.parse(JSON.stringify(res.body)) as Array<{
        route: string;
        user: unknown;
      }>;
      expect(items.map(item => item.route)).toEqual([
        '/third',
        '/second',
        '/first',
      ]);
      expect(items[1].user).toBeNull();
      expect(items[0].user).toEqual({
        _id: user._id.toString(),
        displayName: user.displayName,
        roles: ['user'],
        username: user.username,
      });
    });

    it('reports failed lookups with the generic error message', async () => {
      stubFind(async () => {
        throw new Error('lookup failed');
      });
      const listRes = mockResponse();
      await adminAuditLog.list({}, listRes);
      expect(listRes.body).toEqual({
        message:
          'Snap! Something went wrong. If this keeps happening, please contact us.',
      });

      stubMethod(AuditLog, 'distinct').mockRejectedValue(
        new Error('distinct failed'),
      );
      const actorsRes = mockResponse();
      await adminAuditLog.actors({}, actorsRes);
      expect(actorsRes.statusCode).toBe(400);
      expect(actorsRes.body).toEqual({
        message:
          'Snap! Something went wrong. If this keeps happening, please contact us.',
      });
    });
  });
});
