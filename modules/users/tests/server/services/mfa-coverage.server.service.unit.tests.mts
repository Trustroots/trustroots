import { expect, vi } from 'vitest';
import { stubMethod } from '../../../../../testutils/server/mocks.mts';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const mongoose = require('mongoose');

await import('../../../server/models/user.server.model.mts');
await import('../../../server/models/member-passkey.server.model.mts');
await import('../../../server/models/passkey-ceremony.server.model.mts');
const mfaService =
  await import('../../../server/services/mfa.server.service.mts');
const User = mongoose.model('User');
const MemberPasskey = mongoose.model('MemberPasskey');
const PasskeyCeremony = mongoose.model('PasskeyCeremony');

const RFC_TOTP_SECRET = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';
const RFC_TOTP_CODE = '287082';
const TEST_TIME = 59000;

function queryReturning<T>(result: T) {
  return {
    select() {
      return this;
    },
    exec: async () => result,
  };
}

describe('Service: authenticator MFA security branches', function () {
  afterEach(() => vi.restoreAllMocks());

  describe('stageEnrollment', function () {
    it('stores an encrypted secret with a bounded expiry and reset counter', async function () {
      const update = stubMethod(User, 'updateOne').mockReturnValue({
        exec: async () => ({ acknowledged: true }),
      });
      const before = Date.now();

      const result = await mfaService.stageEnrollment(
        'fictional-user-id',
        'sample_member',
      );

      const [selector, changes] = update.mock.calls[0];
      expect(selector).toEqual({ _id: 'fictional-user-id' });
      expect(changes.$set.mfaPendingLastTotpCounter).toBe(-1);
      const secret = result.provisioningUri.match(/secret=([^&]+)/u);
      assert.ok(secret);
      const provisioningSecret = decodeURIComponent(secret[1]);
      expect(changes.$set.mfaPendingSecretEncrypted).not.toBe(
        provisioningSecret,
      );
      expect(result.expires.getTime()).toBeGreaterThanOrEqual(
        before + 10 * 60 * 1000,
      );
      expect(result.expires.getTime()).toBeLessThanOrEqual(
        Date.now() + 10 * 60 * 1000,
      );
      expect(
        result.provisioningUri.startsWith(
          'otpauth://totp/Trustroots%3Asample_member?',
        ),
      ).toBe(true);
      expect(
        mfaService.decryptSecret(changes.$set.mfaPendingSecretEncrypted),
      ).toBe(provisioningSecret);
    });
  });

  describe('activateEnrollment', function () {
    it('rejects missing and expired pending secrets', async function () {
      const findById = stubMethod(User, 'findById');
      findById.mockReturnValueOnce(queryReturning(null));
      findById.mockReturnValueOnce(
        queryReturning({
          mfaPendingSecretEncrypted: mfaService.encryptSecret(RFC_TOTP_SECRET),
          mfaPendingSecretExpires: new Date(TEST_TIME),
        }),
      );
      const update = stubMethod(User, 'findOneAndUpdate');

      expect(
        await mfaService.activateEnrollment(
          'fictional-user-id',
          RFC_TOTP_CODE,
          TEST_TIME,
        ),
      ).toBe(null);
      expect(
        await mfaService.activateEnrollment(
          'fictional-user-id',
          RFC_TOTP_CODE,
          TEST_TIME,
        ),
      ).toBe(null);
      expect(update).not.toHaveBeenCalled();
    });

    it('atomically activates only the pending secret and unused TOTP counter', async function () {
      stubMethod(Date, 'now').mockReturnValue(TEST_TIME);
      const encrypted = mfaService.encryptSecret(RFC_TOTP_SECRET);
      stubMethod(User, 'findById').mockReturnValue(
        queryReturning({
          mfaPendingSecretEncrypted: encrypted,
          mfaPendingSecretExpires: new Date(TEST_TIME + 1),
        }),
      );
      const activated = { _id: 'fictional-user-id', mfaEnabled: true };
      const update = stubMethod(User, 'findOneAndUpdate').mockReturnValue(
        queryReturning(activated),
      );

      const result = await mfaService.activateEnrollment(
        'fictional-user-id',
        RFC_TOTP_CODE,
      );

      const [selector, changes, options] = update.mock.calls[0];
      expect(selector.mfaPendingSecretEncrypted).toBe(encrypted);
      expect(selector.mfaPendingSecretExpires.$gt.getTime()).toBe(TEST_TIME);
      expect(selector.mfaPendingLastTotpCounter.$lt).toBe(1);
      expect(selector.mfaEnabled.$ne).toBe(true);
      expect(changes.$set.mfaSecretEncrypted).toBe(encrypted);
      expect(changes.$set.mfaLastTotpCounter).toBe(1);
      expect(changes.$set.mfaRecoveryCodeHashes).toHaveLength(10);
      expect(changes.$unset.mfaPendingSecretEncrypted).toBe(1);
      expect(changes.$inc.authVersion).toBe(1);
      expect(options.new).toBe(true);
      assert.ok(result);
      expect(result.user).toBe(activated);
      expect(result.codes).toHaveLength(10);
      result.codes.forEach(code => expect(code).toMatch(/^[A-F0-9]{16}$/u));
    });

    it('rejects invalid TOTP without attempting activation', async function () {
      stubMethod(User, 'findById').mockReturnValue(
        queryReturning({
          mfaPendingSecretEncrypted: mfaService.encryptSecret(RFC_TOTP_SECRET),
          mfaPendingSecretExpires: new Date(TEST_TIME + 1),
        }),
      );
      const update = stubMethod(User, 'findOneAndUpdate');

      expect(
        await mfaService.activateEnrollment(
          'fictional-user-id',
          '123',
          TEST_TIME,
        ),
      ).toBe(null);
      expect(update).not.toHaveBeenCalled();
    });

    it('rejects concurrent activation after the pending secret changes', async function () {
      stubMethod(User, 'findById').mockReturnValue(
        queryReturning({
          mfaPendingSecretEncrypted: mfaService.encryptSecret(RFC_TOTP_SECRET),
          mfaPendingSecretExpires: new Date(TEST_TIME + 1),
        }),
      );
      stubMethod(User, 'findOneAndUpdate').mockReturnValue(
        queryReturning(null),
      );

      expect(
        await mfaService.activateEnrollment(
          'fictional-user-id',
          RFC_TOTP_CODE,
          TEST_TIME,
        ),
      ).toBe(null);
    });
  });

  describe('verifyAndConsume', function () {
    it('rejects users without an active MFA secret and stale auth versions', async function () {
      const findById = stubMethod(User, 'findById');
      findById.mockReturnValueOnce(queryReturning({ mfaEnabled: false }));
      findById.mockReturnValueOnce(
        queryReturning({
          mfaEnabled: true,
          mfaSecretEncrypted: mfaService.encryptSecret(RFC_TOTP_SECRET),
          authVersion: 5,
        }),
      );
      const update = stubMethod(User, 'findOneAndUpdate');

      expect(
        await mfaService.verifyAndConsume(
          'fictional-user-id',
          RFC_TOTP_CODE,
          TEST_TIME,
          5,
        ),
      ).toBe(null);
      expect(
        await mfaService.verifyAndConsume(
          'fictional-user-id',
          RFC_TOTP_CODE,
          TEST_TIME,
          4,
        ),
      ).toBe(null);
      expect(update).not.toHaveBeenCalled();
    });

    it('consumes a valid TOTP with a CAS on secret, role, auth version, and counter', async function () {
      const encrypted = mfaService.encryptSecret(RFC_TOTP_SECRET);
      stubMethod(User, 'findById').mockReturnValue(
        queryReturning({
          mfaEnabled: true,
          mfaSecretEncrypted: encrypted,
          authVersion: 8,
        }),
      );
      const updated = { _id: 'fictional-user-id' };
      const update = stubMethod(User, 'findOneAndUpdate').mockReturnValue(
        queryReturning(updated),
      );

      const result = await mfaService.verifyAndConsume(
        'fictional-user-id',
        RFC_TOTP_CODE,
        TEST_TIME,
        8,
      );

      const [selector, changes] = update.mock.calls[0];
      expect(selector.mfaSecretEncrypted).toBe(encrypted);
      expect(selector.roles.$nin).toContain('suspended');
      expect(selector.authVersion).toBe(8);
      expect(selector.mfaLastTotpCounter.$lt).toBe(1);
      expect(changes.$set.mfaLastTotpCounter).toBe(1);
      assert.deepEqual(result, {
        user: updated,
        recovery: false,
        secret: encrypted,
      });
    });

    it('uses a zero expected auth version for legacy accounts without one stored', async function () {
      const encrypted = mfaService.encryptSecret(RFC_TOTP_SECRET);
      stubMethod(User, 'findById').mockReturnValue(
        queryReturning({
          mfaEnabled: true,
          mfaSecretEncrypted: encrypted,
        }),
      );
      const updated = { _id: 'fictional-user-id' };
      const update = stubMethod(User, 'findOneAndUpdate').mockReturnValue(
        queryReturning(updated),
      );

      const result = await mfaService.verifyAndConsume(
        'fictional-user-id',
        RFC_TOTP_CODE,
        TEST_TIME,
        0,
      );

      expect(update.mock.calls[0][0].authVersion).toBe(0);
      assert.deepEqual(result, {
        user: updated,
        recovery: false,
        secret: encrypted,
      });
    });

    it('rejects suspended users and replayed counters when the atomic consume fails', async function () {
      const encrypted = mfaService.encryptSecret(RFC_TOTP_SECRET);
      stubMethod(User, 'findById').mockReturnValue(
        queryReturning({
          mfaEnabled: true,
          mfaSecretEncrypted: encrypted,
          authVersion: 2,
        }),
      );
      const update = stubMethod(User, 'findOneAndUpdate').mockReturnValue(
        queryReturning(null),
      );

      expect(
        await mfaService.verifyAndConsume(
          'fictional-user-id',
          RFC_TOTP_CODE,
          TEST_TIME,
          2,
        ),
      ).toBe(null);
      expect(update.mock.calls[0][0].roles.$nin).toContain('suspended');
      expect(update.mock.calls[0][0].mfaLastTotpCounter.$lt).toBe(1);
    });

    it('rejects malformed recovery codes without querying for consumption', async function () {
      stubMethod(User, 'findById').mockReturnValue(
        queryReturning({
          mfaEnabled: true,
          mfaSecretEncrypted: mfaService.encryptSecret(RFC_TOTP_SECRET),
          authVersion: 2,
        }),
      );
      const update = stubMethod(User, 'findOneAndUpdate');

      expect(
        await mfaService.verifyAndConsume(
          'fictional-user-id',
          'not-a-code',
          TEST_TIME,
          2,
        ),
      ).toBe(null);
      expect(update).not.toHaveBeenCalled();
    });

    it('consumes a recovery code once using its normalised hash and CAS predicates', async function () {
      const encrypted = mfaService.encryptSecret(RFC_TOTP_SECRET);
      const recoveryCode = '1234abcd5678ef90';
      stubMethod(User, 'findById').mockReturnValue(
        queryReturning({
          mfaEnabled: true,
          mfaSecretEncrypted: encrypted,
          authVersion: 6,
        }),
      );
      const updated = { _id: 'fictional-user-id' };
      const update = stubMethod(User, 'findOneAndUpdate').mockReturnValue(
        queryReturning(updated),
      );

      const result = await mfaService.verifyAndConsume(
        'fictional-user-id',
        '1234-ABCD-5678-EF90',
        TEST_TIME,
        6,
      );

      const [selector, changes] = update.mock.calls[0];
      expect(selector.mfaSecretEncrypted).toBe(encrypted);
      expect(selector.mfaRecoveryCodeHashes).toBe(
        mfaService.hashRecoveryCode(recoveryCode),
      );
      expect(selector.roles.$nin).toContain('suspended');
      expect(selector.authVersion).toBe(6);
      expect(changes.$pull.mfaRecoveryCodeHashes).toBe(
        mfaService.hashRecoveryCode(recoveryCode),
      );
      assert.deepEqual(result, {
        user: updated,
        recovery: true,
        secret: encrypted,
      });
    });

    it('rejects a recovery code if its hash was already consumed', async function () {
      stubMethod(User, 'findById').mockReturnValue(
        queryReturning({
          mfaEnabled: true,
          mfaSecretEncrypted: mfaService.encryptSecret(RFC_TOTP_SECRET),
          authVersion: 6,
        }),
      );
      stubMethod(User, 'findOneAndUpdate').mockReturnValue(
        queryReturning(null),
      );

      expect(
        await mfaService.verifyAndConsume(
          'fictional-user-id',
          '1234ABCD5678EF90',
          TEST_TIME,
          6,
        ),
      ).toBe(null);
    });

    it('rejects malformed encrypted secrets instead of authenticating', async function () {
      stubMethod(User, 'findById').mockReturnValue(
        queryReturning({
          mfaEnabled: true,
          mfaSecretEncrypted: 'not-an-encrypted-secret',
          authVersion: 6,
        }),
      );

      await expect(
        mfaService.verifyAndConsume(
          'fictional-user-id',
          RFC_TOTP_CODE,
          TEST_TIME,
          6,
        ),
      ).rejects.toBeDefined();
    });
  });

  describe('removeMfa', function () {
    it('requires the captured secret and disables MFA with an exact-secret CAS', async function () {
      const update = stubMethod(User, 'findOneAndUpdate').mockReturnValue(
        queryReturning({ _id: 'fictional-user-id', mfaEnabled: false }),
      );
      const deletePasskeys = stubMethod(
        MemberPasskey,
        'deleteMany',
      ).mockResolvedValue({ deletedCount: 1 });
      const deleteCeremonies = stubMethod(
        PasskeyCeremony,
        'deleteMany',
      ).mockResolvedValue({ deletedCount: 0 });

      expect(await mfaService.removeMfa('fictional-user-id', undefined)).toBe(
        null,
      );
      expect(update).not.toHaveBeenCalled();

      const encrypted = mfaService.encryptSecret(RFC_TOTP_SECRET);
      const result = await mfaService.removeMfa('fictional-user-id', encrypted);
      const [selector, changes] = update.mock.calls[0];
      expect(selector).toEqual({
        _id: 'fictional-user-id',
        mfaEnabled: true,
        mfaSecretEncrypted: encrypted,
      });
      expect(changes.$set.mfaEnabled).toBe(false);
      expect(changes.$set.mfaRecoveryCodeHashes).toEqual([]);
      expect(changes.$unset.mfaSecretEncrypted).toBe(1);
      expect(changes.$inc.authVersion).toBe(1);
      assert.equal(result?.mfaEnabled, false);
      expect(deletePasskeys).toHaveBeenCalledExactlyOnceWith({
        user: 'fictional-user-id',
      });
      expect(deleteCeremonies).toHaveBeenCalledExactlyOnceWith({
        user: 'fictional-user-id',
      });
    });

    it('returns null when the secret changed before the atomic disable', async function () {
      stubMethod(User, 'findOneAndUpdate').mockReturnValue(
        queryReturning(null),
      );
      const deletePasskeys = stubMethod(MemberPasskey, 'deleteMany');

      expect(
        await mfaService.removeMfa(
          'fictional-user-id',
          mfaService.encryptSecret(RFC_TOTP_SECRET),
        ),
      ).toBe(null);
      expect(deletePasskeys).not.toHaveBeenCalled();
    });
  });

  it('recognises privileged roles without treating ordinary or suspended roles as privileged', function () {
    expect(mfaService.isPrivileged({ roles: ['user', 'admin'] })).toBe(true);
    expect(mfaService.isPrivileged({ roles: ['user', 'moderator'] })).toBe(
      false,
    );
    expect(mfaService.isPrivileged({ roles: ['user', 'welcome-team'] })).toBe(
      false,
    );
    expect(mfaService.isPrivileged({ roles: ['user', 'suspended'] })).toBe(
      false,
    );
    expect(mfaService.isPrivileged(null)).toBe(false);
  });
});
