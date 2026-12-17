import { expect, vi } from 'vitest';
import { stubMethod } from '../../../../testutils/server/mocks.mts';
import { createRequire } from 'node:module';
import EventEmitter from 'events';
import mongoose from 'mongoose';

const require = createRequire(import.meta.url);
const mobileAuthenticationThrottle = require('../../server/middleware/mobile-authentication-throttle.server.middleware.cts');

const MobileAuthenticationAttempt = mongoose.model(
  'MobileAuthenticationAttempt',
);

function response() {
  const res = Object.assign(new EventEmitter(), {
    headers: {} as Record<string, string>,
    statusCode: 200,
    body: {} as { code?: string },
    set: vi.fn(),
    status: vi.fn(),
    send: vi.fn(),
  });
  res.set = vi.fn().mockImplementation(function (name: string, value: string) {
    res.headers[name] = value;
    return res;
  });
  res.status = vi.fn().mockImplementation(function (statusCode: number) {
    res.statusCode = statusCode;
    return res;
  });
  res.send = vi.fn().mockImplementation(function (body: { code?: string }) {
    res.body = body;
    return res;
  });
  return res;
}

function queryResult(err: Error | null, value?: object | null) {
  const pending = err ? Promise.reject(err) : Promise.resolve(value);
  return Object.assign(pending, {
    exec: vi.fn().mockReturnValue(pending),
  }) as never;
}

function request(
  username: string | null = 'example_member',
  passengerAddress?: string,
  directAddress = '203.0.113.9',
) {
  return {
    body: { username, refreshToken: undefined as string | undefined },
    connection: { remoteAddress: directAddress },
    get: vi.fn().mockReturnValue(passengerAddress),
    ip: directAddress,
    socket: { remoteAddress: directAddress },
  };
}

function allowExpiredDeletion() {
  return stubMethod(MobileAuthenticationAttempt, 'deleteOne').mockReturnValue(
    queryResult(null),
  );
}

describe('Mobile authentication throttle', function () {
  afterEach(function () {
    vi.restoreAllMocks();
  });

  it('passes expired-attempt deletion errors to the error handler', async function () {
    const error = new Error('Attempt deletion failed');
    const next = vi.fn();
    stubMethod(MobileAuthenticationAttempt, 'deleteOne').mockReturnValue(
      queryResult(error),
    );

    mobileAuthenticationThrottle.signin(request(), response(), next);
    await new Promise(resolve => setImmediate(resolve));

    expect(next).toHaveBeenCalledExactlyOnceWith(error);
  });

  it('uses an empty identifier when a sign-in attempt has no username', async function () {
    const next = vi.fn();
    allowExpiredDeletion();
    stubMethod(MobileAuthenticationAttempt, 'findOneAndUpdate')
      .mockReturnValueOnce(queryResult(null, { count: 1 }))
      .mockReturnValueOnce(queryResult(null, { count: 1 }));

    mobileAuthenticationThrottle.signin(request(null), response(), next);
    await new Promise(resolve => setImmediate(resolve));

    expect(next).toHaveBeenCalledExactlyOnceWith();
  });

  it('passes atomic increment errors to the error handler', async function () {
    const error = new Error('Attempt increment failed');
    const next = vi.fn();
    allowExpiredDeletion();
    stubMethod(MobileAuthenticationAttempt, 'findOneAndUpdate').mockReturnValue(
      queryResult(error),
    );

    mobileAuthenticationThrottle.signin(request(), response(), next);
    await new Promise(resolve => setImmediate(resolve));

    expect(next).toHaveBeenCalledExactlyOnceWith(error);
  });

  it('retries an upsert race without allowing an attempt through twice', async function () {
    const duplicate = Object.assign(new Error('Duplicate key'), {
      code: 11000,
    });
    const next = vi.fn();
    allowExpiredDeletion();
    const increment = stubMethod(
      MobileAuthenticationAttempt,
      'findOneAndUpdate',
    );
    increment.mockReturnValueOnce(queryResult(duplicate));
    increment.mockReturnValueOnce(queryResult(null, { count: 1 }));
    increment.mockReturnValueOnce(queryResult(null, { count: 1 }));

    mobileAuthenticationThrottle.signin(request(), response(), next);
    await new Promise(resolve => setImmediate(resolve));

    expect(increment).toHaveBeenCalledTimes(3);
    expect(increment.mock.calls[1][2]?.upsert).toBe(false);
    expect(next).toHaveBeenCalledExactlyOnceWith();
  });

  it('rejects a missing atomic counter result', async function () {
    const next = vi.fn();
    allowExpiredDeletion();
    stubMethod(MobileAuthenticationAttempt, 'findOneAndUpdate').mockReturnValue(
      queryResult(null, null),
    );

    mobileAuthenticationThrottle.signin(request(), response(), next);
    await new Promise(resolve => setImmediate(resolve));

    expect(next).toHaveBeenCalledTimes(1);
    expect(next.mock.calls[0][0].message).toBe(
      'Authentication attempt was not recorded.',
    );
  });

  it('returns a stable rate-limit response', async function () {
    const res = response();
    const next = vi.fn();
    allowExpiredDeletion();
    stubMethod(MobileAuthenticationAttempt, 'findOneAndUpdate').mockReturnValue(
      queryResult(null, {
        count: mobileAuthenticationThrottle.attemptLimit + 1,
      }),
    );

    mobileAuthenticationThrottle.signin(request(), res, next);
    await new Promise(resolve => setImmediate(resolve));

    expect(res.statusCode).toBe(429);
    expect(res.body.code).toBe('rate_limited');
    expect(res.headers['Retry-After']).toBe(
      String(mobileAuthenticationThrottle.attemptWindowMs / 1000),
    );
    expect(next).not.toHaveBeenCalled();
  });

  it('clears the atomic failure budget after a successful response', async function () {
    const res = response();
    const next = vi.fn();
    const deletion = allowExpiredDeletion();
    stubMethod(MobileAuthenticationAttempt, 'findOneAndUpdate').mockReturnValue(
      queryResult(null, { count: 1 }),
    );

    mobileAuthenticationThrottle.signin(request(), res, next);
    await new Promise(resolve => setImmediate(resolve));
    res.statusCode = 200;
    res.emit('finish');

    expect(next).toHaveBeenCalledExactlyOnceWith();
    expect(deletion).toHaveBeenCalledTimes(4);
  });

  it('retains the atomic failure budget after a rejected response', async function () {
    const res = response();
    const next = vi.fn();
    const deletion = allowExpiredDeletion();
    stubMethod(MobileAuthenticationAttempt, 'findOneAndUpdate').mockReturnValue(
      queryResult(null, { count: 1 }),
    );

    mobileAuthenticationThrottle.signin(request(), res, next);
    await new Promise(resolve => setImmediate(resolve));
    res.statusCode = 401;
    res.emit('finish');

    expect(deletion).toHaveBeenCalledTimes(2);
  });

  it('applies both the IP and token budgets to refresh attempts', async function () {
    const next = vi.fn();
    allowExpiredDeletion();
    const increment = stubMethod(
      MobileAuthenticationAttempt,
      'findOneAndUpdate',
    )
      .mockReturnValueOnce(queryResult(null, { count: 1 }))
      .mockReturnValueOnce(queryResult(null, { count: 1 }));
    const req = request();
    req.body.refreshToken = 'a'.repeat(64);

    mobileAuthenticationThrottle.refresh(req, response(), next);
    await new Promise(resolve => setImmediate(resolve));

    expect(increment).toHaveBeenCalledTimes(2);
    expect(next).toHaveBeenCalledExactlyOnceWith();
  });

  it('passes refresh IP-budget errors to the error handler', async function () {
    const error = new Error('Refresh attempt deletion failed');
    const next = vi.fn();
    stubMethod(MobileAuthenticationAttempt, 'deleteOne').mockReturnValue(
      queryResult(error),
    );

    mobileAuthenticationThrottle.refresh(request(), response(), next);
    await new Promise(resolve => setImmediate(resolve));

    expect(next).toHaveBeenCalledExactlyOnceWith(error);
  });

  it('uses an empty token identity when a refresh token is missing', async function () {
    const next = vi.fn();
    allowExpiredDeletion();
    stubMethod(MobileAuthenticationAttempt, 'findOneAndUpdate').mockReturnValue(
      queryResult(null, { count: 1 }),
    );

    mobileAuthenticationThrottle.refresh(request(), response(), next);
    await new Promise(resolve => setImmediate(resolve));

    expect(next).toHaveBeenCalledExactlyOnceWith();
  });

  it('trusts the Passenger address only over a loopback app connection', async function () {
    expect(
      mobileAuthenticationThrottle.sourceAddress(
        request('member', '198.51.100.7', '127.0.0.1'),
      ),
    ).toBe('198.51.100.7');
    expect(
      mobileAuthenticationThrottle.sourceAddress(
        request('member', '198.51.100.7', '203.0.113.9'),
      ),
    ).toBe('203.0.113.9');
  });

  it('falls back safely when request address helpers are absent', async function () {
    expect(
      mobileAuthenticationThrottle.sourceAddress({ body: {}, connection: {} }),
    ).toBe('unknown');
  });

  it('stores one unique counter that expires with the failure window', async function () {
    const indexes = MobileAuthenticationAttempt.schema.indexes();
    const keyIndex = indexes.find(function (index) {
      return index[0].key === 1;
    });
    const ttlIndex = indexes.find(function (index) {
      return index[0].expiresAt === 1;
    });

    expect(keyIndex).to.exist;
    expect(keyIndex?.[1].unique).toBe(true);
    expect(ttlIndex).to.exist;
    expect(ttlIndex?.[1].expireAfterSeconds).toBe(0);
  });
});
