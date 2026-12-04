import { hashIpAddress } from '../../../core/server/services/ip-hash.server.service.mts';
import mongoose from 'mongoose';
import sinon from 'sinon';
import adminAuditLog from './../../server/controllers/admin.audit-log.server.controller.mts';
import * as utils from '../../../../testutils/server/data.server.testutil.mts';
import should from 'should';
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
  sinon
    .stub(AuditLog, 'find')
    .returns(query as unknown as ReturnType<typeof AuditLog.find>);
}

describe('Admin audit log controller unit tests', () => {
  afterEach(() => {
    sinon.restore();
    return utils.clearDatabase();
  });

  it('blocks Support thread reads when the audit write fails', async () => {
    sinon.stub(AuditLog.prototype, 'save').rejects(new Error('save failed'));
    const res = mockResponse();
    const next = sinon.spy();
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
    (await res.waitForResponse()).statusCode.should.equal(500);
    next.called.should.be.false();
  });

  describe('recordThreadInspection', () => {
    const id = () => new mongoose.Types.ObjectId().toString();

    async function inspect(
      request: {
        path: string;
        body?: Record<string, unknown>;
        roles?: string[];
        userIdFromUsername?: mongoose.Types.ObjectId;
      },
      res: unknown = {},
    ) {
      const userId = new mongoose.Types.ObjectId();
      await new Promise<void>((resolve, reject) => {
        adminAuditLog.recordThreadInspection(
          {
            body: request.body,
            params: {},
            query: {},
            route: { path: request.path },
            user: {
              _id: userId,
              ...(request.roles && { roles: request.roles }),
            },
            ...(request.userIdFromUsername && {
              userIdFromUsername: request.userIdFromUsername,
            }),
            get: () => null,
            ip: '127.0.0.1',
          } as never,
          res as never,
          (error?: Error | null) => (error ? reject(error) : resolve()),
        );
      });
      return AuditLog.find({ user: userId }).lean().exec();
    }

    it('keeps only well-formed user ids from the fields of each route', async () => {
      const [userId, user1, user2] = [id(), id(), id()];
      const [threads] = await inspect({
        path: '/api/admin/threads',
        roles: ['support-team'],
        body: { userId, user1, note: 'dropped' },
      });
      should(threads!.body).deepEqual({ userId });
      threads!.route.should.equal('/api/admin/threads');

      const [messages] = await inspect({
        path: '/api/admin/messages',
        roles: ['support-team'],
        body: { userId, user1, user2 },
      });
      should(messages!.body).deepEqual({ user1, user2 });

      const [invalid] = await inspect({
        path: '/api/admin/messages',
        roles: ['support-team'],
        body: { user1: `x${user1}`, user2: `${user2}x` },
      });
      // Mongoose does not store an empty body.
      should.not.exist(invalid!.body);

      const [notString] = await inspect({
        path: '/api/admin/threads',
        roles: ['support-team'],
        // Stringifies to a well-formed id, but is not a string.
        body: { userId: [userId] },
      });
      // Mongoose does not store an empty body.
      should.not.exist(notString!.body);
    });

    it('records members without roles and the id resolved from a username', async () => {
      const resolved = new mongoose.Types.ObjectId();
      const [item] = await inspect({
        path: '/api/admin/threads',
        userIdFromUsername: resolved,
      });
      should(item!.body).deepEqual({ userId: resolved.toString() });
    });

    it('records the full request for admins', async () => {
      const [item] = await inspect({
        path: '/api/admin/threads',
        roles: ['admin'],
        body: { userId: 'not-an-id', note: 'kept' },
      });
      should(item!.body).deepEqual({ userId: 'not-an-id', note: 'kept' });
      item!.ipHash.should.equal(hashIpAddress('127.0.0.1'));
    });

    it('logs a failed save and answers with a message', async () => {
      const logged: unknown[][] = [];
      const { default: controller } = await mockModule<{
        default: Pick<AuditLogController, 'recordThreadInspection'>;
      }>(
        new URL(
          './../../server/controllers/admin.audit-log.server.controller.mts',
          import.meta.url,
        ),
        { '@trustroots/logger': (...args: unknown[]) => logged.push(args) },
      );
      const error = new Error('save failed');
      sinon.stub(AuditLog.prototype, 'save').rejects(error);
      const res = mockResponse();
      controller.recordThreadInspection(
        {
          body: {},
          params: {},
          query: {},
          route: { path: '/api/admin/threads' },
          user: { _id: new mongoose.Types.ObjectId(), roles: ['support-team'] },
          get: () => null,
          ip: '127.0.0.1',
        },
        res,
        () => {},
      );
      should((await res.waitForResponse()).body).deepEqual({
        message: 'Unable to record thread access.',
      });
      should(logged).deepEqual([
        ['error', 'Failed storing thread inspection audit entry.', { error }],
      ]);
    });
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

      nextCalled.should.equal(true);

      const items = await AuditLog.find({ user: user._id }).exec();
      items.length.should.equal(1);
      should(items[0].body).deepEqual({ action: 'search' });
      should(items[0].query).deepEqual({ q: 'foo' });
      should(items[0].toObject()).not.have.property('ip');
      items[0].ipHash.should.equal(hashIpAddress('127.0.0.1'));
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

      nextCalled.should.equal(true);
      const items = await AuditLog.find({ user: user._id }).exec();
      items[0].ipHash.should.equal(hashIpAddress('10.0.0.1'));
    });

    it('still calls next when saving the audit log fails', async () => {
      const [user] = await utils.saveUsers(utils.generateUsers(1));
      sinon.stub(AuditLog.prototype, 'save').rejects(new Error('save failed'));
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

      nextCalled.should.be.true();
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
      result.should.containEql('search');
      result.should.not.containEql('203.0.113.');
      result.should.not.containEql('ipAddress');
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
      entries.length.should.equal(1);
      entries[0].user.username.should.equal(user.username);
    });

    it('returns an empty array when audit log lookup returns null', async () => {
      stubFind(async () => null);

      const res = mockResponse();
      adminAuditLog.list({}, res);
      await res.waitForResponse();

      should(res.body).eql([]);
    });

    it('returns 400 when audit log lookup fails', async () => {
      stubFind(async () => {
        throw new Error('lookup failed');
      });

      const res = mockResponse();
      adminAuditLog.list({}, res);
      await res.waitForResponse();
      res.statusCode.should.equal(400);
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
      sinon.stub(AuditLog.prototype, 'save').rejects(error);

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

      should(logged).deepEqual([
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
        res.statusCode.should.equal(400);
        should(res.body).deepEqual({ message: 'Invalid audit log filters.' });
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

      res.statusCode.should.equal(200);
      (res.body as Array<{ route: string }>)
        .map(item => item.route)
        .should.deepEqual(['/a']);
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
      items
        .map(item => item.route)
        .should.deepEqual(['/third', '/second', '/first']);
      should(items[1].user).be.null();
      should(items[0].user).deepEqual({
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
      should(listRes.body).deepEqual({
        message:
          'Snap! Something went wrong. If this keeps happening, please contact us.',
      });

      sinon.stub(AuditLog, 'distinct').rejects(new Error('distinct failed'));
      const actorsRes = mockResponse();
      await adminAuditLog.actors({}, actorsRes);
      actorsRes.statusCode.should.equal(400);
      should(actorsRes.body).deepEqual({
        message:
          'Snap! Something went wrong. If this keeps happening, please contact us.',
      });
    });
  });
});
