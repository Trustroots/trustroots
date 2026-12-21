import { expect, vi, type Mock } from 'vitest';
import {
  stubMethod,
  restoreMocks,
  overrideProperty,
} from '../../../../testutils/server/mocks.mts';
import crypto from 'crypto';
import mongoose from 'mongoose';
import winston from 'winston';
import * as testutils from '../../../../testutils/server/server.testutil.mts';
import './../../server/models/user.server.model.mts';
import './../../server/models/member-passkey.server.model.mts';
import authController from './../../server/controllers/users.authentication.server.controller.mts';
import * as utils from '../../../../testutils/server/data.server.testutil.mts';
import mfaService from '../../server/services/mfa.server.service.mts';
import statService from '../../../stats/server/services/stats.server.service.mts';
/** Unit tests for the OAuth helpers of the authentication controller. */

import config from '../../../../config/config.mts';
const MemberPasskey = mongoose.model('MemberPasskey');

type AuthenticationUserRecord =
  import('../../server/models/user.server.types.mts').UserServerRecord;
type AuthenticationUserModel =
  import('../../server/models/user.server.types.mts').UserServerModel;
const User = mongoose.model<AuthenticationUserRecord, AuthenticationUserModel>(
  'User',
);
type AuthenticationUserDocument =
  import('../../server/models/user.server.types.mts').UserServerDocument;
type AuthCallback = (error?: Error | null) => void;
type SigninTestUser = {
  _id?: string;
  authVersion?: number;
  roles: string[];
  mfaEnabled?: boolean;
};
type MfaChallenge = {
  userId: string;
  authVersion: number;
  expiresAt: number;
};
type MfaSession = {
  mfaChallenge?: MfaChallenge;
  regenerate(callback: AuthCallback): void;
  save(callback: AuthCallback): void;
};
type LegacyUserSave = (callback: (error?: Error) => void) => void;
type LegacyRandomBytes = (
  size: number,
  callback?: (error: Error | null, bytes?: Buffer) => void,
) => Buffer | void;
function stubLegacyRandomBytes(): Mock<
  (...args: Parameters<LegacyRandomBytes>) => ReturnType<LegacyRandomBytes>
> {
  const legacyCrypto = crypto as unknown as { randomBytes: LegacyRandomBytes };
  return stubMethod(legacyCrypto, 'randomBytes');
}
function stubLegacySave(
  user: AuthenticationUserDocument,
): Mock<(...args: Parameters<LegacyUserSave>) => ReturnType<LegacyUserSave>> {
  const legacyUser = user as unknown as { save: LegacyUserSave };
  return stubMethod(legacyUser, 'save');
}
async function findUser(id: unknown): Promise<AuthenticationUserDocument> {
  const user = await User.findById(id);
  if (!user) throw new Error('Expected test user to exist');
  return user;
}
const AccountActivity = mongoose.model('AccountActivity');

async function stubControllerDependencies(
  dependencyStubs: Record<string, Record<string, unknown>>,
): Promise<typeof authController> {
  for (const [dependencyPath, methods] of Object.entries(dependencyStubs)) {
    const dependency = (await import(dependencyPath)).default as Record<
      string,
      unknown
    >;
    for (const [method, implementation] of Object.entries(methods)) {
      if (typeof dependency[method] !== 'function') {
        throw new Error(
          `Expected ${method} to be a function in ${dependencyPath}`,
        );
      }
      if (typeof implementation !== 'function') {
        throw new Error(`Expected ${method} mock to be a function`);
      }
      const stubbableDependency = dependency as Record<
        string,
        (...args: unknown[]) => unknown
      >;
      stubMethod(stubbableDependency, method).mockImplementation(
        (...args: unknown[]) => Reflect.apply(implementation, dependency, args),
      );
    }
  }

  return authController;
}
/**
 * Express-like response mock that resolves a promise as soon as the controller
 * sends a response, so callback-based controllers can be awaited.
 */
interface AuthenticationResponseBody {
  currentEmail?: string;
  newEmail?: string;
  signup?: boolean;
  message?: string;
  avatarSource?: string;
  password?: string;
  username?: string;
  valid?: boolean;
  error?: string;
  usernameUpdateAllowed?: boolean;
  profileMadePublic?: boolean;
  mfaRequired?: boolean;
  passkeyAvailable?: boolean;
  _id?: { toString(): string };
}
interface DeferredResponse {
  statusCode: number;
  body: AuthenticationResponseBody | null;
  redirectUrl: string | null;
  status(code: number): this;
  send(body: AuthenticationResponseBody): this;
  json(body: AuthenticationResponseBody): this;
  redirect(url: string): this;
  waitForResponse(): Promise<DeferredResponse>;
}
function deferredResponse(): DeferredResponse {
  let resolveResponse: (value: DeferredResponse) => void;
  const promise = new Promise<DeferredResponse>(resolve => {
    resolveResponse = resolve;
  });
  const res: DeferredResponse = {
    statusCode: 200,
    body: null,
    redirectUrl: null,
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
    redirect(url) {
      res.redirectUrl = url;
      resolveResponse(res);
      return res;
    },
    waitForResponse: () => promise,
  };

  return res;
}
function responseBody(res: DeferredResponse): AuthenticationResponseBody {
  if (res.body === null) throw new Error('Expected a response body');
  return res.body;
}
function responseField<Key extends keyof AuthenticationResponseBody>(
  res: DeferredResponse,
  key: Key,
): NonNullable<AuthenticationResponseBody[Key]> {
  const value = responseBody(res)[key];
  if (value === undefined) throw new Error(`Expected response field ${key}`);
  return value as NonNullable<AuthenticationResponseBody[Key]>;
}
function responseRedirect(res: DeferredResponse): string {
  if (res.redirectUrl === null) throw new Error('Expected a redirect URL');
  return res.redirectUrl;
}
function userField<Key extends keyof AuthenticationUserRecord>(
  user: AuthenticationUserDocument,
  key: Key,
): NonNullable<AuthenticationUserRecord[Key]> {
  const value = user.get(key);
  if (value === undefined || value === null)
    throw new Error(`Expected user field ${key}`);
  return value as NonNullable<AuthenticationUserRecord[Key]>;
}

const SNAP =
  'Snap! Something went wrong. If this keeps happening, please contact us.';
/** Record what the controller logs and sends to the stats servers. */
function captureTelemetry() {
  const logs: unknown[][] = [];
  stubMethod(winston.Logger.prototype, 'log').mockImplementation(function (
    this: import('winston').Logger,
    ...args: unknown[]
  ) {
    logs.push(args);
    return this;
  });
  const stats: unknown[] = [];
  stubMethod(statService, 'stat').mockImplementation((stat, callback) => {
    stats.push(stat);
    callback?.(null);
  });
  return { logs, stats };
}
function statOf(namespace: string, tags: Record<string, string>) {
  return { namespace, counts: { count: 1 }, tags };
}

describe('Authentication controller OAuth unit tests', () => {
  const jobs = testutils.catchJobs();

  afterEach(async () => {
    restoreMocks();
    jobs.length = 0;
    await utils.clearDatabase();
  });

  describe('removeOAuthProvider', () => {
    it('responds with 403 when there is no user', async () => {
      const res = deferredResponse();
      authController.removeOAuthProvider({}, res);
      await res.waitForResponse();
      expect(res.statusCode).toBe(403);
      expect(res.body!).toEqual({ message: 'Forbidden.' });
    });

    it('responds with 400 for an unknown provider', async () => {
      const res = deferredResponse();
      authController.removeOAuthProvider(
        { user: new User({}), params: { provider: 'myspace' } },
        res,
      );
      await res.waitForResponse();
      expect(res.statusCode).toBe(400);
      expect(responseField(res, 'message')).toBe('No provider defined.');
    });

    it('returns 400 when saving after removing a provider fails', async () => {
      const [saved] = await utils.saveUsers(utils.generateUsers(1));
      const userDoc = await findUser(saved._id);
      userDoc.additionalProvidersData = {
        github: { id: 'gh-1', login: 'gh-member' },
      };
      userDoc.markModified('additionalProvidersData');
      await userDoc.save();
      stubLegacySave(userDoc).mockImplementation(() =>
        Promise.reject(new Error('save failed')),
      );

      const req = {
        user: userDoc,
        params: { provider: 'github' },
        login: (user: unknown, cb: AuthCallback) => cb(),
      };
      const res = deferredResponse();

      authController.removeOAuthProvider(req, res);
      await res.waitForResponse();
      expect(res.statusCode).toBe(400);
      expect(res.body!).toEqual({ message: SNAP });
    });

    it('returns a generic conflict when provider history CAS loses a race', async () => {
      const [saved] = await utils.saveUsers(utils.generateUsers(1));
      const userDoc = await findUser(saved._id);
      userDoc.additionalProvidersData = {
        github: { id: 'gh-1', login: 'gh-member' },
      };
      userDoc.markModified('additionalProvidersData');
      await userDoc.save();
      stubLegacySave(userDoc).mockImplementation(() =>
        Promise.reject(
          new mongoose.Error.DocumentNotFoundError('private query'),
        ),
      );

      const req = {
        user: userDoc,
        params: { provider: 'github' },
        login: (user: unknown, cb: AuthCallback) => cb(),
      };
      const res = deferredResponse();

      authController.removeOAuthProvider(req, res);
      await res.waitForResponse();

      expect(res.statusCode).toBe(409);
      expect(responseField(res, 'message')).toBe(
        'An external connection changed in another request. Please try again.',
      );
    });

    it('returns 400 when login fails after removing a provider', async () => {
      const [saved] = await utils.saveUsers(utils.generateUsers(1));
      const userDoc = await findUser(saved._id);
      userDoc.additionalProvidersData = {
        github: { id: 'gh-1', login: 'gh-member' },
      };
      userDoc.markModified('additionalProvidersData');
      await userDoc.save();

      const req = {
        user: userDoc,
        params: { provider: 'github' },
        login: (user: unknown, cb: AuthCallback) =>
          cb(new Error('login failed')),
      };
      const res = deferredResponse();

      authController.removeOAuthProvider(req, res);
      await res.waitForResponse();
      expect(res.statusCode).toBe(400);
    });

    it('removes the provider data and returns the sanitized user', async () => {
      const [saved] = await utils.saveUsers(utils.generateUsers(1));
      const userDoc = await findUser(saved._id);
      userDoc.additionalProvidersData = {
        github: { id: 'gh-1', login: 'gh-member' },
      };
      userDoc.markModified('additionalProvidersData');
      await userDoc.save();

      const req = {
        user: userDoc,
        params: { provider: 'github' },
        login: (user: unknown, cb: AuthCallback) => cb(),
      };
      const res = deferredResponse();

      authController.removeOAuthProvider(req, res);
      await res.waitForResponse();

      expect(res.statusCode).toBe(200);
      expect(responseBody(res).password === undefined).toBe(true);

      const reloaded = await findUser(saved._id);
      expect(
        Boolean(
          reloaded.additionalProvidersData &&
          reloaded.additionalProvidersData.github,
        ),
      ).toBe(false);
      const history = await User.findById(saved._id)
        .select('+connectionHistory')
        .lean()
        .exec();
      expect(history).to.exist;
      const historyRecord = history as unknown as {
        connectionHistory: Array<{
          network: string;
          oldIdentifier: string | null;
          newIdentifier: string | null;
          changedAt: Date | null;
          initial: boolean;
        }>;
      };
      const removed = historyRecord.connectionHistory.slice(-1)[0];
      expect(removed).toMatchObject({
        network: 'github',
        oldIdentifier: 'gh-member',
        newIdentifier: null,
        initial: false,
      });
      expect(removed?.changedAt).toBeInstanceOf(Date);
    });

    it('keeps no photo when removing a legacy Facebook connection', async () => {
      const [saved] = await utils.saveUsers(utils.generateUsers(1));
      await User.collection.updateOne(
        { _id: saved._id },
        {
          $set: {
            avatarSource: 'facebook',
            additionalProvidersData: {
              facebook: { id: 'fictional-facebook-id' },
            },
          },
        },
      );
      const userDoc = await findUser(saved._id);

      const req = {
        user: userDoc,
        params: { provider: 'facebook' },
        login: (user: unknown, cb: AuthCallback) => cb(),
      };
      const res = deferredResponse();

      authController.removeOAuthProvider(req, res);
      await res.waitForResponse();

      expect(res.statusCode).toBe(200);
      expect(responseField(res, 'avatarSource')).toBe('none');
      const reloaded = await findUser(saved._id);
      expect(userField(reloaded, 'avatarSource')).toBe('none');
    });

    it('allows removing a provider that is not connected without rewriting the others', async () => {
      const [saved] = await utils.saveUsers(utils.generateUsers(1));
      const userDoc = await findUser(saved._id);
      userDoc.additionalProvidersData = {};
      userDoc.markModified('additionalProvidersData');
      await userDoc.save();
      // A connection stored after this request loaded the member survives.
      await User.collection.updateOne(
        { _id: saved._id },
        { $set: { 'additionalProvidersData.github': { id: 'gh-2' } } },
      );

      const req = {
        user: userDoc,
        params: { provider: 'twitter' },
        login: (user: unknown, cb: AuthCallback) => cb(),
      };
      const res = deferredResponse();

      authController.removeOAuthProvider(req, res);
      await res.waitForResponse();

      expect(res.statusCode).toBe(200);
      expect(responseField(res, '_id').toString()).toBe(userDoc._id.toString());
      const stored = await User.collection.findOne({ _id: saved._id });
      expect(stored!.additionalProvidersData).toEqual({
        github: { id: 'gh-2' },
      });
    });
  });

  describe('signout', () => {
    it('redirects after Passport logs the user out', async () => {
      const res = deferredResponse();

      authController.signout(
        { logout: (callback: AuthCallback) => callback() },
        res,
        () => {},
      );
      await res.waitForResponse();

      expect(responseRedirect(res)).toBe('/');
      expect(
        await AccountActivity.countDocuments({ eventType: 'session_revoked' }),
      ).toBe(0);
    });

    it('forwards Passport logout errors', () => {
      const error = new Error('logout failed');
      const next = vi.fn();

      authController.signout(
        { logout: (callback: AuthCallback) => callback(error) },
        deferredResponse(),
        next,
      );

      expect(next).toHaveBeenCalledExactlyOnceWith(error);
    });

    it('records a revoked session only after an authenticated logout', async () => {
      const [saved] = await utils.saveUsers(utils.generateUsers(1));
      const user = await findUser(saved._id);
      const res = deferredResponse();

      authController.signout(
        {
          user,
          logout: (callback: AuthCallback) => callback(),
        },
        res,
        () => {},
      );
      await res.waitForResponse();

      expect(responseRedirect(res)).toBe('/');
      expect(
        await AccountActivity.countDocuments({
          user: user._id,
          eventType: 'session_revoked',
        }),
      ).toBe(1);
    });
  });

  describe('resendConfirmation', () => {
    it('responds with 403 when there is no user', async () => {
      const res = deferredResponse();
      authController.resendConfirmation({}, res);
      await res.waitForResponse();
      expect(res.statusCode).toBe(403);
      expect(res.body!).toEqual({ message: 'Forbidden.' });
    });

    it('responds with 400 when the user is already confirmed', async () => {
      const res = deferredResponse();
      authController.resendConfirmation(
        { user: new User({ email: 'a@b.com' }) },
        res,
      );
      await res.waitForResponse();
      expect(res.statusCode).toBe(400);
      expect(responseField(res, 'message')).toBe('Already confirmed.');
    });

    it('does not resend to a pending address that is already confirmed', async () => {
      const res = deferredResponse();
      authController.resendConfirmation(
        {
          user: new User({
            public: true,
            email: 'confirmed@example.org',
            emailTemporary: 'confirmed@example.org',
          }),
        },
        res,
      );
      await res.waitForResponse();
      expect(res.statusCode).toBe(400);
      expect(responseField(res, 'message')).toBe('Already confirmed.');
    });

    it('resends the email-change confirmation email', async () => {
      const [saved] = await utils.saveUsers(
        utils.generateUsers(1, { public: true }),
      );
      const userDoc = await findUser(saved._id);
      userDoc.emailTemporary = 'new-email@example.com';
      userDoc.emailToken = 'token';
      await userDoc.save();

      const res = deferredResponse();
      authController.resendConfirmation({ user: userDoc }, res);
      await res.waitForResponse();
      expect(res.statusCode).toBe(200);
    });

    it('returns 400 when resending the confirmation email fails', async () => {
      const controller = await stubControllerDependencies({
        './../../../core/server/services/email.server.service.mts': {
          sendSignupEmailConfirmation: (user: unknown, cb: AuthCallback) =>
            cb(new Error('smtp down')),
        },
      });
      const [saved] = await utils.saveUsers(utils.generateUsers(1));
      const userDoc = await findUser(saved._id);
      userDoc.public = false;
      userDoc.emailTemporary = userDoc.email;
      userDoc.emailToken = 'token';
      await userDoc.save();

      const res = deferredResponse();
      controller.resendConfirmation({ user: userDoc }, res);
      await res.waitForResponse();
      expect(res.statusCode).toBe(400);
      expect(res.body!).toEqual({ message: SNAP });
    });

    it('returns 400 when generating a new confirmation token fails', async () => {
      const randomBytesStub = stubLegacyRandomBytes().mockImplementation(
        (size, cb) => {
          if (typeof cb === 'function') {
            cb(new Error('entropy unavailable'));
            return;
          }

          return Buffer.alloc(size);
        },
      );
      const [saved] = await utils.saveUsers(utils.generateUsers(1));
      const userDoc = await findUser(saved._id);
      userDoc.public = false;
      userDoc.emailTemporary = userDoc.email;
      await userDoc.save();
      randomBytesStub.mockRestore();
      stubLegacyRandomBytes().mockImplementation((size, cb) => {
        if (!cb) throw new Error('Expected callback-based randomBytes');
        cb(new Error('entropy unavailable'));
      });

      const res = deferredResponse();
      authController.resendConfirmation({ user: userDoc }, res);
      await res.waitForResponse();
      expect(res.statusCode).toBe(400);
    });

    it('returns 400 when saving the new confirmation token fails', async () => {
      const [saved] = await utils.saveUsers(utils.generateUsers(1));
      const userDoc = await findUser(saved._id);
      userDoc.public = false;
      userDoc.emailTemporary = userDoc.email;
      await userDoc.save();
      stubLegacySave(userDoc).mockImplementation(() =>
        Promise.reject(new Error('save failed')),
      );

      const res = deferredResponse();
      authController.resendConfirmation({ user: userDoc }, res);
      await res.waitForResponse();
      expect(res.statusCode).toBe(400);
    });

    it('resends the signup confirmation email', async () => {
      const [saved] = await utils.saveUsers(utils.generateUsers(1));
      const userDoc = await findUser(saved._id);
      userDoc.public = false;
      userDoc.emailTemporary = userDoc.email;
      userDoc.emailToken = 'token';
      await userDoc.save();
      const before = Date.now();

      const res = deferredResponse();
      authController.resendConfirmation({ user: userDoc }, res);
      await res.waitForResponse();
      expect(res.statusCode).toBe(200);
      expect(responseField(res, 'message')).toBe('Sent confirmation email.');
      expect(
        userField(await findUser(saved._id), 'updated').getTime(),
      ).toBeGreaterThanOrEqual(before);
    });
  });

  describe('signup', () => {
    async function loadSignupController() {
      return await stubControllerDependencies({
        './../../../core/server/services/email.server.service.mts': {
          sendSignupEmailConfirmation: (user: unknown, cb: AuthCallback) =>
            cb(),
        },
      });
    }

    it('rejects missing required fields', async () => {
      const controller = await loadSignupController();
      const res = deferredResponse();
      controller.signup({ body: { firstName: 'Ada' } }, res);
      await res.waitForResponse();
      expect(res.statusCode).toBe(400);
    });

    function signupBody(fields: Record<string, string>) {
      return {
        ageConfirmed: true,
        firstName: 'Amina',
        lastName: 'Vale',
        username: 'samplemember',
        email: 'sample-member@example.org',
        password: 'password123',
        ...fields,
      };
    }

    const formatAdvice =
      'Use 3–34 letters and numbers, including at least one letter.';
    for (const [username, message] of [
      ['has space', formatAdvice],
      ['has_underscore', formatAdvice],
      ['trustroots', 'Username is not available.'],
    ]) {
      it(`rejects the username ${username}`, async () => {
        const res = deferredResponse();
        (await loadSignupController()).signup(
          { body: signupBody({ username }) },
          res,
        );
        await res.waitForResponse();
        expect(res.statusCode).toBe(400);
        expect(res.body!).toEqual({ message });
      });
    }

    // Each spam name trips exactly one check; 34 characters is still allowed.
    for (const [firstName, lastName, spam] of [
      ['A'.repeat(35), 'Vale', true],
      ['A'.repeat(34), 'Vale', false],
      ['Am:ina', 'Vale', true],
      ['Am/ina', 'Vale', true],
      ['Am_ina', 'Vale', true],
      ['wwwAmina', 'Vale', true],
      ['bit.lyAmina', 'Vale', true],
      ['Amina', 'spam_name', true],
    ] as const) {
      it(`keeps name spam out with a generic error (${firstName} ${lastName}: ${spam})`, async () => {
        const { logs, stats } = captureTelemetry();
        const res = deferredResponse();
        (await loadSignupController()).signup(
          {
            body: signupBody({ firstName, lastName }),
            login: (_user: unknown, cb: AuthCallback) => cb(),
          },
          res,
        );
        await res.waitForResponse();
        if (!spam) {
          expect(res.statusCode).toBe(200);
          expect(stats).toEqual([statOf('signup', { status: 'success' })]);
          return;
        }
        expect(res.statusCode).toBe(400);
        expect(res.body!).toEqual({ message: SNAP });
        expect(await User.findOne({ username: 'samplemember' })).not.to.exist;
        expect(logs).toEqual([
          [
            'error',
            'User signup failed. #fywghg',
            { error: { name: 'Error' } },
          ],
        ]);
        expect(stats).toEqual([statOf('signup', { status: 'failed' })]);
      });
    }

    it('keeps internal signup errors private', async () => {
      const controller = await loadSignupController();
      stubLegacyRandomBytes().mockImplementation((size, callback) => {
        if (!callback) throw new Error('Expected callback-based randomBytes');
        callback(new Error('Internal secret detail'));
      });
      const res = deferredResponse();
      controller.signup(
        {
          body: {
            ageConfirmed: true,
            firstName: 'Amina',
            lastName: 'Vale',
            username: 'samplemember',
            email: 'sample-member@example.org',
            password: 'password123',
          },
        },
        res,
      );
      await res.waitForResponse();
      expect(res.statusCode).toBe(400);
      expect(responseField(res, 'message')).toBe(
        'Snap! Something went wrong. If this keeps happening, please contact us.',
      );
    });

    it('returns retryable service unavailable when password hashing is overloaded', async () => {
      const overload = Object.assign(
        new Error('Password service is temporarily busy. Please try again.'),
        { code: 'KDF_OVERLOADED', userFacing: true },
      );
      stubMethod(User.prototype, 'save').mockRejectedValue(overload);
      const controller = await loadSignupController();
      const res = deferredResponse();

      controller.signup(
        {
          body: {
            ageConfirmed: true,
            firstName: 'Sample',
            username: 'samplemember',
            password: 'password123',
            email: 'sample@example.com',
          },
        },
        res,
      );
      await res.waitForResponse();

      expect(res.statusCode).toBe(503);
      expect(responseField(res, 'message')).toBe(overload.message);
    });

    it('reports login failures after creating the signup account', async () => {
      const controller = await loadSignupController();
      const res = deferredResponse();
      controller.signup(
        {
          body: {
            ageConfirmed: true,
            firstName: 'Sample',
            username: 'samplemember',
            password: 'password123',
            email: 'sample@example.com',
          },
          login: (_user: unknown, cb: AuthCallback) =>
            cb(new Error('Login unavailable')),
        },
        res,
      );
      await res.waitForResponse();
      expect(res.statusCode).toBe(400);
    });

    it('creates a user and logs them in', async () => {
      const controller = await loadSignupController();
      const res = deferredResponse();
      const req = {
        body: {
          ageConfirmed: true,
          firstName: 'Ada',
          lastName: 'Lovelace',
          username: 'adalovelace',
          password: 'password123',
          email: 'ada-signup@example.com',
        },
        login: (user: unknown, cb: AuthCallback) => cb(),
      };
      controller.signup(req, res);
      await res.waitForResponse();
      expect(res.statusCode).toBe(200);
      expect(responseField(res, 'username')).toBe('adalovelace');
      const stored = await User.findOne({ username: 'adalovelace' });
      expect(stored!.lastName!).toBe('Lovelace');
    });

    it('sends one alert after a matching user is saved', async () => {
      const { logs } = captureTelemetry();
      const sendFlaggedSignupAlert = vi
        .fn()
        .mockImplementation(
          (user: unknown, matchedKeywords: string[], callback: AuthCallback) =>
            callback(),
        );
      const controller = await stubControllerDependencies({
        './../../../core/server/services/email.server.service.mts': {
          sendFlaggedSignupAlert,
          sendSignupEmailConfirmation: (
            user: unknown,
            callback: AuthCallback,
          ) => callback(),
        },
      });
      const res = deferredResponse();
      const req = {
        body: {
          ageConfirmed: true,
          firstName: 'TrustRoots',
          lastName: 'Member',
          username: 'flaggedmember',
          password: 'password123',
          email: 'flagged-signup@example.com',
        },
        login: (user: unknown, callback: AuthCallback) => callback(),
      };

      controller.signup(req, res);
      await res.waitForResponse();

      expect(res.statusCode).toBe(200);
      expect(sendFlaggedSignupAlert).toHaveBeenCalledTimes(1);
      expect(sendFlaggedSignupAlert.mock.calls[0][1]).toEqual([
        'keyword: trustroots',
      ]);
      const saved = await User.findOne({ username: 'flaggedmember' });
      expect(saved).to.exist;
      expect(logs).toEqual([]);
    });

    it('continues signup when flagged-alert delivery fails', async () => {
      const { logs } = captureTelemetry();
      const controller = await stubControllerDependencies({
        './../../../core/server/services/email.server.service.mts': {
          sendFlaggedSignupAlert: (
            user: unknown,
            matchedKeywords: string[],
            callback: AuthCallback,
          ) => callback(new Error('alert mail failed')),
          sendSignupEmailConfirmation: (
            user: unknown,
            callback: AuthCallback,
          ) => callback(),
        },
      });
      const res = deferredResponse();
      const req = {
        body: {
          ageConfirmed: true,
          firstName: 'Support',
          lastName: 'Member',
          username: 'alertfailure',
          password: 'password123',
          email: 'alert-failure@example.com',
        },
        login: (user: unknown, callback: AuthCallback) => callback(),
      };

      controller.signup(req, res);
      await res.waitForResponse();

      expect(res.statusCode).toBe(200);
      expect(responseField(res, 'username')).toBe('alertfailure');
      expect(logs).toEqual([
        [
          'error',
          'Flagged signup alert delivery failed.',
          { error: { name: 'Error' } },
        ],
      ]);
    });

    it('reports email confirmation delivery failures during signup', async () => {
      const error = new Error('Confirmation unavailable');
      const controller = await stubControllerDependencies({
        './../../../core/server/services/email.server.service.mts': {
          sendSignupEmailConfirmation: (_user: unknown, cb: AuthCallback) =>
            cb(error),
        },
      });
      const res = deferredResponse();
      controller.signup(
        {
          body: {
            ageConfirmed: true,
            firstName: 'Sample',
            username: 'samplemember',
            password: 'password123',
            email: 'sample@example.com',
          },
        },
        res,
      );
      await res.waitForResponse();
      expect(res.statusCode).toBe(400);
    });
  });

  describe('signupValidation', () => {
    for (const body of [{}, { username: '' }]) {
      it(`rejects a missing username (${JSON.stringify(body)})`, async () => {
        const { stats } = captureTelemetry();
        const res = deferredResponse();
        authController.signupValidation({ body }, res);
        await res.waitForResponse();
        expect(responseField(res, 'valid')).toBe(false);
        expect(responseField(res, 'error')).toBe('username-missing');
        expect(stats).toEqual([
          statOf('signup-validation', {
            status: 'failed',
            reason: 'username-missing',
          }),
        ]);
      });
    }

    it('rejects a username that is not a string', async () => {
      const res = deferredResponse();
      authController.signupValidation({ body: { username: 42 } }, res);
      await res.waitForResponse();
      expect(res.statusCode).toBe(400);
      expect(res.body!).toEqual({
        valid: false,
        error: 'username-invalid',
        message: 'Use 3–34 letters and numbers, including at least one letter.',
      });
    });

    it('rejects a reserved username', async () => {
      const res = deferredResponse();
      authController.signupValidation(
        { body: { username: 'trustroots' } },
        res,
      );
      await res.waitForResponse();
      expect(responseField(res, 'valid')).toBe(false);
      expect(responseField(res, 'error')).toBe(
        'username-not-available-reserved',
      );
    });

    it('continues username validation when the availability lookup fails', async () => {
      stubMethod(User, 'findOne').mockRejectedValue(
        new Error('Lookup unavailable'),
      );
      const res = deferredResponse();
      authController.signupValidation(
        { body: { username: 'samplemember' } },
        res,
      );
      await res.waitForResponse();
      expect(res.statusCode).toBe(200);
      expect(responseField(res, 'valid')).toBe(true);
    });

    it('accepts an available username while other members exist', async () => {
      await utils.saveUsers(utils.generateUsers(1));
      const { stats } = captureTelemetry();
      const res = deferredResponse();
      authController.signupValidation(
        { body: { username: 'brandnewusername' } },
        res,
      );
      await res.waitForResponse();
      expect(responseField(res, 'valid')).toBe(true);
      expect(stats).toEqual([
        statOf('signup-validation', { status: 'success' }),
      ]);
    });
  });

  describe('signin', () => {
    async function loadSigninController(
      callback: () => [
        Error | null,
        AuthenticationUserDocument | SigninTestUser | null,
        unknown,
      ],
    ): Promise<typeof authController> {
      return await stubControllerDependencies({
        passport: {
          authenticate:
            (
              strategy: string,
              authCallback: (this: null, ...args: unknown[]) => void,
            ) =>
            () =>
              Reflect.apply(authCallback, null, callback()),
        },
      });
    }

    // Only a password-hash overload is retryable; other errors are wrong
    // credentials. Logged errors keep just their name and code.
    for (const error of [null, { name: 'Error', code: 'X' }]) {
      it(`rejects wrong credentials (error: ${Boolean(error)})`, async () => {
        const { logs, stats } = captureTelemetry();
        const info = { message: 'Invalid credentials' };
        const controller = await loadSigninController(() => [
          error && Object.assign(new Error('x'), error),
          null,
          info,
        ]);
        const res = deferredResponse();
        controller.signin({}, res, () => {});
        await res.waitForResponse();
        expect(res.statusCode).toBe(400);
        expect(res.body!).toBe(info);
        expect(logs).toEqual([
          [
            'error',
            'User signin failed. #3tfgbg-1',
            { reason: 'Wrong credentials', error },
          ],
        ]);
        expect(stats).toEqual([
          statOf('signin', { status: 'failed:wrong-credentials' }),
        ]);
      });
    }

    it('returns retryable service unavailable for password hash overload', async () => {
      const overload = Object.assign(new Error('busy'), {
        code: 'KDF_OVERLOADED',
      });
      const controller = await loadSigninController(() => [
        overload,
        null,
        null,
      ]);
      const res = deferredResponse();

      controller.signin({}, res, () => {});
      await res.waitForResponse();
      expect(res.statusCode).toBe(503);
      expect(responseField(res, 'message')).toBe(
        'Password service is temporarily busy. Please try again.',
      );
    });

    it('rejects suspended users', async () => {
      const { logs, stats } = captureTelemetry();
      const controller = await loadSigninController(() => [
        null,
        { roles: ['user', 'suspended'] },
        null,
      ]);
      const res = deferredResponse();
      controller.signin({}, res, () => {});
      await res.waitForResponse();
      expect(res.statusCode).toBe(403);
      expect(res.body!).toEqual({
        message: 'Your account has been suspended.',
      });
      expect(logs).toEqual([
        [
          'error',
          'User signin failed. #3tfgbg-2',
          { reason: 'Suspended user' },
        ],
      ]);
      expect(stats).toEqual([statOf('signin', { status: 'failed:suspended' })]);
    });

    it('logs in a valid user', async () => {
      const [saved] = await utils.saveUsers(utils.generateUsers(1));
      const userDoc = await findUser(saved._id);
      userDoc.created = new Date('2020-05-27T19:23:44.733Z');
      await userDoc.save();
      const { stats } = captureTelemetry();
      const controller = await loadSigninController(() => [
        null,
        userDoc,
        null,
      ]);
      const res = deferredResponse();
      const req = { login: (user: unknown, cb: AuthCallback) => cb() };
      controller.signin(req, res, () => {});
      await res.waitForResponse();
      expect(res.statusCode).toBe(200);
      expect(stats).toEqual([statOf('signin', { status: 'success' })]);
      expect(responseField(res, '_id').toString()).toBe(userDoc._id.toString());
      expect(responseField(res, 'usernameUpdateAllowed')).toBe(true);
    });

    it('returns 400 when login fails after authentication', async () => {
      const [saved] = await utils.saveUsers(utils.generateUsers(1));
      const userDoc = await findUser(saved._id);
      const { logs, stats } = captureTelemetry();
      const controller = await loadSigninController(() => [
        null,
        userDoc,
        null,
      ]);
      const res = deferredResponse();
      const error = new Error('login failed');
      const req = { login: (user: unknown, cb: AuthCallback) => cb(error) };
      controller.signin(req, res, () => {});
      await res.waitForResponse();
      expect(res.statusCode).toBe(400);
      expect(res.body!).toBe(error);
      expect(logs).toEqual([
        [
          'error',
          'User signin failed. #3tfgbg-3',
          { reason: 'Login error', error: { name: 'Error' } },
        ],
      ]);
      expect(stats).toEqual([statOf('signin', { status: 'failed:other' })]);
    });

    it('returns unavailable when a new MFA challenge cannot regenerate the session', async () => {
      const controller = await loadSigninController(() => [
        null,
        { _id: 'fictional-user', roles: ['user'], mfaEnabled: true },
        null,
      ]);
      const res = deferredResponse();
      const session: MfaSession = {
        regenerate: callback => callback(new Error('session failed')),
        save: callback => callback(),
      };

      controller.signin({ session }, res, () => {});
      await res.waitForResponse();

      expect(res.statusCode).toBe(503);
      expect(responseField(res, 'message')).toBe(
        'Could not start MFA verification.',
      );
    });

    it('returns unavailable when a new MFA challenge cannot be saved', async () => {
      const controller = await loadSigninController(() => [
        null,
        { _id: 'fictional-user', roles: ['user'], mfaEnabled: true },
        null,
      ]);
      const res = deferredResponse();
      const session: MfaSession = {
        regenerate: callback => callback(),
        save: callback => callback(new Error('save failed')),
      };

      controller.signin({ session }, res, () => {});
      await res.waitForResponse();

      expect(res.statusCode).toBe(503);
      expect(responseField(res, 'message')).toBe(
        'Could not start MFA verification.',
      );
    });

    it('continues with an authenticator challenge when passkey lookup fails', async () => {
      stubMethod(MemberPasskey, 'exists').mockRejectedValue(
        new Error('lookup unavailable'),
      );
      const controller = await loadSigninController(() => [
        null,
        {
          _id: 'fictional-user',
          authVersion: 2,
          roles: ['user'],
          mfaEnabled: true,
        },
        null,
      ]);
      const res = deferredResponse();
      const session: MfaSession = {
        regenerate: callback => callback(),
        save: callback => callback(),
      };

      controller.signin({ session }, res, () => {});
      await res.waitForResponse();

      expect(res.statusCode).toBe(202);
      expect(responseField(res, 'mfaRequired')).toBe(true);
      expect(responseField(res, 'passkeyAvailable')).toBe(false);
      expect(session.mfaChallenge?.authVersion).toBe(2);
    });

    it('starts a short-lived challenge instead of creating an MFA session', async () => {
      const { stats } = captureTelemetry();
      stubMethod(MemberPasskey, 'exists').mockResolvedValue(null);
      const controller = await loadSigninController(() => [
        null,
        {
          _id: 'fictional-user',
          authVersion: 2,
          roles: ['user'],
          mfaEnabled: true,
        },
        null,
      ]);
      const res = deferredResponse();
      const session: MfaSession = {
        regenerate: callback => callback(),
        save: callback => callback(),
      };

      controller.signin({ session }, res, () => {});
      await res.waitForResponse();

      expect(res.statusCode).toBe(202);
      expect(responseField(res, 'mfaRequired')).toBe(true);
      expect(responseField(res, 'passkeyAvailable')).toBe(false);
      expect(session.mfaChallenge?.userId).toBe('fictional-user');
      expect(session.mfaChallenge?.authVersion).toBe(2);
      expect(stats).toEqual([statOf('signin', { status: 'mfa-required' })]);
    });

    it('advertises passkeys only when the account already has one', async () => {
      stubMethod(MemberPasskey, 'exists').mockResolvedValue({
        _id: new mongoose.Types.ObjectId(),
      });
      const controller = await loadSigninController(() => [
        null,
        {
          _id: 'fictional-user',
          authVersion: 2,
          roles: ['user', 'admin'],
          mfaEnabled: true,
        },
        null,
      ]);
      const res = deferredResponse();
      const session: MfaSession = {
        regenerate: callback => callback(),
        save: callback => callback(),
      };

      controller.signin({ session }, res, () => {});
      await res.waitForResponse();

      expect(res.statusCode).toBe(202);
      expect(responseField(res, 'passkeyAvailable')).toBe(true);
      expect(
        MemberPasskey.exists as unknown as Mock,
      ).toHaveBeenCalledExactlyOnceWith({
        user: 'fictional-user',
      });
    });
  });

  describe('MFA challenge verification', () => {
    function createChallenge(userId = 'fictional-user'): MfaChallenge {
      return mfaService.createChallenge({ _id: userId, authVersion: 2 });
    }

    async function createMfaChallenge() {
      const [saved] = await utils.saveUsers(utils.generateUsers(1));
      const secret = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';
      await User.updateOne(
        { _id: saved._id },
        {
          $set: {
            authVersion: 2,
            mfaEnabled: true,
            mfaSecretEncrypted: mfaService.encryptSecret(secret),
            mfaLastTotpCounter: -1,
          },
        },
      );
      const user = await findUser(saved._id);
      stubMethod(Date, 'now').mockReturnValue(59000);
      return {
        challenge: mfaService.createChallenge(user),
        user,
        code: '287082',
      };
    }

    it('rejects a missing or expired challenge', async () => {
      const res = deferredResponse();
      await authController.verifyMfa({}, res);
      expect(res.statusCode).toBe(401);
      expect(responseField(res, 'message')).toBe(
        'Sign-in challenge has expired. Please sign in again.',
      );

      const expiredResponse = deferredResponse();
      await authController.verifyMfa(
        { session: { mfaChallenge: { ...createChallenge(), expiresAt: 0 } } },
        expiredResponse,
      );
      expect(expiredResponse.statusCode).toBe(401);
      expect(responseField(expiredResponse, 'message')).toBe(
        'Sign-in challenge has expired. Please sign in again.',
      );
    });

    it('clears a challenge for a missing or suspended account', async () => {
      const missingSession: MfaSession = {
        mfaChallenge: createChallenge(new mongoose.Types.ObjectId().toString()),
        regenerate: callback => callback(),
        save: callback => callback(),
      };
      const missingResponse = deferredResponse();
      await authController.verifyMfa(
        { session: missingSession, body: {} },
        missingResponse,
      );
      expect(missingResponse.statusCode).toBe(401);
      expect(responseField(missingResponse, 'message')).toBe(
        'Sign-in challenge is no longer valid.',
      );
      expect(missingSession.mfaChallenge).not.to.exist;

      const [saved] = await utils.saveUsers([
        { ...utils.generateUsers(1)[0], roles: ['user', 'suspended'] },
      ]);
      await User.updateOne(
        { _id: saved._id },
        { $set: { mfaEnabled: true, authVersion: 2 } },
      );
      const suspendedSession: MfaSession = {
        mfaChallenge: createChallenge(String(saved._id)),
        regenerate: callback => callback(),
        save: callback => callback(),
      };
      const suspendedResponse = deferredResponse();
      await authController.verifyMfa(
        { session: suspendedSession, body: {} },
        suspendedResponse,
      );
      expect(suspendedResponse.statusCode).toBe(401);
      expect(suspendedSession.mfaChallenge).not.to.exist;
    });

    it('clears a challenge after the account credentials change', async () => {
      const { user, challenge, code } = await createMfaChallenge();
      await User.updateOne({ _id: user._id }, { $inc: { authVersion: 1 } });
      const session: MfaSession = {
        mfaChallenge: challenge,
        regenerate: callback => callback(),
        save: callback => callback(),
      };
      const res = deferredResponse();
      await authController.verifyMfa({ session, body: { code } }, res);
      expect(res.statusCode).toBe(401);
      expect(responseField(res, 'message')).toBe(
        'Sign-in challenge is no longer valid.',
      );
      expect(session.mfaChallenge).not.to.exist;
    });

    it('rejects an invalid authenticator code', async () => {
      const { challenge } = await createMfaChallenge();
      for (const body of [undefined, { code: '000000' }]) {
        const res = deferredResponse();
        await authController.verifyMfa(
          { session: { mfaChallenge: challenge }, body },
          res,
        );
        expect(res.statusCode).toBe(400);
        expect(responseField(res, 'message')).toBe(
          'Authenticator or recovery code is invalid.',
        );
      }
    });

    it('reports a session update failure after consuming a valid code', async () => {
      const { challenge, code } = await createMfaChallenge();
      const res = deferredResponse();

      await authController.verifyMfa(
        {
          session: { mfaChallenge: challenge },
          body: { code },
          login: (_user: unknown, callback: AuthCallback) =>
            callback(new Error('session failed')),
        },
        res,
      );

      expect(res.statusCode).toBe(503);
      expect(responseField(res, 'message')).toBe('Could not complete sign-in.');
    });

    it('completes sign-in after a valid second factor', async () => {
      const { challenge, code, user } = await createMfaChallenge();
      const res = deferredResponse();
      const session: MfaSession = {
        mfaChallenge: challenge,
        regenerate: callback => callback(),
        save: callback => callback(),
      };

      await authController.verifyMfa(
        {
          session,
          body: { code },
          login: (authenticatedUser: unknown, callback: AuthCallback) => {
            expect(authenticatedUser).toHaveProperty(
              ['$locals', 'mfaVerified'],
              true,
            );
            callback();
          },
        },
        res,
      );

      expect(res.statusCode).toBe(200);
      expect(responseField(res, '_id').toString()).toBe(user._id.toString());
      expect(session.mfaChallenge).not.to.exist;
      expect(session).toHaveProperty('browserSigninAt', 59000);
      expect(
        await AccountActivity.countDocuments({
          user: user._id,
          eventType: 'recovery_code_used',
        }),
      ).toBe(0);
    });

    it('records use of a recovery code after successful verification', async () => {
      const [saved] = await utils.saveUsers(utils.generateUsers(1));
      await User.updateOne(
        { _id: saved._id },
        { $set: { mfaEnabled: true, authVersion: 2 } },
      );
      const user = await findUser(saved._id);
      stubMethod(mfaService, 'verifyAndConsume').mockResolvedValue({
        user,
        recovery: true,
        secret: 'fictional-secret',
      });
      const res = deferredResponse();
      const session: MfaSession = {
        mfaChallenge: mfaService.createChallenge(user),
        regenerate: callback => callback(),
        save: callback => callback(),
      };

      await authController.verifyMfa(
        {
          session,
          body: { code: 'fictional-recovery-code' },
          login: (_authenticatedUser: unknown, callback: AuthCallback) =>
            callback(),
        },
        res,
      );

      expect(res.statusCode).toBe(200);
      expect(
        await AccountActivity.countDocuments({
          user: user._id,
          eventType: 'recovery_code_used',
        }),
      ).toBe(1);
    });

    it('explains when the site cannot verify authenticator codes', async () => {
      const { challenge, code } = await createMfaChallenge();
      overrideProperty(config, 'mfaEncryptionKey', '');
      const res = deferredResponse();

      await authController.verifyMfa(
        { session: { mfaChallenge: challenge }, body: { code } },
        res,
      );

      expect(res.statusCode).toBe(503);
      expect(responseField(res, 'message')).toContain(
        'no valid MFA encryption key',
      );
    });

    it('returns unavailable when the account lookup fails', async () => {
      stubMethod(User, 'findOne').mockImplementation(() => {
        throw new Error('database unavailable');
      });
      const res = deferredResponse();

      await authController.verifyMfa(
        { session: { mfaChallenge: createChallenge() }, body: {} },
        res,
      );

      expect(res.statusCode).toBe(503);
      expect(responseField(res, 'message')).toBe(
        'Authenticator verification is temporarily unavailable.',
      );
    });
  });

  describe('confirmEmail', () => {
    async function pendingChange(publicProfile = true) {
      const [saved] = await utils.saveUsers(utils.generateUsers(1));
      const member = await findUser(saved._id);
      member.email = 'current@example.org';
      member.emailTemporary = 'pending@example.org';
      member.public = publicProfile;
      member.emailToken = 'cancel-token';
      member.emailTokenIssuedAt = new Date();
      member.emailTokenExpires = new Date(Date.now() + 3600000);
      await member.save();
      return member;
    }

    it('does not record an email change when only address case differs', async () => {
      const member = await pendingChange();
      member.email = 'same@example.org';
      member.emailTemporary = 'SAME@EXAMPLE.ORG';
      member.emailToken = 'same-address-token';
      await member.save();
      const res = deferredResponse();

      authController.confirmEmail(
        {
          params: { token: 'same-address-token' },
          login: (_user: unknown, callback: AuthCallback) => callback(),
        },
        res,
      );
      await res.waitForResponse();

      expect(res.statusCode).toBe(200);
      expect(
        await AccountActivity.countDocuments({
          user: member._id,
          eventType: 'email_changed',
        }),
      ).toBe(0);
    });

    for (const useToken of [true, false]) {
      it(`cancels the matching pending change atomically (token: ${useToken})`, async () => {
        const member = await pendingChange();
        const res = Object.assign(deferredResponse(), {
          set: vi.fn().mockReturnThis(),
        });
        authController.cancelEmailChange(
          useToken
            ? { params: { token: 'cancel-token' } }
            : { user: member, body: { newEmail: 'pending@example.org' } },
          res,
        );
        await res.waitForResponse();
        expect(res.body!).toEqual({ currentEmail: 'current@example.org' });
        const reloaded = await findUser(member._id);
        expect(reloaded.email).toBe('current@example.org');
        const stored = await User.collection.findOne({ _id: member._id });
        for (const field of [
          'emailTemporary',
          'emailToken',
          'emailTokenIssuedAt',
          'emailTokenExpires',
        ])
          expect(stored![field]).not.to.exist;
        const confirm = deferredResponse();
        authController.confirmEmail(
          { params: { token: 'cancel-token' } },
          confirm,
        );
        await confirm.waitForResponse();
        expect(confirm.statusCode).toBe(400);
      });
    }

    it('rejects unauthenticated settings cancellation', async () => {
      const res = Object.assign(deferredResponse(), {
        set: vi.fn().mockReturnThis(),
      });
      authController.cancelEmailChange({}, res);
      await res.waitForResponse();
      expect(res.statusCode).toBe(401);
      expect(res.body!).toEqual({
        message: 'Please sign in to cancel your email change.',
      });
      expect(res.set.mock.calls.map(args => args.slice(0, 2))).toContainEqual([
        'Cache-Control',
        'no-store',
      ]);
    });

    for (const body of [undefined, {}, { newEmail: '' }, { newEmail: 42 }]) {
      it(`rejects missing or malformed pending addresses (${JSON.stringify(body)})`, async () => {
        const member = await pendingChange();
        const res = Object.assign(deferredResponse(), {
          set: vi.fn().mockReturnThis(),
        });
        authController.cancelEmailChange({ user: member, body }, res);
        await res.waitForResponse();
        expect(res.statusCode).toBe(400);
        expect(res.body!).toEqual({
          message: 'A pending email address is required.',
        });
      });
    }

    it('rejects signup, expired, superseded and other-account cancellation attempts', async () => {
      const member = await pendingChange(false);
      async function rejectCancellation(
        req: Parameters<typeof authController.cancelEmailChange>[0],
      ) {
        const res = Object.assign(deferredResponse(), {
          set: vi.fn().mockReturnThis(),
        });
        authController.cancelEmailChange(req, res);
        await res.waitForResponse();
        expect(res.statusCode).toBe(409);
        expect(res.body!).toEqual({
          message:
            'This email change is no longer pending. Refresh the page to check your account.',
        });
      }
      await rejectCancellation({ params: { token: 'cancel-token' } });
      member.public = true;
      member.emailTokenExpires = new Date(Date.now() - 1);
      await member.save();
      await rejectCancellation({ params: { token: 'cancel-token' } });
      await rejectCancellation({ params: { token: 'superseded-token' } });
      await rejectCancellation({
        user: member,
        body: { newEmail: 'older@example.org' },
      });
      const [other] = await utils.saveUsers(utils.generateUsers(1));
      await rejectCancellation({
        user: await findUser(other._id),
        body: { newEmail: member.emailTemporary },
      });
      expect((await findUser(member._id)).emailTemporary!).toBe(
        'pending@example.org',
      );
    });

    it('handles cancellation database errors', async () => {
      stubMethod(User, 'findOneAndUpdate').mockRejectedValue(
        new Error('database unavailable'),
      );
      const res = Object.assign(deferredResponse(), {
        set: vi.fn().mockReturnThis(),
      });
      authController.cancelEmailChange(
        { params: { token: 'cancel-token' } },
        res,
      );
      await res.waitForResponse();
      expect(res.statusCode).toBe(500);
      expect(res.body!).toEqual({
        message: 'Unable to cancel the email change. Please try again.',
      });
    });

    for (const signup of [true, false]) {
      it(`previews a valid confirmation without consuming it (signup: ${signup})`, async () => {
        const [saved] = await utils.saveUsers(utils.generateUsers(1));
        const userDoc = await findUser(saved._id);
        userDoc.email = 'previous@example.org';
        userDoc.emailTemporary = 'new@example.org';
        userDoc.public = !signup;
        userDoc.emailToken = 'preview-token';
        userDoc.emailTokenIssuedAt = new Date();
        userDoc.emailTokenExpires = new Date(Date.now() + 3600000);
        await userDoc.save();
        const res = Object.assign(deferredResponse(), {
          set: vi.fn().mockReturnThis(),
        });
        authController.emailConfirmationDetails(
          { params: { token: 'preview-token' } },
          res,
        );
        await res.waitForResponse();
        expect(res.body!).toEqual({
          currentEmail: 'previous@example.org',
          newEmail: 'new@example.org',
          signup,
        });
        expect(res.set.mock.calls.map(args => args.slice(0, 2))).toContainEqual(
          ['Cache-Control', 'no-store'],
        );
        const reloaded = await findUser(saved._id);
        expect(reloaded.email).toBe('previous@example.org');
        expect(reloaded.emailToken!).toBe('preview-token');
      });
    }

    it('rejects invalid and expired preview tokens without address details', async () => {
      const [saved] = await utils.saveUsers(utils.generateUsers(1));
      await User.updateOne(
        { _id: saved._id },
        {
          $set: {
            emailTemporary: 'new@example.org',
            emailToken: 'expired-preview',
            emailTokenIssuedAt: new Date(Date.now() - 86400000),
            emailTokenExpires: new Date(Date.now() - 1),
          },
        },
      );
      for (const token of ['missing-preview', 'expired-preview']) {
        const res = Object.assign(deferredResponse(), {
          set: vi.fn().mockReturnThis(),
        });
        authController.emailConfirmationDetails({ params: { token } }, res);
        await res.waitForResponse();
        expect(res.statusCode).toBe(400);
        expect(res.body!).toEqual({
          message: 'Email confirm token is invalid or has expired.',
        });
      }
    });

    it('handles preview database errors without returning addresses', async () => {
      const query = User.findOne({});
      stubMethod(query, 'exec').mockRejectedValue(
        new Error('database unavailable'),
      );
      stubMethod(User, 'findOne').mockReturnValue(query);
      const res = Object.assign(deferredResponse(), {
        set: vi.fn().mockReturnThis(),
      });
      authController.emailConfirmationDetails(
        { params: { token: 'preview-token' } },
        res,
      );
      await res.waitForResponse();
      expect(res.statusCode).toBe(500);
      expect(res.body!).toEqual({
        message: 'Unable to load confirmation details.',
      });
    });

    it('retains the previous address only after a successful confirmation', async () => {
      const [saved] = await utils.saveUsers(utils.generateUsers(1));
      const pendingEmail = 'new-address@example.test';
      await User.updateOne(
        { _id: saved._id },
        {
          $set: {
            emailTemporary: pendingEmail,
            emailToken: 'change-email-token',
            emailTokenIssuedAt: new Date(),
            emailTokenExpires: new Date(Date.now() + 86400000),
            connectionHistoryRevision: 7,
          },
        },
      );
      const before = await User.findById(saved._id)
        .select('+connectionHistory')
        .lean();
      expect(
        before!.connectionHistory!.some(
          entry => entry.newIdentifier === pendingEmail,
        ),
      ).toBe(false);
      const res = deferredResponse();
      authController.confirmEmail(
        {
          params: { token: 'change-email-token' },
          login: (_user: unknown, callback: AuthCallback) => callback(),
        },
        res,
      );
      await res.waitForResponse();
      expect(res.statusCode).toBe(200);
      const after = await User.findById(saved._id)
        .select(
          '+connectionHistory +connectionSearchKeys +connectionHistoryRevision',
        )
        .lean()
        .orFail();
      expect(after.connectionHistoryRevision).toBe(8);
      expect(after.connectionHistory!).toMatchObject([
        {
          network: 'email',
          oldIdentifier: saved.email,
          newIdentifier: pendingEmail,
          initial: false,
        },
      ]);
      expect(after.connectionSearchKeys!).toContain(`email:${saved.email}`);
      expect(after.connectionSearchKeys!).toContain(`email:${pendingEmail}`);
    });

    it('redirects invalid email tokens to the invalid confirmation page', async () => {
      const res = deferredResponse();
      authController.validateEmailToken({ params: { token: 'missing' } }, res);
      await res.waitForResponse();

      expect(responseRedirect(res)).toBe('/confirm-email-invalid');
    });

    it('redirects valid email tokens to the confirmation page', async () => {
      const [saved] = await utils.saveUsers(utils.generateUsers(1));
      const userDoc = await findUser(saved._id);
      userDoc.emailTemporary = userDoc.email;
      userDoc.emailToken = 'valid-token';
      userDoc.emailTokenIssuedAt = new Date();
      userDoc.emailTokenExpires = new Date(Date.now() + 60 * 60 * 1000);
      await userDoc.save();

      const res = deferredResponse();
      authController.validateEmailToken(
        { params: { token: 'valid-token' } },
        res,
      );
      await res.waitForResponse();

      expect(responseRedirect(res)).toBe('/confirm-email/valid-token');
    });

    it('confirms a signup email token for a legacy account without an auth version', async () => {
      const [saved] = await utils.saveUsers(utils.generateUsers(1));
      const userDoc = await findUser(saved._id);
      userDoc.public = false;
      userDoc.emailTemporary = 'pending@example.org';
      userDoc.emailToken = 'confirm-token';
      userDoc.emailTokenIssuedAt = new Date();
      userDoc.emailTokenExpires = new Date(Date.now() + 60 * 60 * 1000);
      await userDoc.save();
      await User.collection.updateOne(
        { _id: saved._id },
        { $unset: { authVersion: 1, emailHash: 1 } },
      );

      const res = deferredResponse();
      authController.confirmEmail(
        {
          params: { token: 'confirm-token' },
          login: (user: unknown, cb: AuthCallback) => cb(),
        },
        res,
      );
      await res.waitForResponse();
      expect(res.statusCode).toBe(200);
      expect(responseField(res, 'profileMadePublic')).toBe(true);

      const reloaded = await findUser(saved._id);
      expect(userField(reloaded, 'public')).toBe(true);
      expect(reloaded.emailToken).not.to.exist;
      expect(userField(reloaded, 'emailHash')).toBe(
        crypto.createHash('md5').update('pending@example.org').digest('hex'),
      );
      expect(
        await AccountActivity.countDocuments({
          user: saved._id,
          eventType: 'email_changed',
        }),
      ).toBe(0);
    });

    it('reports login failures after confirming the email token', async () => {
      const [saved] = await utils.saveUsers(utils.generateUsers(1));
      const userDoc = await findUser(saved._id);
      userDoc.emailTemporary = userDoc.email;
      userDoc.emailToken = 'sample-confirm-token';
      userDoc.emailTokenIssuedAt = new Date();
      userDoc.emailTokenExpires = new Date(Date.now() + 3600000);
      await userDoc.save();
      const res = deferredResponse();
      authController.confirmEmail(
        {
          params: { token: 'sample-confirm-token' },
          login: (_user: unknown, cb: AuthCallback) =>
            cb(new Error('Login unavailable')),
        },
        res,
      );
      await res.waitForResponse();
      expect(res.statusCode).toBe(400);
      expect(res.body!).toEqual({ message: SNAP });
    });

    for (const session of [
      'anonymous',
      'same member without MFA verification',
      'different verified member',
    ] as const) {
      it(`does not create a session when confirming email for an MFA account from a ${session} session`, async () => {
        const [saved] = await utils.saveUsers(utils.generateUsers(1));
        await User.updateOne(
          { _id: saved._id },
          {
            $set: {
              mfaEnabled: true,
              mfaSecretEncrypted: 'encrypted-secret',
              emailTemporary: 'new@example.test',
              emailToken: 'mfa-confirm-token',
              emailTokenIssuedAt: new Date(),
              emailTokenExpires: new Date(Date.now() + 86400000),
            },
          },
        );
        const login = vi.fn((_user: unknown, callback: AuthCallback) =>
          callback(),
        );
        const res = deferredResponse();
        const user =
          session === 'anonymous'
            ? undefined
            : ({
                _id:
                  session === 'same member without MFA verification'
                    ? saved._id
                    : new mongoose.Types.ObjectId(),
                ...(session === 'different verified member'
                  ? { $locals: { mfaVerified: true } }
                  : {}),
              } as unknown as AuthenticationUserDocument);

        authController.confirmEmail(
          { params: { token: 'mfa-confirm-token' }, login, user },
          res,
        );
        await res.waitForResponse();

        expect(res.statusCode).toBe(200);
        expect(responseField(res, 'mfaRequired')).toBe(true);
        expect(login).not.toHaveBeenCalled();
      });
    }

    it('preserves an already MFA-verified session for a changed email', async () => {
      const [saved] = await utils.saveUsers(utils.generateUsers(1));
      await User.updateOne(
        { _id: saved._id },
        {
          $set: {
            mfaEnabled: true,
            mfaSecretEncrypted: 'encrypted-secret',
            emailTemporary: 'new@example.test',
            emailToken: 'verified-confirm-token',
            emailTokenIssuedAt: new Date(),
            emailTokenExpires: new Date(Date.now() + 86400000),
          },
        },
      );
      const login = vi.fn((_user: unknown, callback: AuthCallback) =>
        callback(),
      );
      const res = deferredResponse();

      authController.confirmEmail(
        {
          params: { token: 'verified-confirm-token' },
          user: {
            _id: saved._id,
            $locals: { mfaVerified: true },
          } as unknown as AuthenticationUserDocument,
          login,
        },
        res,
      );
      await res.waitForResponse();

      expect(res.statusCode).toBe(200);
      expect(responseBody(res).mfaRequired).toBe(undefined);
      expect(login).toHaveBeenCalledTimes(1);
      expect(login.mock.calls[0][0]).toHaveProperty(
        ['$locals', 'mfaVerified'],
        true,
      );
    });

    it('rejects an expired confirmation on both validation and consumption', async () => {
      const [saved] = await utils.saveUsers(utils.generateUsers(1));
      const expiredAt = new Date(Date.now() - 1);
      await User.updateOne(
        { _id: saved._id },
        {
          $set: {
            public: false,
            emailTemporary: saved.email,
            emailToken: 'expired-confirm-token',
            emailTokenIssuedAt: new Date(expiredAt.getTime() - 86400000),
            emailTokenExpires: expiredAt,
          },
        },
      );

      const validation = deferredResponse();
      authController.validateEmailToken(
        { params: { token: 'expired-confirm-token' } },
        validation,
      );
      await validation.waitForResponse();
      expect(responseRedirect(validation)).toBe('/confirm-email-invalid');

      const confirmation = deferredResponse();
      authController.confirmEmail(
        { params: { token: 'expired-confirm-token' } },
        confirmation,
      );
      await confirmation.waitForResponse();
      expect(confirmation.statusCode).toBe(400);

      const unchanged = await findUser(saved._id);
      expect(userField(unchanged, 'public')).toBe(false);
      expect(userField(unchanged, 'emailTemporary')).toBe(saved.email);
    });

    it('rejects legacy tokens on 1 November 2026', async () => {
      const [saved] = await utils.saveUsers(utils.generateUsers(1));
      await User.updateOne(
        { _id: saved._id },
        {
          $set: {
            public: false,
            emailTemporary: saved.email,
            emailToken: 'legacy-confirm-token',
          },
          $unset: {
            emailTokenIssuedAt: 1,
            emailTokenExpires: 1,
          },
        },
      );
      const clock = vi.useFakeTimers({
        now: new Date('2026-11-01T00:00:00.000Z').getTime(),
        toFake: ['Date'],
      });

      try {
        const res = deferredResponse();
        authController.confirmEmail(
          { params: { token: 'legacy-confirm-token' } },
          res,
        );
        await res.waitForResponse();
        expect(res.statusCode).toBe(400);
        const unchanged = await findUser(saved._id);
        expect(userField(unchanged, 'public')).toBe(false);
      } finally {
        clock.useRealTimers();
      }
    });

    it('consumes a confirmation only once when requests race', async () => {
      const [saved] = await utils.saveUsers(utils.generateUsers(1));
      const token = 'single-use-confirm-token';
      await User.updateOne(
        { _id: saved._id },
        {
          $set: {
            public: false,
            emailTemporary: saved.email,
            emailToken: token,
            emailTokenIssuedAt: new Date(),
            emailTokenExpires: new Date(Date.now() + 86400000),
          },
        },
      );

      const submit = async () => {
        const res = deferredResponse();
        authController.confirmEmail(
          {
            params: { token },
            login: (_user: unknown, callback: AuthCallback) => callback(),
          },
          res,
        );
        await res.waitForResponse();
        return res;
      };
      const responses = await Promise.all([submit(), submit()]);
      expect(responses.map(res => res.statusCode).sort()).toEqual([200, 400]);

      const confirmed = await findUser(saved._id);
      expect(userField(confirmed, 'public')).toBe(true);
      expect(confirmed.emailToken).not.to.exist;
      expect(confirmed.emailTokenExpires).not.to.exist;
    });

    for (const authVersion of [0, 2])
      it(`does not authenticate from a confirmation when authVersion ${authVersion} changes mid-request`, async () => {
        const [saved] = await utils.saveUsers(utils.generateUsers(1));
        const token = 'stale-confirm-token';
        const pendingEmail = 'pending@example.test';
        await User.updateOne(
          { _id: saved._id },
          {
            $set: {
              public: false,
              emailTemporary: pendingEmail,
              emailToken: token,
              emailTokenIssuedAt: new Date(),
              emailTokenExpires: new Date(Date.now() + 86400000),
              authVersion,
            },
          },
        );

        type LegacyFindOneAndUpdate = (
          filter: Parameters<typeof User.findOneAndUpdate>[0],
          update: Parameters<typeof User.findOneAndUpdate>[1],
          options: Parameters<typeof User.findOneAndUpdate>[2],
        ) => PromiseLike<unknown>;
        const originalFindOneAndUpdate =
          User.findOneAndUpdate as unknown as LegacyFindOneAndUpdate;
        const legacyUserModel = User as unknown as {
          findOneAndUpdate: LegacyFindOneAndUpdate;
        };
        stubMethod(legacyUserModel, 'findOneAndUpdate').mockImplementation(
          (filter, update, options) =>
            User.updateOne(
              { _id: saved._id },
              { $inc: { authVersion: 1 } },
            ).then(() =>
              originalFindOneAndUpdate.call(User, filter, update, options),
            ),
        );

        const login = vi.fn((_user: unknown, callback: AuthCallback) =>
          callback(),
        );
        const res = deferredResponse();
        authController.confirmEmail({ params: { token }, login }, res);
        await res.waitForResponse();

        expect(res.statusCode).toBe(400);
        expect(res.body!).toEqual({
          message: 'Email confirm token is invalid or has expired.',
        });
        expect(login).not.toHaveBeenCalled();
        const unchanged = await findUser(saved._id);
        expect(userField(unchanged, 'authVersion')).toBe(authVersion + 1);
        expect(userField(unchanged, 'public')).toBe(false);
        expect(userField(unchanged, 'emailTemporary')).toBe(pendingEmail);
        expect(userField(unchanged, 'emailToken')).toBe(token);
      });

    it('keeps auth version and history on case-only email changes', async () => {
      const [saved] = await utils.saveUsers(utils.generateUsers(1));
      const token = 'versioned-confirm-token';
      const history: AuthenticationUserRecord['connectionHistory'] = [
        {
          network: 'email',
          oldIdentifier: null,
          newIdentifier: saved.email,
          changedAt: null,
          initial: true,
        },
      ];
      await User.collection.updateOne(
        { _id: saved._id },
        {
          $set: {
            public: false,
            email: saved.email.toUpperCase(),
            emailTemporary: saved.email,
            emailToken: token,
            emailTokenIssuedAt: new Date(),
            emailTokenExpires: new Date(Date.now() + 86400000),
            authVersion: 2,
            connectionHistory: history,
            connectionHistoryRevision: 7,
          },
        },
      );

      const res = deferredResponse();
      authController.confirmEmail(
        {
          params: { token },
          login: (_user: unknown, cb: AuthCallback) => cb(),
        },
        res,
      );
      await res.waitForResponse();
      expect(res.statusCode).toBe(200);

      const reloaded = await User.findById(saved._id)
        .select('+connectionHistory +connectionHistoryRevision')
        .orFail();
      expect(userField(reloaded, 'public')).toBe(true);
      expect(userField(reloaded, 'authVersion')).toBe(2);
      expect(reloaded.email).toBe(saved.email);
      expect(reloaded.connectionHistoryRevision).toBe(7);
      expect(reloaded.toObject().connectionHistory).toStrictEqual(history);
      expect(reloaded.emailToken).not.to.exist;
    });

    it('does not create a session when confirming email for an MFA account', async () => {
      const [saved] = await utils.saveUsers(utils.generateUsers(1));
      await User.updateOne(
        { _id: saved._id },
        {
          $set: {
            mfaEnabled: true,
            mfaSecretEncrypted: 'encrypted-secret',
            authVersion: 2,
            emailTemporary: 'new@example.test',
            emailToken: 'mfa-confirm-token',
            emailTokenIssuedAt: new Date(),
            emailTokenExpires: new Date(Date.now() + 86400000),
          },
        },
      );
      const login = vi.fn((user, cb) => cb());
      const res = deferredResponse();

      authController.confirmEmail(
        {
          params: { token: 'mfa-confirm-token' },
          login,
        },
        res,
      );
      await res.waitForResponse();

      expect(res.statusCode).toBe(200);
      expect(responseField(res, 'mfaRequired')).toBe(true);
      expect(login).not.toHaveBeenCalled();
    });

    it('preserves an already MFA-verified session for a changed email', async () => {
      const [saved] = await utils.saveUsers(utils.generateUsers(1));
      await User.updateOne(
        { _id: saved._id },
        {
          $set: {
            mfaEnabled: true,
            mfaSecretEncrypted: 'encrypted-secret',
            authVersion: 2,
            public: true,
            emailTemporary: 'new@example.test',
            emailToken: 'verified-confirm-token',
            emailTokenIssuedAt: new Date(),
            emailTokenExpires: new Date(Date.now() + 86400000),
          },
        },
      );
      const login = vi.fn((user, cb) => cb());
      const res = deferredResponse();

      authController.confirmEmail(
        {
          params: { token: 'verified-confirm-token' },
          user: Object.assign((await User.findById(saved._id))!, {
            $locals: { mfaVerified: true },
          }),
          login,
        },
        res,
      );
      await res.waitForResponse();

      expect(res.statusCode).toBe(200);
      expect(responseBody(res).mfaRequired).toBe(undefined);
      expect(login).toHaveBeenCalledTimes(1);
      expect(
        await AccountActivity.countDocuments({
          user: saved._id,
          eventType: 'email_changed',
        }),
      ).toBe(1);
    });

    it('preserves a legacy MFA session without an authVersion field', async () => {
      const [saved] = await utils.saveUsers(utils.generateUsers(1));
      await User.updateOne(
        { _id: saved._id },
        {
          $set: {
            mfaEnabled: true,
            mfaSecretEncrypted: 'encrypted-secret',
            emailTemporary: 'legacy-new@example.test',
            emailToken: 'legacy-verified-confirm-token',
            emailTokenIssuedAt: new Date(),
            emailTokenExpires: new Date(Date.now() + 86400000),
          },
          $unset: { authVersion: '' },
        },
      );
      const login = vi.fn((user, cb) => cb());
      const res = deferredResponse();

      authController.confirmEmail(
        {
          params: { token: 'legacy-verified-confirm-token' },
          user: Object.assign(await findUser(saved._id), {
            _id: saved._id,
            authVersion: undefined,
            $locals: { mfaVerified: true },
          }),
          login,
        },
        res,
      );
      await res.waitForResponse();

      expect(res.statusCode).toBe(200);
      expect(responseBody(res).mfaRequired).toBe(undefined);
      expect(login).toHaveBeenCalledTimes(1);
    });

    it('does not preserve an MFA session with a stale authVersion', async () => {
      const [saved] = await utils.saveUsers(utils.generateUsers(1));
      await User.updateOne(
        { _id: saved._id },
        {
          $set: {
            mfaEnabled: true,
            mfaSecretEncrypted: 'encrypted-secret',
            authVersion: 2,
            emailTemporary: 'new@example.test',
            emailToken: 'stale-session-confirm-token',
            emailTokenIssuedAt: new Date(),
            emailTokenExpires: new Date(Date.now() + 86400000),
          },
        },
      );
      const login = vi.fn((user, cb) => cb());
      const res = deferredResponse();

      authController.confirmEmail(
        {
          params: { token: 'stale-session-confirm-token' },
          user: Object.assign(await findUser(saved._id), {
            _id: saved._id,
            authVersion: 1,
            $locals: { mfaVerified: true },
          }),
          login,
        },
        res,
      );
      await res.waitForResponse();

      expect(res.statusCode).toBe(200);
      expect(responseField(res, 'mfaRequired')).toBe(true);
      expect(login).not.toHaveBeenCalled();
    });

    it('returns 400 when the token is invalid', async () => {
      const res = deferredResponse();
      authController.confirmEmail({ params: { token: 'missing' } }, res);
      await res.waitForResponse();
      expect(res.statusCode).toBe(400);
    });

    it('returns 400 if a matching member has no pending email address', async () => {
      const [saved] = await utils.saveUsers(utils.generateUsers(1));
      const member = await User.findOne({ _id: saved._id }).orFail();
      member.emailTemporary = undefined;
      const query = User.findOne({});
      stubMethod(query, 'exec').mockResolvedValue(member);
      stubMethod(User, 'findOne').mockReturnValue(query);
      const update = vi.spyOn(User, 'findOneAndUpdate');

      const res = deferredResponse();
      authController.confirmEmail({ params: { token: 'pending' } }, res);
      await res.waitForResponse();
      expect(res.statusCode).toBe(400);
      expect(res.body!).toEqual({
        message: 'Email confirm token is invalid or has expired.',
      });
      expect(update).not.toHaveBeenCalled();
    });

    it('confirms an address on a legacy account without a previous email', async () => {
      const member = await pendingChange();
      await User.collection.updateOne(
        { _id: member._id },
        { $unset: { email: 1 } },
      );

      const res = deferredResponse();
      authController.confirmEmail(
        {
          params: { token: 'cancel-token' },
          login: (_user: unknown, callback: AuthCallback) => callback(),
        },
        res,
      );
      await res.waitForResponse();
      expect(res.statusCode).toBe(200);
      const reloaded = await findUser(member._id);
      expect(reloaded.email).toBe('pending@example.org');
      expect(
        await AccountActivity.countDocuments({
          user: member._id,
          eventType: 'email_changed',
        }),
      ).toBe(0);
    });

    it('returns 400 when updating the confirmed user fails', async () => {
      const [saved] = await utils.saveUsers(utils.generateUsers(1));
      const userDoc = await findUser(saved._id);
      userDoc.public = false;
      userDoc.emailTemporary = userDoc.email;
      userDoc.emailToken = 'confirm-token';
      userDoc.emailTokenIssuedAt = new Date();
      userDoc.emailTokenExpires = new Date(Date.now() + 60 * 60 * 1000);
      await userDoc.save();

      stubMethod(User, 'findOneAndUpdate').mockRejectedValue(
        new Error('update failed'),
      );

      const res = deferredResponse();
      authController.confirmEmail(
        {
          params: { token: 'confirm-token' },
          login: (user: unknown, cb: AuthCallback) => cb(),
        },
        res,
      );
      await res.waitForResponse();
      expect(res.statusCode).toBe(400);
    });
  });
});
