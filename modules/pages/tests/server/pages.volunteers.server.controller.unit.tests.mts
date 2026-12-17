import { expect, vi, type Mock } from 'vitest';
import {
  stubMethod,
  whenCalledWith,
} from '../../../../testutils/server/mocks.mts';
/**
 * Unit tests for the volunteers controller.
 */
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import '../../../users/server/models/user.server.model.mts';
import type { UserRecord } from '../../../../testutils/server/model-contracts.mts';

type Volunteer = Pick<UserRecord, 'firstName' | 'username' | 'roles'> & {
  _id: string;
  lastName?: string;
  email?: string;
};
type QueryCallback = (error: Error | null, users?: Volunteer[]) => void;
type ExecHandler = (callback: QueryCallback) => void;
type FakeQuery = {
  select: Mock<(...args: [field: string]) => FakeQuery>;
  sort: Mock<(...args: [field: string]) => FakeQuery>;
  limit: Mock<(...args: [count: number]) => FakeQuery>;
  exec: Mock<(...args: [callback: QueryCallback]) => void>;
  then: Promise<Volunteer[] | undefined>['then'];
};
type MockResponse = {
  statusCode: number;
  body: Record<string, unknown> | null;
  status(code: number): MockResponse;
  send(body: Record<string, unknown>): MockResponse;
  waitForResponse(): Promise<MockResponse>;
};

function mockResponse(): MockResponse {
  let resolveResponse!: (response: MockResponse) => void;
  const promise = new Promise<MockResponse>(resolve => {
    resolveResponse = resolve;
  });
  const res: MockResponse = {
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
    waitForResponse: () => promise,
  };
  return res;
}

async function loadController(execHandler: ExecHandler) {
  const exec: FakeQuery['exec'] = vi
    .fn<(...args: [callback: QueryCallback]) => void>()
    .mockImplementation(execHandler);
  const User = mongoose.model<
    Pick<UserRecord, 'firstName' | 'username' | 'roles'> & { _id: string }
  >('User');
  const select = vi.fn<(...args: [field: string]) => FakeQuery>();
  const sort = vi.fn<(...args: [field: string]) => FakeQuery>();
  const limit = vi.fn<(...args: [count: number]) => FakeQuery>();
  const query: FakeQuery = {
    select,
    sort,
    limit,
    exec,
    then(onFulfilled, onRejected) {
      return new Promise<Volunteer[] | undefined>((resolve, reject) => {
        execHandler((error, users) => (error ? reject(error) : resolve(users)));
      }).then(onFulfilled, onRejected);
    },
  };
  whenCalledWith(select, 'username firstName roles').mockReturnValue(query);
  whenCalledWith(sort, 'firstName username').mockReturnValue(query);
  whenCalledWith(limit, 500).mockReturnValue(query);
  const find = stubMethod(User, 'find') as unknown as Mock<
    (...args: [filter: Record<string, unknown>]) => FakeQuery
  >;
  find.mockReturnValue(query);
  // Every shuffle comparison is negative, which reverses a two-member list
  stubMethod(Math, 'random').mockReturnValue(0);
  const controller =
    await import('../../server/controllers/pages.volunteers.server.controller.mts');

  return { controller, exec, find, limit, select, sort };
}

describe('Volunteers controller unit tests', () => {
  afterEach(() => vi.restoreAllMocks());
  it('queries volunteer and alumni roles with bounded selected results', async () => {
    const harness = await loadController(callback => callback(null, []));
    const res = mockResponse();

    harness.controller.list(
      {},
      res as unknown as Parameters<typeof harness.controller.list>[1],
    );
    await res.waitForResponse();

    expect(harness.find).toHaveBeenCalledExactlyOnceWith({
      roles: { $in: ['volunteer', 'volunteer-alumni'] },
    });
    expect(harness.select).toHaveBeenCalledExactlyOnceWith(
      'username firstName roles',
    );
    expect(harness.sort).toHaveBeenCalledExactlyOnceWith('firstName username');
    expect(harness.limit).toHaveBeenCalledExactlyOnceWith(500);
  });

  it('returns 400 when the database lookup fails', async () => {
    const harness = await loadController(callback =>
      callback(new Error('lookup failed')),
    );
    const res = mockResponse();

    harness.controller.list(
      {},
      res as unknown as Parameters<typeof harness.controller.list>[1],
    );
    const response = await res.waitForResponse();

    expect(response.statusCode).toBe(400);
    assert.ok(response.body && typeof response.body.message === 'string');
    expect(
      (response.body!.message as string).startsWith(
        'Snap! Something went wrong.',
      ),
    ).toBe(true);
  });

  it('returns volunteers and alumni grouped by role with only public fields', async () => {
    const users: Volunteer[] = [
      {
        _id: 'volunteer-id',
        firstName: 'Active',
        lastName: 'Hidden',
        roles: ['user', 'volunteer'],
        username: 'activevol',
      },
      {
        _id: 'alumni-id',
        firstName: 'Former',
        email: 'hidden@example.com',
        roles: ['user', 'volunteer-alumni'],
        username: 'formervol',
      },
      {
        _id: 'both-id',
        firstName: 'Both',
        roles: ['volunteer', 'volunteer-alumni'],
        username: 'bothvol',
      },
    ];
    const harness = await loadController(callback => callback(null, users));
    const res = mockResponse();

    harness.controller.list(
      {},
      res as unknown as Parameters<typeof harness.controller.list>[1],
    );
    const response = await res.waitForResponse();

    expect(response.statusCode).toBe(200);
    const body = response.body as unknown as {
      volunteers: Array<{ _id: string; firstName: string; username: string }>;
      alumni: Array<{ _id: string; firstName: string; username: string }>;
    };
    expect(body.volunteers).toEqual([
      { _id: 'both-id', firstName: 'Both', username: 'bothvol' },
      { _id: 'volunteer-id', firstName: 'Active', username: 'activevol' },
    ]);
    expect(body.alumni).toEqual([
      { _id: 'both-id', firstName: 'Both', username: 'bothvol' },
      { _id: 'alumni-id', firstName: 'Former', username: 'formervol' },
    ]);
  });
});
