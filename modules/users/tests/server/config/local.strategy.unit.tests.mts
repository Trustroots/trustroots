import { expect, vi, type Mock } from 'vitest';
import mockModule from '../../../../../testutils/server/mock-module.mts';
/**
 * Unit tests for uncovered local passport strategy branches.
 */

describe('Local passport strategy unit tests', () => {
  interface AuthenticatedUser {
    authenticate(password: string): Promise<boolean>;
  }
  type VerifyCallback = (
    error: Error | null,
    user?: AuthenticatedUser | false | null,
    info?: { message: string },
  ) => void;
  type Verify = (
    username: unknown,
    password: unknown,
    callback: VerifyCallback,
  ) => void;
  type UserQuery = {
    $or: Array<{ username?: string; email?: string }>;
  };
  type UserDouble = {
    findOne: Mock<
      (...args: [query: UserQuery]) => Promise<AuthenticatedUser | null>
    >;
  };
  type PasswordHashingDouble = {
    verifyPassword: Mock<
      (
        ...args: [password: string, storedHash: null, legacySalt: null]
      ) => Promise<{ valid: boolean; needsRehash: boolean }>
    >;
  };
  let User: UserDouble;
  let verify: Verify;
  let strategyOptions: { usernameField: string; passwordField: string };
  let passwordHashing: PasswordHashingDouble;

  beforeEach(async () => {
    User = {
      findOne:
        vi.fn<(...args: [UserQuery]) => Promise<AuthenticatedUser | null>>(),
    };
    passwordHashing = {
      verifyPassword: vi
        .fn<
          (
            ...args: [password: string, storedHash: null, legacySalt: null]
          ) => Promise<{ valid: boolean; needsRehash: boolean }>
        >()
        .mockResolvedValue({
          valid: false,
          needsRehash: false,
        }),
    };

    function FakeLocalStrategy(
      options: { usernameField: string; passwordField: string },
      strategyVerify: Verify,
    ) {
      strategyOptions = options;
      verify = strategyVerify;
    }

    const passportUse = vi.fn();
    const configureStrategy = (
      await mockModule<{ default: () => void }>(
        new URL('../../../server/config/strategies/local.mts', import.meta.url),
        {
          mongoose: {
            model: (name: string) => (name === 'User' ? User : undefined),
          },
          passport: {
            use: passportUse,
          },
          'passport-local': {
            Strategy: FakeLocalStrategy,
          },
          '../../services/password-hashing.server.service': passwordHashing,
        },
      )
    ).default;

    configureStrategy();

    expect(passportUse).toHaveBeenCalledTimes(1);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('rejects structured credentials before looking up an account', async () => {
    const invalidCredentials: Array<[unknown, unknown, string]> = [
      [{ $ne: null }, 'example-password', 'example-password'],
      [['sample-member'], 'example-password', 'example-password'],
      [null, 'example-password', 'example-password'],
      ['sample-member', { $ne: null }, ''],
      ['sample-member', ['example-password'], ''],
      ['a'.repeat(321), 'example-password', 'example-password'],
    ];
    for (const [
      username,
      password,
      expectedDummyPassword,
    ] of invalidCredentials) {
      passwordHashing.verifyPassword.mockClear();
      const done = vi.fn();
      verify(username, password, done);
      await new Promise(resolve => setImmediate(resolve));
      expect(done).toHaveBeenCalledExactlyOnceWith(null, false, {
        message: 'Unknown user or invalid password',
      });
      expect(passwordHashing.verifyPassword).toHaveBeenCalledExactlyOnceWith(
        expectedDummyPassword,
        null,
        null,
      );
    }
    expect(User.findOne).not.toHaveBeenCalled();
  });

  it('looks up an identifier of exactly the maximum length', async () => {
    User.findOne.mockResolvedValue(null);
    const done = vi.fn();
    verify('a'.repeat(320), 'example-password', done);
    await new Promise(resolve => setImmediate(resolve));
    expect(User.findOne).toHaveBeenCalledTimes(1);
  });

  it('configures username and password fields', () => {
    expect(strategyOptions.usernameField).toBe('username');
    expect(strategyOptions.passwordField).toBe('password');
  });

  it('returns an error when the database lookup fails', done => {
    User.findOne.mockRejectedValue(new Error('db down'));

    verify('testuser', 'password', (err, user, info) => {
      if (!err) return done(new Error('expected database error'));
      expect(err.message).toBe('db down');
      expect(user).toBeUndefined();
      expect(info).toBeUndefined();
      done();
    });
  });

  it('returns false when the user does not exist', done => {
    User.findOne.mockResolvedValue(null);

    verify('missinguser', 'password', (err, user, info) => {
      expect(err).toBeNull();
      if (user !== false)
        return done(new Error('expected authentication failure'));
      expect(user).toBe(false);
      if (!info) return done(new Error('expected unknown-user message'));
      expect(info.message).toBe('Unknown user or invalid password');
      done();
    });
  });

  it('returns false when the password is invalid', done => {
    const user = {
      authenticate: vi.fn().mockResolvedValue(false),
    };

    User.findOne.mockResolvedValue(user);

    verify('localstrategy', 'wrong-password', (err, foundUser, info) => {
      expect(err).toBeNull();
      if (foundUser !== false)
        return done(new Error('expected authentication failure'));
      expect(foundUser).toBe(false);
      if (!info) return done(new Error('expected unknown-user message'));
      expect(info.message).toBe('Unknown user or invalid password');
      done();
    });
  });

  it('finds users by lowercase username or email and returns the user on valid password', done => {
    const user = {
      authenticate: vi.fn(
        async (password: string) => password === 'right-password',
      ),
    };

    User.findOne.mockImplementation(async query => {
      expect(query).toEqual({
        $or: [
          { username: 'mixedcase@example.com' },
          { email: 'mixedcase@example.com' },
        ],
      });
      return user;
    });

    verify(
      'MixedCase@Example.com',
      'right-password',
      (err, foundUser, info) => {
        expect(err).toBeNull();
        if (!foundUser || typeof foundUser === 'boolean') {
          return done(new Error('expected authenticated user'));
        }
        expect(foundUser).toBe(user);
        expect(info).toBeUndefined();
        expect(user.authenticate).toHaveBeenCalledExactlyOnceWith(
          'right-password',
        );
        done();
      },
    );
  });

  it('does current-cost dummy verification when the user does not exist', done => {
    User.findOne.mockResolvedValue(null);

    verify('missinguser', 'candidate-password', (err, user, info) => {
      expect(err).toBeNull();
      if (user !== false)
        return done(new Error('expected authentication failure'));
      expect(user).toBe(false);
      if (!info) return done(new Error('expected unknown-user message'));
      expect(info.message).toBe('Unknown user or invalid password');
      expect(passwordHashing.verifyPassword).toHaveBeenCalledExactlyOnceWith(
        'candidate-password',
        null,
        null,
      );
      done();
    });
  });

  it('passes KDF errors to Passport for retryable handling', done => {
    const error = new Error('capacity full');
    Object.assign(error, { code: 'KDF_OVERLOADED' });
    const user = { authenticate: vi.fn().mockRejectedValue(error) };
    User.findOne.mockResolvedValue(user);

    verify('localstrategy', 'candidate-password', (err, foundUser) => {
      if (!err) return done(new Error('expected KDF error'));
      expect(err).toBe(error);
      expect(foundUser).toBeUndefined();
      done();
    });
  });
});
