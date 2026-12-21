import { expect, vi } from 'vitest';
import { stubMethod } from '../../../../testutils/server/mocks.mts';
import mongoose from 'mongoose';
import assert from 'node:assert/strict';
import '../../../users/server/models/user.server.model.mts';
import '../../../core/server/models/audit-log.server.model.mts';
import networkConnections from '../../server/controllers/admin.network-connections.server.controller.mts';

const User = mongoose.model('User');
const AuditLog = mongoose.model('AuditLog');

type ControllerResponse = {
  statusCode: number;
  body: unknown;
  set(name: string, value: string): void;
  status(code: number): ControllerResponse;
  send(body: unknown): ControllerResponse;
  waitForResponse(): Promise<ControllerResponse>;
};

type ObjectId = import('mongoose').Types.ObjectId;

type StaffRequest = {
  query: { page?: unknown };
  body?: { page?: unknown; network?: unknown; identifier?: unknown };
  params: { memberId?: string };
  route: { path: string };
  user: { _id: ObjectId };
};

type Member = Record<string, unknown> & {
  _id: ObjectId;
  username: string;
  displayName: string;
};

function mockResponse(): ControllerResponse {
  let resolveResponse!: (response: ControllerResponse) => void;
  const promise = new Promise<ControllerResponse>(resolve => {
    resolveResponse = resolve;
  });
  const res: ControllerResponse = {
    statusCode: 200,
    set(name, value) {
      assert.equal(name, 'Cache-Control');
      assert.equal(value, 'private, no-store');
    },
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
    waitForResponse: () => promise,
  };
  return res;
}

function request(
  input: NonNullable<StaffRequest['body']> = {},
  memberId?: string,
): StaffRequest {
  return {
    query: memberId ? input : {},
    body: memberId ? undefined : input,
    params: memberId ? { memberId } : {},
    route: { path: '/api/admin/network-connections' },
    user: { _id: new mongoose.Types.ObjectId() },
  };
}

function stubAggregate(result: unknown[], reject = false): void {
  const query = {
    exec: reject
      ? vi.fn().mockRejectedValue(new Error('aggregate failed'))
      : vi.fn().mockResolvedValue(result),
  };
  stubMethod(User, 'aggregate').mockReturnValue(
    query as unknown as ReturnType<typeof User.aggregate>,
  );
}

function stubFind(result: Member[], reject = false) {
  const query = {
    select: vi.fn(),
    sort: vi.fn(),
    skip: vi.fn(),
    limit: vi.fn(),
    lean: vi.fn(),
  };
  query.select.mockReturnValue(query);
  query.sort.mockReturnValue(query);
  query.skip.mockReturnValue(query);
  query.limit.mockReturnValue(query);
  query.lean.mockReturnValue(
    reject ? Promise.reject(new Error('find failed')) : Promise.resolve(result),
  );
  const find = stubMethod(User, 'find').mockReturnValue(
    query as unknown as ReturnType<typeof User.find>,
  );
  return { find, query };
}

function stubAuditSave(reject = false) {
  const save = stubMethod(AuditLog.prototype, 'save');
  if (reject) save.mockRejectedValue(new Error('audit failed'));
  else save.mockResolvedValue({} as never);
  return save;
}

async function callHistory(req: StaffRequest): Promise<ControllerResponse> {
  const res = mockResponse();
  await networkConnections.history(req, res);
  return res.waitForResponse();
}

async function callSearch(req: StaffRequest): Promise<ControllerResponse> {
  const res = mockResponse();
  await networkConnections.search(req, res);
  return res.waitForResponse();
}

describe('Admin network connections controller unit tests', () => {
  afterEach(() => vi.restoreAllMocks());

  describe('history', () => {
    it('rejects invalid page and member identifiers before querying', async () => {
      const memberId = new mongoose.Types.ObjectId().toString();
      for (const req of [
        request({ page: '0' }, memberId),
        request({ page: ['1'] }, memberId),
        request({ page: 'x1' }, memberId),
        request({ page: '1x' }, memberId),
        request({}, `x${memberId}`),
        request({}, `${memberId}x`),
        request({}, 'not-an-id'),
        request({}, undefined),
      ]) {
        const response = await callHistory(req);
        expect(response.statusCode).toBe(400);
        assert.deepEqual(response.body, {
          message: 'Invalid connection history request.',
        });
      }
    });

    it('returns current connections and a 50-entry page with a next page', async () => {
      const memberId = new mongoose.Types.ObjectId();
      const history = Array.from({ length: 51 }, (_, index) => ({
        network: 'github',
        oldIdentifier: `old-${index}`,
        newIdentifier: `new-${index}`,
        changedAt: new Date(index),
        initial: false,
      }));
      const member = {
        _id: memberId,
        extSitesCouchers: 'couchers-id',
        additionalProvidersData: { github: { login: 'current-name' } },
        history,
      };
      const aggregate = stubMethod(User, 'aggregate').mockReturnValue({
        exec: vi.fn().mockResolvedValue([member]),
      } as unknown as ReturnType<typeof User.aggregate>);
      const save = stubAuditSave();

      const response = await callHistory(
        request({ page: 1 }, memberId.toString()),
      );
      expect(response.statusCode).toBe(200);
      const body = response.body as {
        current: Array<{ network: string; identifier: string }>;
        history: unknown[];
        page: number;
        hasNextPage: boolean;
      };
      expect(body.page).toBe(1);
      expect(body.history.length).toBe(50);
      expect(body.hasNextPage).toBe(true);
      expect(body.current).toContainEqual({
        network: 'couchers',
        identifier: 'couchers-id',
      });
      expect(body.current).toContainEqual({
        network: 'github',
        identifier: 'current-name',
      });
      expect(aggregate).toHaveBeenCalledTimes(1);
      expect(save).toHaveBeenCalledTimes(1);
    });

    it('returns 404 when the member does not exist', async () => {
      stubAggregate([]);
      const save = stubAuditSave();
      const response = await callHistory(
        request({}, new mongoose.Types.ObjectId().toString()),
      );
      expect(response.statusCode).toBe(404);
      expect(save).not.toHaveBeenCalled();
    });

    it('returns an empty final page and reports aggregate failures', async () => {
      const id = new mongoose.Types.ObjectId();
      stubAggregate([{ history: [] }]);
      stubAuditSave();
      const response = await callHistory(
        request({ page: '12' }, id.toString()),
      );
      expect(response.statusCode).toBe(200);
      expect((response.body as { page: number }).page).toBe(12);
      expect((response.body as { history: unknown[] }).history.length).toBe(0);
      expect((response.body as { hasNextPage: boolean }).hasNextPage).toBe(
        false,
      );

      vi.restoreAllMocks();
      stubAggregate([], true);
      const failed = await callHistory(request({}, id.toString()));
      expect(failed.statusCode).toBe(500);
      assert.deepEqual(failed.body, {
        message: 'Could not load connection history.',
      });
    });

    it('fails closed when audit persistence fails', async () => {
      const id = new mongoose.Types.ObjectId();
      stubAggregate([{ history: [] }]);
      stubAuditSave(true);
      const response = await callHistory(request({}, id.toString()));
      expect(response.statusCode).toBe(500);
    });
  });

  describe('search', () => {
    it('rejects a request without a body', async () => {
      const response = await callSearch({ ...request(), body: undefined });
      assert.equal(response.statusCode, 400);
      assert.deepEqual(response.body, {
        message: 'Invalid connection search.',
      });
    });

    it('rejects invalid pages, networks, and identifiers', async () => {
      for (const query of [
        {},
        { page: '0', network: 'github', identifier: 'someone' },
        { network: 'unknown', identifier: 'someone' },
        { network: 'github', identifier: 123 },
        { network: 'github', identifier: 'x'.repeat(2049) },
      ]) {
        const response = await callSearch(request(query));
        expect(response.statusCode).toBe(400);
      }
    });

    it('returns a validation message for an invalid profile identifier', async () => {
      const response = await callSearch(
        request({ network: 'github', identifier: '' }),
      );
      expect(response.statusCode).toBe(400);
      assert.deepEqual(response.body, {
        message: 'Enter a valid identifier or profile URL for this network.',
      });
    });

    it('accepts a trimmed identifier at the request size limit', async () => {
      const { find } = stubFind([]);
      stubAuditSave();
      const response = await callSearch(
        request({ network: 'github', identifier: 'example'.padEnd(2048) }),
      );
      expect(response.statusCode).toBe(200);
      assert.deepEqual(find.mock.calls[0][0], {
        connectionSearchKeys: 'github:example',
      });
    });

    it('parses a valid profile URL, keeps duplicate members, and marks historical matches', async () => {
      const members: Member[] = [
        {
          _id: new mongoose.Types.ObjectId(),
          username: 'member-one',
          displayName: 'Member One',
          additionalProvidersData: { github: { login: 'Example' } },
        },
        {
          _id: new mongoose.Types.ObjectId(),
          username: 'member-two',
          displayName: 'Member Two',
          additionalProvidersData: {
            github: { login: 'Different' },
            twitter: { screen_name: 'Example' },
          },
        },
      ];
      const { find, query } = stubFind(members);
      const save = stubAuditSave();

      const response = await callSearch(
        request({
          network: 'github',
          identifier: 'https://github.com/Example?tab=repositories',
        }),
      );
      expect(response.statusCode).toBe(200);
      const body = response.body as {
        members: Array<{
          username: string;
          identifier: string;
          current: boolean;
        }>;
        hasNextPage: boolean;
      };
      expect(body.members.length).toBe(2);
      expect(body.members[0]!.identifier).toBe('example');
      expect(body.members[0]!.current).toBe(true);
      expect(body.members[1]!.current).toBe(false);
      expect(body.hasNextPage).toBe(false);
      expect(find).toHaveBeenCalledTimes(1);
      assert.deepStrictEqual((find.mock.calls[0] as unknown[])[0], {
        connectionSearchKeys: 'github:example',
      });
      assert.match(query.select.mock.calls[0][0], /^username displayName /);
      expect(query.sort).toHaveBeenCalledExactlyOnceWith({ _id: 1 });
      expect(query.skip).toHaveBeenCalledExactlyOnceWith(0);
      expect(query.limit).toHaveBeenCalledExactlyOnceWith(51);
      expect(save).toHaveBeenCalledTimes(1);
      const auditDocument = (save.mock.contexts as unknown[])[0] as {
        query: Record<string, unknown>;
        params: Record<string, unknown>;
        body: Record<string, unknown>;
      };
      expect(auditDocument.query).toHaveProperty('network', 'github');
      expect(auditDocument.query).not.toHaveProperty('identifier');
      expect(auditDocument.body).to.be.empty;
    });

    it('returns 51-result pagination and reports search failures', async () => {
      const members: Member[] = Array.from({ length: 51 }, (_, index) => ({
        _id: new mongoose.Types.ObjectId(),
        username: `member-${index}`,
        displayName: `Member ${index}`,
      }));
      stubFind(members);
      stubAuditSave();
      const response = await callSearch(
        request({ network: 'github', identifier: 'member', page: 2 }),
      );
      expect(response.statusCode).toBe(200);
      const body = response.body as {
        members: unknown[];
        page: number;
        hasNextPage: boolean;
      };
      expect(body.members.length).toBe(50);
      expect(body.page).toBe(2);
      expect(body.hasNextPage).toBe(true);

      vi.restoreAllMocks();
      stubFind([], true);
      const failed = await callSearch(
        request({ network: 'github', identifier: 'member' }),
      );
      expect(failed.statusCode).toBe(500);
      assert.deepEqual(failed.body, {
        message: 'Could not search connections.',
      });
    });

    it('fails closed when search audit persistence fails', async () => {
      stubFind([]);
      stubAuditSave(true);
      const response = await callSearch(
        request({ network: 'github', identifier: 'member' }),
      );
      expect(response.statusCode).toBe(500);
    });
  });
});
