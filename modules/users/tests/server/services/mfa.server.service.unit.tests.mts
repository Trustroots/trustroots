import { expect, vi } from 'vitest';
import {
  stubMethod,
  restoreMocks,
  overrideProperty,
} from '../../../../../testutils/server/mocks.mts';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';
import config from '../../../../../config/config.mts';

const require = createRequire(import.meta.url);
await import('../../../server/models/user.server.model.mts');
const mfaService =
  await import('../../../server/services/mfa.server.service.mts');
const User = require('mongoose').model('User');

describe('Service: authenticator MFA', function () {
  afterEach(function () {
    restoreMocks();
  });

  it('requires a configured MFA encryption key', function () {
    overrideProperty(config, 'mfaEncryptionKey', '');
    expect(() => mfaService.encryptSecret('JBSWY3DPEHPK3PXP')).toThrow(
      /^MFA_ENCRYPTION_KEY is required\.$/,
    );
  });

  it('rejects encryption keys that are not 32 bytes', function () {
    overrideProperty(config, 'mfaEncryptionKey', 'c2hvcnQ=');
    expect(() => mfaService.encryptSecret('JBSWY3DPEHPK3PXP')).toThrow(
      /^MFA_ENCRYPTION_KEY must be a base64-encoded 32-byte key\.$/,
    );
  });

  it('rejects non-canonical base64 encryption keys', function () {
    overrideProperty(config, 'mfaEncryptionKey', 'A'.repeat(43));
    expect(() => mfaService.encryptSecret('JBSWY3DPEHPK3PXP')).toThrow(
      /^MFA_ENCRYPTION_KEY must be a base64-encoded 32-byte key\.$/,
    );
  });

  it('encrypts TOTP secrets with authenticated encryption', function () {
    const encrypted = mfaService.encryptSecret('JBSWY3DPEHPK3PXP');
    expect(encrypted).not.toBe('JBSWY3DPEHPK3PXP');
    expect(mfaService.decryptSecret(encrypted)).toBe('JBSWY3DPEHPK3PXP');
  });

  it('rejects a modified encrypted authenticator secret', function () {
    const encrypted = mfaService.encryptSecret('JBSWY3DPEHPK3PXP');
    const [iv, tag, ciphertext] = encrypted.split('.');
    const modified = `${iv}.${tag.startsWith('A') ? 'B' : 'A'}${tag.slice(
      1,
    )}.${ciphertext}`;

    expect(() => mfaService.decryptSecret(modified)).toThrow();
  });

  it('rejects missing encrypted values and malformed base32 secrets', function () {
    expect(() => mfaService.decryptSecret(null)).toThrow(
      /^Invalid encrypted authenticator secret\.$/,
    );
    expect(() => mfaService.matchingCounter('!', '123456', 59000)).toThrow(
      /^Invalid authenticator secret\.$/,
    );
  });

  it('normalises an empty recovery-code input', function () {
    expect(mfaService.hashRecoveryCode(null)).toHaveLength(64);
  });

  it('binds recovery-code digests to the MFA encryption key', function () {
    const code = 'A1B2C3D4E5F60718';
    const digest = mfaService.hashRecoveryCode(code);
    expect(digest).toHaveLength(64);
    expect(digest).not.toBe(
      crypto.createHash('sha256').update(code).digest('hex'),
    );
    overrideProperty(config, 'mfaEncryptionKey', '');
    expect(() => mfaService.hashRecoveryCode(code)).toThrow(
      /MFA_ENCRYPTION_KEY/,
    );
  });

  it('encodes staged secrets with non-byte-aligned base32 values', async function () {
    stubMethod(User, 'updateOne').mockReturnValue({ exec: async () => ({}) });
    overrideProperty(crypto, 'randomBytes', (size: number) =>
      Buffer.alloc(size === 20 ? 1 : size, 1),
    );

    const setup = await mfaService.stageEnrollment('fictional-user', 'member');

    expect(setup.provisioningUri).toContain('secret=AE&');
  });

  it('matches a six-digit TOTP within the allowed time window', function () {
    // RFC 6238 test secret with the six-digit truncation at timestamp 59.
    assert.equal(
      mfaService.matchingCounter(
        'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ',
        '287082',
        59000,
      ),
      1,
    );
  });

  it('rejects malformed and incorrect TOTP values', function () {
    expect(
      mfaService.matchingCounter(
        'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ',
        'bad-code',
        59000,
      ),
    ).toBe(null);
    expect(
      mfaService.matchingCounter(
        'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ',
        '111111',
        59000,
      ),
    ).toBe(null);
    expect(
      mfaService.matchingCounter(
        'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ',
        'bad-code',
      ),
    ).toBe(null);
  });

  it('verifies TOTP and recovery attempts without an expected auth version', async function () {
    const secret = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';
    const storedUser = {
      _id: 'fictional-user',
      mfaEnabled: true,
      mfaSecretEncrypted: mfaService.encryptSecret(secret),
      mfaRecoveryCodeHashes: [],
      authVersion: 0,
    };
    const findQuery = {
      select: vi.fn().mockReturnThis(),
      exec: vi.fn().mockResolvedValue(storedUser),
    };
    stubMethod(User, 'findById').mockReturnValue(findQuery);
    const updateQuery = { exec: vi.fn().mockResolvedValue(null) };
    stubMethod(User, 'findOneAndUpdate').mockReturnValue(updateQuery);

    expect(
      await mfaService.verifyAndConsume('fictional-user', '287082', 59000),
    ).toBe(null);
    expect(
      await mfaService.verifyAndConsume('fictional-user', 'ABCDEF0123456789'),
    ).toBe(null);
    expect(await mfaService.verifyAndConsume('fictional-user', null)).toBe(
      null,
    );
    expect(User.findOneAndUpdate).toHaveBeenCalledTimes(2);
    expect(User.findOneAndUpdate.mock.calls[0][0]).not.toHaveProperty(
      'authVersion',
    );
    expect(User.findOneAndUpdate.mock.calls[1][0]).not.toHaveProperty(
      'authVersion',
    );
  });

  it('identifies and expires pre-authentication challenges', function () {
    const challenge = mfaService.createChallenge({
      _id: 'fictional-user-id',
      authVersion: 3,
    });
    expect(mfaService.challengeIsValid(challenge)).toBe(true);
    expect(
      mfaService.createChallenge({ _id: 'legacy-fictional-user-id' })
        .authVersion,
    ).toBe(0);
    expect(
      mfaService.challengeIsValid({ ...challenge, expiresAt: Date.now() - 1 }),
    ).toBe(false);
  });

  it('creates recovery codes that survive display normalisation', function () {
    const codes = mfaService.createRecoveryCodes();
    expect(codes).toHaveLength(10);
    codes.forEach(code => {
      expect(code).toMatch(/^[A-F0-9]{16}$/u);
      const groups = code.match(/.{1,4}/gu);
      assert.ok(groups);
      expect(mfaService.hashRecoveryCode(code)).toBe(
        mfaService.hashRecoveryCode(groups.join('-')),
      );
    });
  });
});
