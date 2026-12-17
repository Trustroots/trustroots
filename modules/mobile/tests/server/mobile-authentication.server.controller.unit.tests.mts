import { expect, vi } from 'vitest';
import { stubMethod } from '../../../../testutils/server/mocks.mts';
import mongoose from 'mongoose';

import type { MobileAuthenticationController } from '../../server/controllers/mobile-authentication.server.controller.cts';
import type { MobileSessionService } from '../../server/services/mobile-session.server.service.cts';
import passwordHashing from '../../../users/server/services/password-hashing.server.service.mts';

const mobileAuthentication = (
  await import('../../server/controllers/mobile-authentication.server.controller.cts')
).default as unknown as MobileAuthenticationController;
const mobileSession = (
  await import('../../server/services/mobile-session.server.service.cts')
).default as unknown as MobileSessionService;
const User = mongoose.model('User');
const MobileSession = mongoose.model('MobileSession');
const validToken = 'a'.repeat(64);

describe('Mobile credential versions and persistence failures', function () {
  afterEach(function () {
    vi.restoreAllMocks();
  });

  for (const [storedVersion, currentVersion] of [
    [1, 2],
    [undefined, 1],
    [1, undefined],
  ]) {
    for (const operation of ['authenticate', 'refresh'] as const) {
      it(`rejects ${operation} with credential versions ${storedVersion}/${currentVersion}`, function () {
        const session = {
          authVersion: storedVersion,
          user: { roles: ['user'], authVersion: currentVersion },
        };
        const method =
          operation === 'authenticate'
            ? 'findByAccessToken'
            : 'rotateRefreshToken';
        stubMethod(mobileSession, method).mockImplementation((...args) =>
          args[1](null, session),
        );
        const res = response();
        const next = vi.fn();

        mobileAuthentication[operation](
          {
            get: vi.fn().mockReturnValue(`Bearer ${validToken}`),
            body: { refreshToken: validToken },
          },
          res,
          next,
        );

        expect(res.statusCode).toBe(401);
        expect(next).not.toHaveBeenCalled();
      });
    }
  }

  it('passes failed invalid-credential verification to the error handler', async function () {
    const error = new Error('Password verification unavailable');
    const verify = stubMethod(
      passwordHashing,
      'verifyPassword',
    ).mockRejectedValue(error);
    const next = vi.fn();

    await mobileAuthentication.signin(
      { body: { username: 'examplemember', password: 'a'.repeat(1025) } },
      response(),
      next,
    );

    expect(verify).toHaveBeenCalledExactlyOnceWith('', null, null);
    expect(next).toHaveBeenCalledExactlyOnceWith(error);
  });

  it('returns access-token lookup failures through the service callback', async function () {
    const error = new Error('Session lookup unavailable');
    stubMethod(MobileSession, 'findOne').mockReturnValue(
      sessionLookupResult(error),
    );
    const [receivedError, session] = await serviceResult(callback =>
      mobileSession.findByAccessToken(validToken, callback),
    );

    expect(receivedError).toBe(error);
    expect(session).not.to.exist;
  });

  it('reports refresh reuse revocation failures', async function () {
    const error = new Error('Session update unavailable');
    stubMethod(MobileSession, 'findOneAndUpdate').mockRejectedValue(error);
    const [receivedError, session, tokens] = await serviceResult(callback =>
      mobileSession.revokeForRefreshTokenReuse('example-hash', callback),
    );

    expect(receivedError).toBe(error);
    expect(session).not.to.exist;
    expect(tokens).not.to.exist;
  });

  it('reports sign-out persistence failures', async function () {
    const error = new Error('Session persistence unavailable');
    const session = { save: vi.fn().mockRejectedValue(error) };
    const [receivedError] = await serviceResult(callback =>
      mobileSession.revoke(session, callback),
    );

    expect(receivedError).toBe(error);
  });
});

function response() {
  const res = {
    statusCode: 200,
    body: {} as Record<string, unknown>,
    set: vi.fn(),
    status: vi.fn(),
    send: vi.fn(),
    json: vi.fn(),
  };
  res.set = vi.fn().mockReturnValue(res);
  res.status = vi.fn().mockImplementation(function (statusCode: number) {
    res.statusCode = statusCode;
    return res;
  });
  res.send = vi.fn().mockImplementation(function (
    body: Record<string, unknown>,
  ) {
    res.body = body;
    return res;
  });
  res.json = vi.fn().mockImplementation(function (
    body: Record<string, unknown>,
  ) {
    res.body = body;
    return res;
  });
  return res;
}

function sessionLookupResult(err: Error | null, session?: object | null) {
  const promise = err ? Promise.reject(err) : Promise.resolve(session);
  return {
    populate() {
      return this;
    },
    then: promise.then.bind(promise),
  } as unknown as ReturnType<typeof MobileSession.findOne>;
}

function serviceResult(
  run: (callback: (...values: unknown[]) => void) => void,
) {
  return new Promise<unknown[]>(resolve => run((...values) => resolve(values)));
}

describe('Mobile authentication controller error branches', function () {
  afterEach(function () {
    vi.restoreAllMocks();
  });

  it('formats a pre-release API build identifier in UTC', function () {
    expect(mobileAuthentication.buildVersion('2026-07-16T12:34:56.000Z')).toBe(
      'v0.1-20260716-1234',
    );
  });

  it('does not disclose revision metadata', function () {
    const res = response();
    const req = {
      app: {
        locals: {
          appSettings: { time: '2026-07-16T12:34:56.000Z' },
        },
      },
    };

    mobileAuthentication.status(req, res);

    expect(res.body).toEqual({
      contractVersion: 'v0',
      buildVersion: 'v0.1-20260716-1234',
      startedAt: '2026-07-16T12:34:56.000Z',
    });
  });

  it('rejects a request without a bearer token', function () {
    const req = { get: vi.fn().mockReturnValue(undefined) };
    const res = response();
    const next = vi.fn();

    mobileAuthentication.authenticate(req, res, next);

    expect(res.statusCode).toBe(401);
    expect(res.body.code).toBe('authentication_required');
    expect(res.body.message).toBe('Mobile authentication is required.');
    expect(next).not.toHaveBeenCalled();
  });

  it('passes access-token lookup errors to the error handler', function () {
    const error = new Error('Access-token lookup failed');
    const req = { get: vi.fn().mockReturnValue(`Bearer ${validToken}`) };
    const res = response();
    const next = vi.fn();
    stubMethod(mobileSession, 'findByAccessToken').mockImplementation(
      (...args) => args[1](error),
    );

    mobileAuthentication.authenticate(req, res, next);

    expect(next).toHaveBeenCalledExactlyOnceWith(error);
  });

  it('rejects an access token belonging to a suspended member', function () {
    const req = { get: vi.fn().mockReturnValue(`Bearer ${validToken}`) };
    const res = response();
    const next = vi.fn();
    stubMethod(mobileSession, 'findByAccessToken').mockImplementation(
      (...args) => args[1](null, { user: { roles: ['suspended'] } }),
    );

    mobileAuthentication.authenticate(req, res, next);

    expect(res.statusCode).toBe(401);
    expect(next).not.toHaveBeenCalled();
  });

  it('rejects malformed bearer tokens before database lookup', function () {
    const req = { get: vi.fn().mockReturnValue('Bearer not-an-opaque-token') };
    const res = response();
    const next = vi.fn();
    const lookup = stubMethod(mobileSession, 'findByAccessToken');

    mobileAuthentication.authenticate(req, res, next);

    expect(res.statusCode).toBe(401);
    expect(lookup).not.toHaveBeenCalled();
    expect(next).not.toHaveBeenCalled();
  });

  it('rejects missing sign-in credentials', async function () {
    const res = response();

    await mobileAuthentication.signin({ body: {} }, res, vi.fn());

    expect(res.statusCode).toBe(401);
  });

  it('rejects a missing sign-in password', async function () {
    const res = response();

    await mobileAuthentication.signin(
      { body: { username: 'example_member' } },
      res,
      vi.fn(),
    );

    expect(res.statusCode).toBe(401);
  });

  it('rejects oversized credentials before member lookup', async function () {
    const res = response();
    const lookup = stubMethod(User, 'findOne');

    await mobileAuthentication.signin(
      { body: { username: 'a'.repeat(255), password: 'secret' } },
      res,
      vi.fn(),
    );

    expect(res.statusCode).toBe(401);
    expect(lookup).not.toHaveBeenCalled();
  });

  it('passes member lookup errors to the error handler', async function () {
    const error = new Error('Member lookup failed');
    const next = vi.fn();
    stubMethod(User, 'findOne').mockRejectedValue(error);

    await mobileAuthentication.signin(
      { body: { username: 'example_member', password: 'secret' } },
      response(),
      next,
    );

    expect(next).toHaveBeenCalledExactlyOnceWith(error);
  });

  it('rejects an unknown member', async function () {
    const res = response();
    stubMethod(User, 'findOne').mockResolvedValue(null);
    const verifyPassword = stubMethod(
      passwordHashing,
      'verifyPassword',
    ).mockResolvedValue(false as never);

    await mobileAuthentication.signin(
      { body: { username: 'unknown_member', password: 'secret' } },
      res,
      vi.fn(),
    );

    expect(res.statusCode).toBe(401);
    expect(verifyPassword).toHaveBeenCalledExactlyOnceWith(
      'secret',
      null,
      null,
    );
  });

  it('rejects a suspended member at sign-in', async function () {
    const res = response();
    const suspendedMember = {
      roles: ['suspended'],
      authenticate: vi.fn(),
    };
    stubMethod(User, 'findOne').mockResolvedValue(suspendedMember);
    const verifyPassword = stubMethod(
      passwordHashing,
      'verifyPassword',
    ).mockResolvedValue(false as never);

    await mobileAuthentication.signin(
      { body: { username: 'suspended_member', password: 'secret' } },
      res,
      vi.fn(),
    );

    expect(res.statusCode).toBe(401);
    expect(suspendedMember.authenticate).not.toHaveBeenCalled();
    expect(verifyPassword).toHaveBeenCalledExactlyOnceWith(
      'secret',
      null,
      null,
    );
  });

  it('passes session creation errors to the error handler', async function () {
    const error = new Error('Session creation failed');
    const next = vi.fn();
    const activeMember = {
      roles: ['user'],
      authenticate: vi.fn().mockResolvedValue(true),
    };
    stubMethod(User, 'findOne').mockResolvedValue(activeMember);
    stubMethod(mobileSession, 'create').mockImplementation((...args) =>
      args[1](error, null),
    );

    await mobileAuthentication.signin(
      { body: { username: 'example_member', password: 'secret' } },
      response(),
      next,
    );

    expect(next).toHaveBeenCalledExactlyOnceWith(error);
  });

  it('rejects a missing refresh token', function () {
    const res = response();

    mobileAuthentication.refresh({ body: {} }, res, vi.fn());

    expect(res.statusCode).toBe(401);
  });

  it('passes refresh-token errors to the error handler', function () {
    const error = new Error('Refresh failed');
    const next = vi.fn();
    stubMethod(mobileSession, 'rotateRefreshToken').mockImplementation(
      (...args) => args[1](error),
    );

    mobileAuthentication.refresh(
      { body: { refreshToken: validToken } },
      response(),
      next,
    );

    expect(next).toHaveBeenCalledExactlyOnceWith(error);
  });

  it('rejects a refresh token belonging to a suspended member', function () {
    const res = response();
    stubMethod(mobileSession, 'rotateRefreshToken').mockImplementation(
      (...args) => args[1](null, { user: { roles: ['suspended'] } }, null),
    );

    mobileAuthentication.refresh(
      { body: { refreshToken: validToken } },
      res,
      vi.fn(),
    );

    expect(res.statusCode).toBe(401);
  });

  it('passes sign-out errors to the error handler', function () {
    const error = new Error('Sign-out failed');
    const next = vi.fn();
    const req = { mobileSession: { save: vi.fn() } };
    stubMethod(mobileSession, 'revoke').mockImplementation((...args) =>
      args[1](error),
    );

    mobileAuthentication.signout(req, response(), next);

    expect(next).toHaveBeenCalledExactlyOnceWith(error);
  });
});

describe('Mobile session service error branches', function () {
  afterEach(function () {
    vi.restoreAllMocks();
  });

  it('does not return tokens when saving a session fails', async function () {
    const error = new Error('Session save failed');
    stubMethod(MobileSession.prototype, 'save').mockRejectedValue(error);
    const [sessionError, tokens] = await serviceResult(callback =>
      mobileSession.create({ _id: new mongoose.Types.ObjectId() }, callback),
    );
    expect(sessionError).toBe(error);
    expect(tokens).not.to.exist;
  });

  it('returns a refresh-token lookup error', async function () {
    const error = new Error('Refresh lookup failed');
    stubMethod(MobileSession, 'findOne').mockReturnValue(
      sessionLookupResult(error),
    );
    const [sessionError, session, tokens] = await serviceResult(callback =>
      mobileSession.rotateRefreshToken('opaque-refresh-token', callback),
    );
    expect(sessionError).toBe(error);
    expect(session).not.to.exist;
    expect(tokens).not.to.exist;
  });

  it('rejects an unrecognised refresh token without revoking a session', async function () {
    stubMethod(MobileSession, 'findOne').mockReturnValue(
      sessionLookupResult(null, null),
    );
    const revoke = stubMethod(
      MobileSession,
      'findOneAndUpdate',
    ).mockResolvedValue(null);
    const [sessionError, session, tokens] = await serviceResult(callback =>
      mobileSession.rotateRefreshToken('unknown-refresh-token', callback),
    );
    expect(sessionError).not.to.exist;
    expect(session).not.to.exist;
    expect(tokens).not.to.exist;
    expect(revoke).toHaveBeenCalledTimes(1);
  });

  it('does not mutate a suspended member session', async function () {
    stubMethod(MobileSession, 'findOne').mockReturnValue(
      sessionLookupResult(null, {
        _id: new mongoose.Types.ObjectId(),
        user: { roles: ['suspended'] },
      }),
    );
    const update = stubMethod(MobileSession, 'findOneAndUpdate');

    const [sessionError, session, tokens] = await serviceResult(callback =>
      mobileSession.rotateRefreshToken('suspended-refresh-token', callback),
    );
    expect(sessionError).not.to.exist;
    expect(session).not.to.exist;
    expect(tokens).not.to.exist;

    expect(update).not.toHaveBeenCalled();
  });

  it('returns a refresh-token update error', async function () {
    const error = new Error('Refresh update failed');
    stubMethod(MobileSession, 'findOne').mockReturnValue(
      sessionLookupResult(null, {
        _id: new mongoose.Types.ObjectId(),
        user: { roles: ['user'] },
      }),
    );
    stubMethod(MobileSession, 'findOneAndUpdate').mockRejectedValue(error);
    const [sessionError, session, tokens] = await serviceResult(callback =>
      mobileSession.rotateRefreshToken('opaque-refresh-token', callback),
    );
    expect(sessionError).toBe(error);
    expect(session).not.to.exist;
    expect(tokens).not.to.exist;
  });

  it('revokes the session when another request already rotated the token', async function () {
    stubMethod(MobileSession, 'findOne').mockReturnValue(
      sessionLookupResult(null, {
        _id: new mongoose.Types.ObjectId(),
        user: { roles: ['user'] },
      }),
    );
    const update = stubMethod(MobileSession, 'findOneAndUpdate');
    update.mockResolvedValueOnce(null);
    update.mockResolvedValueOnce({});
    const [sessionError, session, tokens] = await serviceResult(callback =>
      mobileSession.rotateRefreshToken('already-rotated-token', callback),
    );
    expect(sessionError).not.to.exist;
    expect(session).not.to.exist;
    expect(tokens).not.to.exist;
    expect(update).toHaveBeenCalledTimes(2);
  });

  it('expires stored sessions at refresh-token expiry', function () {
    const ttlIndex = MobileSession.schema.indexes().find(function (index) {
      return index[0].refreshExpiresAt === 1;
    });

    expect(ttlIndex?.[1].expireAfterSeconds).toBe(0);
  });
});
