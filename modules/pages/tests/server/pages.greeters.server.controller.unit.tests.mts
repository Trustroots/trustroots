import { expect, vi, type Mock } from 'vitest';
import {
  stubMethod,
  whenCalledWith,
} from '../../../../testutils/server/mocks.mts';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import '../../../users/server/models/user.server.model.mts';
import type { UserRecord } from '../../../../testutils/server/model-contracts.mts';

type Greeter = {
  _id: string;
  username: string;
  displayName: string;
  email: string;
};
type QueryCallback = (error: Error | null, users?: Greeter[]) => void;
type ExecHandler = (callback: QueryCallback) => void;
type FakeQuery = {
  select: Mock<(...args: [field: string]) => FakeQuery>;
  sort: Mock<(...args: [field: string]) => FakeQuery>;
  limit: Mock<(...args: [count: number]) => FakeQuery>;
  exec: Mock<(...args: [callback: QueryCallback]) => void>;
  then: Promise<Greeter[] | undefined>['then'];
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
  const response = new Promise<MockResponse>(resolve => {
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
    waitForResponse: () => response,
  };
  return res;
}

async function loadController(execHandler: ExecHandler) {
  const exec: FakeQuery['exec'] = vi
    .fn<(...args: [callback: QueryCallback]) => void>()
    .mockImplementation(execHandler);
  const User = mongoose.model<UserRecord>('User');
  const select = vi.fn<(...args: [field: string]) => FakeQuery>();
  const sort = vi.fn<(...args: [field: string]) => FakeQuery>();
  const limit = vi.fn<(...args: [count: number]) => FakeQuery>();
  const query: FakeQuery = {
    select,
    sort,
    limit,
    exec,
    then(onFulfilled, onRejected) {
      return new Promise<Greeter[] | undefined>((resolve, reject) => {
        execHandler((error, users) => (error ? reject(error) : resolve(users)));
      }).then(onFulfilled, onRejected);
    },
  };
  whenCalledWith(select, 'username displayName').mockReturnValue(query);
  whenCalledWith(sort, 'displayName username').mockReturnValue(query);
  whenCalledWith(limit, 500).mockReturnValue(query);
  const find = stubMethod(User, 'find') as unknown as Mock<
    (...args: [filter: Record<string, unknown>]) => FakeQuery
  >;
  find.mockReturnValue(query);
  const controller =
    await import('../../server/controllers/pages.greeters.server.controller.mts');
  return { controller, exec, find, limit, select, sort };
}

describe('Greeters controller unit tests', () => {
  afterEach(() => vi.restoreAllMocks());

  it('selects current public greeters and returns only roster fields', async () => {
    const users = [
      {
        _id: 'greeter-id',
        username: 'river',
        displayName: 'River Host',
        email: 'private@example.test',
      },
    ];
    const harness = await loadController(callback => callback(null, users));
    const res = mockResponse();

    harness.controller.list(
      {},
      res as unknown as Parameters<typeof harness.controller.list>[1],
    );
    const response = await res.waitForResponse();

    expect(harness.find).toHaveBeenCalledExactlyOnceWith({
      public: true,
      roles: { $all: ['welcome-team'], $nin: ['suspended', 'shadowban'] },
    });
    expect(harness.select).toHaveBeenCalledExactlyOnceWith(
      'username displayName',
    );
    expect(harness.sort).toHaveBeenCalledExactlyOnceWith(
      'displayName username',
    );
    expect(harness.limit).toHaveBeenCalledExactlyOnceWith(500);
    expect(response.body!).toEqual({
      greeters: [
        {
          _id: 'greeter-id',
          username: 'river',
          displayName: 'River Host',
        },
      ],
    });
  });

  it('returns a server error when the database lookup fails', async () => {
    const harness = await loadController(callback =>
      callback(new Error('lookup failed')),
    );
    const res = mockResponse();

    harness.controller.list(
      {},
      res as unknown as Parameters<typeof harness.controller.list>[1],
    );
    const response = await res.waitForResponse();

    expect(response.statusCode).toBe(500);
    assert.ok(response.body && typeof response.body.message === 'string');
    expect(response.body.message).toMatch(/^Snap! Something went wrong\./);
  });
});
