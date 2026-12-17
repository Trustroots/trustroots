import { expect, vi } from 'vitest';
import {
  matchesCalls,
  stubMethod,
} from '../../../../testutils/server/mocks.mts';
import requireMfaForAccountAccess from '../../server/middleware/mfa-session.server.middleware.mts';
import mongoose from 'mongoose';
import passport from 'passport';
import config from '../../../../config/config.mts';
import usersSuspended from '../../server/controllers/users.suspended.server.controller.mts';
import '../../server/models/user.server.model.mts';
import { checkMemberSession } from '../../server/services/member-session.server.service.mts';

interface SessionUser {
  id: string;
  authVersion?: number;
  mfaEnabled?: boolean;
  $locals?: { mfaVerified?: boolean };
}
type SerializeHandler = (
  user: SessionUser,
  done: (error: Error | null, session: unknown) => void,
) => void;
type DeserializeHandler = (
  session: unknown,
  done: (error: Error | null, user: SessionUser | false | null) => void,
) => void;
type Middleware = (
  req: { path: string },
  res: unknown,
  next: () => void,
) => void;

const controllerPath = '../../server/config/users.config.server.mts';

const User = mongoose.model('User');

async function installSessionHandlers(loadStrategies = false) {
  let serialize: SerializeHandler | undefined;
  let deserialize: DeserializeHandler | undefined;
  stubMethod(passport, 'serializeUser').mockImplementation(
    handler => (serialize = handler),
  );
  stubMethod(passport, 'deserializeUser').mockImplementation(
    handler => (deserialize = handler as DeserializeHandler),
  );
  if (!loadStrategies)
    stubMethod(config.utils, 'getGlobbedPaths').mockReturnValue([]);
  const app = { use: vi.fn() };

  await (await import(controllerPath)).default(app);

  if (!serialize || !deserialize)
    throw new Error('Passport handlers were not installed');
  const restore = (session: unknown) =>
    new Promise<SessionUser | false | null>((resolve, reject) =>
      deserialize!(session, (error, user) =>
        error ? reject(error) : resolve(user),
      ),
    );
  return { serialize, deserialize, restore, app };
}

describe('Users Passport session configuration', () => {
  afterEach(() => vi.restoreAllMocks());

  it('serializes the authentication version and rejects malformed sessions', async () => {
    const findOne = vi.fn();
    stubMethod(User, 'findOne').mockImplementation(findOne);
    const { serialize, restore } = await installSessionHandlers();
    const authenticatedAt = 1_800_000_000_000;
    stubMethod(Date, 'now').mockReturnValue(authenticatedAt);

    serialize(
      {
        id: 'member-id',
        authVersion: 3,
        mfaEnabled: true,
        $locals: { mfaVerified: true },
      },
      (error, session) => {
        expect(error).not.to.exist;
        expect(session).toEqual({
          id: 'member-id',
          authVersion: 3,
          authenticatedAt,
          mfaVerified: true,
        });
      },
    );
    serialize({ id: 'member-id' }, (error, session) =>
      expect(session).toEqual({
        id: 'member-id',
        authVersion: 0,
        authenticatedAt,
        mfaVerified: false,
      }),
    );
    for (const [mfaEnabled, mfaVerified] of [
      [true, false],
      [false, true],
    ] as const) {
      serialize(
        { id: 'member-id', mfaEnabled, $locals: { mfaVerified } },
        (error, session) => {
          expect(error).not.to.exist;
          expect(session).toHaveProperty('mfaVerified', false);
        },
      );
    }
    for (const session of [
      null,
      undefined,
      'member-id',
      // Not an object, even though it carries both fields.
      Object.assign(() => {}, {
        id: 'member-id',
        authVersion: 0,
        mfaVerified: false,
      }),
      { id: 'member-id' },
      { authVersion: 0 },
      { id: 'member-id', authVersion: 1.5 },
    ]) {
      expect(await restore(session)).toBe(false);
    }
    expect(findOne).not.toHaveBeenCalled();
  });

  it('rejects stale versions and deleted accounts while accepting the current version', async () => {
    const currentUser = {
      id: 'member-id',
      authVersion: 4,
      mfaEnabled: true,
    };
    const findOne = vi
      .fn()
      .mockImplementation(async (query: { _id: string }) =>
        query._id === 'deleted-id' ? null : currentUser,
      );
    stubMethod(User, 'findOne').mockImplementation(findOne);
    const { restore } = await installSessionHandlers();

    expect(await restore({ id: 'member-id', authVersion: 3 })).toBe(false);
    const restored = await restore({
      id: 'member-id',
      authVersion: 4,
      mfaVerified: true,
    });
    expect(restored).toBe(currentUser);
    if (!restored) throw new Error('Expected the current session user');
    expect(restored.$locals?.mfaVerified).toBe(true);
    await restore({ id: 'member-id', authVersion: 4 });
    expect(restored.$locals?.mfaVerified).toBe(false);
    currentUser.mfaEnabled = false;
    await restore({ id: 'member-id', authVersion: 4, mfaVerified: true });
    expect(restored.$locals?.mfaVerified).toBe(false);
    expect(await restore({ id: 'deleted-id', authVersion: 0 })).toBe(null);
    expect(
      matchesCalls(findOne, 'alwaysCalledWithMatch', [
        expect.any(Object),
        '-salt -password',
      ]),
    ).toBe(true);
  });

  it('reports a failed session lookup without restoring a user', async () => {
    const failure = new Error('Session lookup failed');
    stubMethod(User, 'findOne').mockRejectedValue(failure);
    const { deserialize } = await installSessionHandlers();
    const result = await new Promise<{
      error: Error | null;
      user: SessionUser | false | null;
    }>(resolve =>
      deserialize({ id: 'member-id', authVersion: 1 }, (error, user) =>
        resolve({ error, user }),
      ),
    );

    expect(result.error).toBe(failure);
    expect(result.user).toBe(false);
  });

  it('installs the strategies and keeps browser sessions off the mobile API', async () => {
    const strategies = stubMethod(passport, 'use');
    stubMethod(passport, 'initialize').mockReturnValue('initialize' as never);
    const browserSession = vi.fn();
    stubMethod(passport, 'session').mockReturnValue(browserSession);
    const { app } = await installSessionHandlers(true);

    expect(
      strategies.mock.calls.map(
        ([strategy]) => (strategy as { name: string }).name,
      ),
    ).toEqual(['local']);
    expect(app.use.mock.calls).toHaveLength(5);
    expect(app.use.mock.calls[0]).toEqual(['initialize']);
    expect(app.use.mock.calls[2]).toEqual([
      usersSuspended.invalidateSuspendedSessions,
    ]);
    expect(app.use.mock.calls[3]).toEqual([checkMemberSession]);
    expect(app.use.mock.calls[4]).toEqual([requireMfaForAccountAccess]);
    const browserSessionOnly: Middleware = app.use.mock.calls[1][0];
    for (const [path, mobile] of [
      ['/api/mobile/v0', true],
      ['/api/mobile/v0/messages', true],
      ['/api/mobile/v01', false],
      ['/x/api/mobile/v0', false],
    ] as const) {
      browserSession.mockClear();
      const next = vi.fn();
      browserSessionOnly({ path }, {}, next);
      expect(next.mock.calls.length > 0).toBe(mobile);
      expect(browserSession.mock.calls.length > 0).toBe(!mobile);
    }
  });
});
