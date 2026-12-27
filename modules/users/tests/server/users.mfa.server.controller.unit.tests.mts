import { vi, type Mock } from 'vitest';
import {
  stubMethod,
  restoreMocks,
  overrideProperty,
} from '../../../../testutils/server/mocks.mts';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import type { Types } from 'mongoose';
import config from '../../../../config/config.mts';

const require = createRequire(import.meta.url);
const mongoose = require('mongoose');
await import('../../server/models/user.server.model.mts');
await import('../../server/models/account-activity.server.model.mts');
const User = mongoose.model('User');
const AccountActivity = mongoose.model('AccountActivity');

let controller: typeof import('../../server/controllers/users.mfa.server.controller.mts').default;
let mfaService: typeof import('../../server/services/mfa.server.service.mts').default;
let profileHandler: { sanitizeOwnProfile(member: MemberFixture): unknown };

type MemberFixture = {
  _id: string | Types.ObjectId;
  username: string;
  roles: string[];
  mfaEnabled: boolean;
  authenticate: Mock<(...args: [string]) => Promise<boolean>>;
  $locals: { mfaVerified?: boolean };
};

type SessionCallback = (error: Error | null) => void;
type RequestFixture = {
  user: MemberFixture | null;
  body: { currentPassword: string | null; code: string };
  login: (authenticatedUser: MemberFixture, callback: SessionCallback) => void;
  logout: (callback: SessionCallback) => void;
};

type ResponseBody = { message?: string; [key: string]: unknown };

function response() {
  return {
    statusCode: 200,
    body: undefined as ResponseBody | undefined,
    status(code: number) {
      this.statusCode = code;
      return this;
    },
    send(body: ResponseBody) {
      this.body = body;
      return this;
    },
    json(body: ResponseBody) {
      this.body = body;
      return this;
    },
    sendStatus(code: number) {
      this.statusCode = code;
      return this;
    },
  };
}

function query<T>(result: T) {
  return { exec: vi.fn().mockResolvedValue(result) };
}

function member(overrides: Partial<MemberFixture> = {}) {
  const user: MemberFixture = {
    _id: 'fictional-user-id',
    username: 'fictional-member',
    roles: ['user', 'admin'],
    mfaEnabled: false,
    authenticate: vi
      .fn<(...args: [string]) => Promise<boolean>>()
      .mockResolvedValue(true),
    $locals: {},
    ...overrides,
  };
  return { _id: user._id, user };
}

function request(user: MemberFixture | null = member().user): RequestFixture {
  return {
    user,
    body: { currentPassword: 'CorrectPassword123!', code: '123456' },
    login: (_authenticatedUser, callback) => callback(null),
    logout: callback => callback(null),
  };
}

describe('Authenticator MFA controller', () => {
  before(async () => {
    controller = (
      await import('../../server/controllers/users.mfa.server.controller.mts')
    ).default;
    mfaService = (await import('../../server/services/mfa.server.service.mts'))
      .default;
    profileHandler = (
      await import('../../server/controllers/users.profile.server.controller.mts')
    ).default as unknown as typeof profileHandler;
  });

  afterEach(() => restoreMocks());

  describe('beginEnrollment', () => {
    it('requires a signed-in member', async () => {
      const res = response();
      await controller.beginEnrollment(request(null), res);
      assert.equal(res.statusCode, 403);
    });

    it('rejects a member who is not an administrator', async () => {
      const { user } = member({ roles: ['user'] });
      stubMethod(User, 'findById').mockReturnValue(query(user));
      const res = response();
      await controller.beginEnrollment(request(user), res);
      assert.equal(res.statusCode, 403);
    });

    it('requires a matching current password', async () => {
      const { user } = member();
      user.authenticate.mockResolvedValue(false);
      stubMethod(User, 'findById').mockReturnValue(query(user));
      const res = response();
      await controller.beginEnrollment(request(user), res);
      assert.equal(res.statusCode, 400);
      assert.equal(res.body?.message, 'Password confirmation failed.');
    });

    it('rejects a non-string current password', async () => {
      const { user } = member();
      stubMethod(User, 'findById').mockReturnValue(query(user));
      const req = request(user);
      req.body.currentPassword = null;
      const res = response();
      await controller.beginEnrollment(req, res);
      assert.equal(res.statusCode, 400);
      assert.equal(res.body?.message, 'Password confirmation failed.');
      assert.equal(user.authenticate.mock.calls.length > 0, false);
    });

    it('rejects a missing stored account', async () => {
      stubMethod(User, 'findById').mockReturnValue(query(null));
      const res = response();
      await controller.beginEnrollment(request(), res);
      assert.equal(res.statusCode, 400);
    });

    it('rejects an MFA account already enrolled', async () => {
      const { user } = member({ mfaEnabled: true });
      stubMethod(User, 'findById').mockReturnValue(query(user));
      const res = response();
      await controller.beginEnrollment(request(user), res);
      assert.equal(res.statusCode, 409);
    });

    it('returns the staged authenticator setup', async () => {
      const { user } = member();
      stubMethod(User, 'findById').mockReturnValue(query(user));
      const setup = {
        provisioningUri: 'otpauth://totp/Trustroots:fictional-member',
        expires: new Date('2026-01-01T12:00:00Z'),
      };
      stubMethod(mfaService, 'stageEnrollment').mockResolvedValue(setup);
      const res = response();
      await controller.beginEnrollment(request(user), res);
      assert.deepEqual(res.body, setup);
    });

    it('returns unavailable when setup fails', async () => {
      const { user } = member();
      stubMethod(User, 'findById').mockReturnValue(query(user));
      stubMethod(mfaService, 'stageEnrollment').mockRejectedValue(
        new Error('failed'),
      );
      const res = response();
      await controller.beginEnrollment(request(user), res);
      assert.equal(res.statusCode, 503);
    });
  });

  describe('verifyEnrollment', () => {
    it('requires a signed-in member', async () => {
      const res = response();
      await controller.verifyEnrollment(request(null), res);
      assert.equal(res.statusCode, 403);
    });

    it('rejects an expired or invalid enrolment code', async () => {
      const { user } = member();
      stubMethod(mfaService, 'activateEnrollment').mockResolvedValue(null);
      const res = response();
      await controller.verifyEnrollment(request(user), res);
      assert.equal(res.statusCode, 400);
    });

    it('activates MFA and refreshes the verified session', async () => {
      const { user } = member();
      const activatedUser: MemberFixture = { ...user, $locals: {} };
      stubMethod(mfaService, 'activateEnrollment').mockResolvedValue({
        user: activatedUser,
        codes: ['RECOVERYCODE1234'],
      });
      stubMethod(profileHandler, 'sanitizeOwnProfile').mockReturnValue({
        id: 'safe',
      });
      let loggedIn: MemberFixture | undefined;
      const req = request(user);
      req.login = (value, callback) => {
        loggedIn = value;
        callback(null);
      };
      const res = response();
      await controller.verifyEnrollment(req, res);
      assert.equal(loggedIn, activatedUser);
      assert.equal(activatedUser.$locals.mfaVerified, true);
      assert.deepEqual(res.body, {
        enabled: true,
        recoveryCodes: ['RECOVERYCODE1234'],
        user: { id: 'safe' },
      });
    });

    it('reports failure to update the authenticated session', async () => {
      const { user } = member();
      stubMethod(mfaService, 'activateEnrollment').mockResolvedValue({
        user: { ...user, $locals: {} },
        codes: [],
      });
      const req = request(user);
      req.login = (_value, callback) => callback(new Error('session failed'));
      const res = response();
      await controller.verifyEnrollment(req, res);
      assert.equal(res.statusCode, 503);
      assert.equal(res.body?.message, 'Could not update the sign-in session.');
    });

    it('returns unavailable when activation fails', async () => {
      const { user } = member();
      stubMethod(mfaService, 'activateEnrollment').mockRejectedValue(
        new Error('failed'),
      );
      const res = response();
      await controller.verifyEnrollment(request(user), res);
      assert.equal(res.statusCode, 503);
    });
  });

  describe('settings', () => {
    it('requires a signed-in member', async () => {
      const res = response();
      await controller.settings(request(null), res);
      assert.equal(res.statusCode, 403);
    });

    it('explains why authenticator setup is unavailable when the site key is missing', async () => {
      overrideProperty(config, 'mfaEncryptionKey', '');
      const res = response();
      await controller.settings(request(), res);
      assert.equal(res.statusCode, 503);
      assert.match(
        res.body?.message ?? '',
        /site has no valid MFA encryption key/,
      );
    });

    it('returns enabled state and remaining recovery codes', async () => {
      const storedUser = {
        mfaEnabled: true,
        mfaRecoveryCodeHashes: ['a', 'b'],
      };
      const findQuery = {
        select: vi.fn().mockReturnThis(),
        exec: vi.fn().mockResolvedValue(storedUser),
      };
      stubMethod(User, 'findById').mockReturnValue(findQuery);
      const res = response();
      await controller.settings(request(), res);
      assert.equal(findQuery.select.mock.calls[0][0], '+mfaRecoveryCodeHashes');
      assert.deepEqual(res.body, { enabled: true, recoveryCodesRemaining: 2 });
    });

    it('returns disabled state when the account has been deleted or has no codes', async () => {
      stubMethod(User, 'findById').mockReturnValue({
        select: () => ({ exec: async () => ({ mfaEnabled: false }) }),
      });
      const res = response();
      await controller.settings(request(), res);
      assert.deepEqual(res.body, { enabled: false, recoveryCodesRemaining: 0 });
      User.findById.mockRestore();
      stubMethod(User, 'findById').mockReturnValue({
        select: () => ({ exec: async () => null }),
      });
      await controller.settings(request(), res);
      assert.equal(res.statusCode, 404);
    });

    it('returns unavailable when settings cannot be loaded', async () => {
      stubMethod(User, 'findById').mockThrow(new Error('database failed'));
      const res = response();
      await controller.settings(request(), res);
      assert.equal(res.statusCode, 503);
    });
  });

  for (const action of ['regenerateRecoveryCodes', 'disable'] as const) {
    it(`checks the current role before consuming a code for ${action}`, async () => {
      const { user } = member({ mfaEnabled: true });
      const stored = { ...user, roles: ['user'] };
      stubMethod(User, 'findById').mockReturnValue(query(stored));
      const verify = stubMethod(mfaService, 'verifyAndConsume');
      const res = response();
      await controller[action](request(user), res);
      assert.equal(res.statusCode, 403);
      assert.equal(verify.mock.calls.length, 0);
    });
  }

  describe('regenerateRecoveryCodes', () => {
    it('requires a signed-in member and password confirmation', async () => {
      const res = response();
      await controller.regenerateRecoveryCodes(request(null), res);
      assert.equal(res.statusCode, 403);
    });

    it('requires MFA to be enabled', async () => {
      const { user } = member();
      stubMethod(User, 'findById').mockReturnValue(query(user));
      const res = response();
      await controller.regenerateRecoveryCodes(request(user), res);
      assert.equal(res.statusCode, 409);
    });

    it('rejects an invalid verification code', async () => {
      const { user } = member({ mfaEnabled: true });
      stubMethod(User, 'findById').mockReturnValue(query(user));
      stubMethod(mfaService, 'verifyAndConsume').mockResolvedValue(null);
      const res = response();
      await controller.regenerateRecoveryCodes(request(user), res);
      assert.equal(res.statusCode, 400);
    });

    it('stores hashed recovery codes and returns their one-time display', async () => {
      const { user } = member({ mfaEnabled: true });
      stubMethod(User, 'findById').mockReturnValue(query(user));
      stubMethod(mfaService, 'verifyAndConsume').mockResolvedValue({
        user,
        recovery: false,
        secret: 'ciphertext',
      });
      stubMethod(mfaService, 'createRecoveryCodes').mockReturnValue([
        'ABCDEF0123456789',
      ]);
      stubMethod(mfaService, 'hashRecoveryCode').mockReturnValue('hashed-code');
      const updateQuery = {
        exec: vi.fn().mockResolvedValue({ ...user, $locals: {} }),
      };
      const update = stubMethod(User, 'findOneAndUpdate').mockReturnValue(
        updateQuery,
      );
      const res = response();
      await controller.regenerateRecoveryCodes(request(user), res);
      assert.equal(update.mock.calls[0][0].mfaSecretEncrypted, 'ciphertext');
      assert.deepEqual(update.mock.calls[0][1].$set.mfaRecoveryCodeHashes, [
        'hashed-code',
      ]);
      assert.deepEqual(res.body, { recoveryCodes: ['ABCDEF0123456789'] });
    });

    it('records when a recovery code is used to regenerate the code set', async () => {
      const { user } = member({
        _id: new mongoose.Types.ObjectId(),
        mfaEnabled: true,
      });
      stubMethod(User, 'findById').mockReturnValue(query(user));
      stubMethod(mfaService, 'verifyAndConsume').mockResolvedValue({
        user,
        recovery: true,
        secret: 'ciphertext',
      });
      stubMethod(mfaService, 'createRecoveryCodes').mockReturnValue([]);
      stubMethod(User, 'findOneAndUpdate').mockReturnValue(
        query({ ...user, $locals: {} }),
      );
      const res = response();
      await controller.regenerateRecoveryCodes(request(user), res);
      assert.equal(res.statusCode, 200);
      assert.equal(
        await AccountActivity.countDocuments({
          user: user._id,
          eventType: 'recovery_code_used',
        }),
        1,
      );
    });

    it('rejects a stale recovery-code update', async () => {
      const { user } = member({ mfaEnabled: true });
      stubMethod(User, 'findById').mockReturnValue(query(user));
      stubMethod(mfaService, 'verifyAndConsume').mockResolvedValue({
        user,
        recovery: false,
        secret: 'ciphertext',
      });
      stubMethod(mfaService, 'createRecoveryCodes').mockReturnValue([]);
      stubMethod(User, 'findOneAndUpdate').mockReturnValue(query(null));
      const res = response();
      await controller.regenerateRecoveryCodes(request(user), res);
      assert.equal(res.statusCode, 409);
    });

    it('reports session refresh failures after recovery-code regeneration', async () => {
      const { user } = member({ mfaEnabled: true });
      stubMethod(User, 'findById').mockReturnValue(query(user));
      stubMethod(mfaService, 'verifyAndConsume').mockResolvedValue({
        user,
        recovery: false,
        secret: 'ciphertext',
      });
      stubMethod(mfaService, 'createRecoveryCodes').mockReturnValue([]);
      stubMethod(User, 'findOneAndUpdate').mockReturnValue(
        query({ ...user, $locals: {} }),
      );
      const req = request(user);
      req.login = (_value, callback) => callback(new Error('session failed'));
      const res = response();
      await controller.regenerateRecoveryCodes(req, res);
      assert.equal(res.statusCode, 503);
    });

    it('returns unavailable when recovery-code regeneration fails', async () => {
      const { user } = member({ mfaEnabled: true });
      stubMethod(User, 'findById').mockThrow(new Error('database failed'));
      const res = response();
      await controller.regenerateRecoveryCodes(request(user), res);
      assert.equal(res.statusCode, 503);
    });
  });

  describe('disable', () => {
    it('requires a signed-in member and password confirmation', async () => {
      const res = response();
      await controller.disable(request(null), res);
      assert.equal(res.statusCode, 403);
    });

    it('requires MFA to be enabled', async () => {
      const { user } = member();
      stubMethod(User, 'findById').mockReturnValue(query(user));
      const res = response();
      await controller.disable(request(user), res);
      assert.equal(res.statusCode, 409);
    });

    it('rejects an invalid verification code', async () => {
      const { user } = member({ mfaEnabled: true });
      stubMethod(User, 'findById').mockReturnValue(query(user));
      stubMethod(mfaService, 'verifyAndConsume').mockResolvedValue(null);
      const res = response();
      await controller.disable(request(user), res);
      assert.equal(res.statusCode, 400);
    });

    it('rejects a stale removal', async () => {
      const { user } = member({ mfaEnabled: true });
      stubMethod(User, 'findById').mockReturnValue(query(user));
      stubMethod(mfaService, 'verifyAndConsume').mockResolvedValue({
        user,
        recovery: false,
        secret: 'ciphertext',
      });
      stubMethod(mfaService, 'removeMfa').mockResolvedValue(null);
      const res = response();
      await controller.disable(request(user), res);
      assert.equal(res.statusCode, 409);
    });

    it('logs the member out after removing MFA', async () => {
      const { user } = member({ mfaEnabled: true });
      stubMethod(User, 'findById').mockReturnValue(query(user));
      stubMethod(mfaService, 'verifyAndConsume').mockResolvedValue({
        user,
        recovery: false,
        secret: 'ciphertext',
      });
      stubMethod(mfaService, 'removeMfa').mockResolvedValue(user);
      let loggedOut = false;
      const req = request(user);
      req.logout = callback => {
        loggedOut = true;
        callback(null);
      };
      const res = response();
      await controller.disable(req, res);
      assert.equal(loggedOut, true);
      assert.deepEqual(res.body, { enabled: false });
    });

    it('records when a recovery code is used to disable MFA', async () => {
      const { user } = member({
        _id: new mongoose.Types.ObjectId(),
        mfaEnabled: true,
      });
      stubMethod(User, 'findById').mockReturnValue(query(user));
      stubMethod(mfaService, 'verifyAndConsume').mockResolvedValue({
        user,
        recovery: true,
        secret: 'ciphertext',
      });
      stubMethod(mfaService, 'removeMfa').mockResolvedValue(user);
      const res = response();
      await controller.disable(request(user), res);
      assert.equal(res.statusCode, 200);
      assert.equal(
        await AccountActivity.countDocuments({
          user: user._id,
          eventType: 'recovery_code_used',
        }),
        1,
      );
    });

    it('reports logout errors and removal failures', async () => {
      const { user } = member({ mfaEnabled: true });
      stubMethod(User, 'findById').mockReturnValue(query(user));
      stubMethod(mfaService, 'verifyAndConsume').mockResolvedValue({
        user,
        recovery: false,
        secret: 'ciphertext',
      });
      stubMethod(mfaService, 'removeMfa').mockResolvedValue(user);
      const req = request(user);
      req.logout = callback => callback(new Error('logout failed'));
      const res = response();
      await controller.disable(req, res);
      assert.equal(res.statusCode, 503);

      restoreMocks();
      stubMethod(User, 'findById').mockThrow(new Error('database failed'));
      const failedRes = response();
      await controller.disable(request(user), failedRes);
      assert.equal(failedRes.statusCode, 503);
    });
  });
});
