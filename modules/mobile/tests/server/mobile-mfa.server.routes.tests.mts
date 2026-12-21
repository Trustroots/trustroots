import { vi } from 'vitest';
import { stubMethod } from '../../../../testutils/server/mocks.mts';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { createRequire } from 'node:module';
import mongoose from 'mongoose';
import request from 'supertest';
import config from '../../../../config/config.mts';
import express from '../../../../config/lib/express.mts';
import { clearDatabase } from '../../../../testutils/server/data.server.testutil.mts';
import mfa from '../../../users/server/services/mfa.server.service.mts';
import type { MobileMfaController } from '../../server/controllers/mobile-mfa.server.controller.cts';
import type { MobileSessionService } from '../../server/services/mobile-session.server.service.cts';

const require = createRequire(import.meta.url);
const mobileMfa: MobileMfaController = require('../../server/controllers/mobile-mfa.server.controller.cts');
const mobileSession: MobileSessionService = require('../../server/services/mobile-session.server.service.cts');

const User = mongoose.model('User');
const Challenge = mongoose.model('MobileMfaChallenge');
const recoveryCode = 'ABCDEF0123456789';
const password = 'fictional multi-word password';

describe('Native mobile MFA', () => {
  let app: Awaited<ReturnType<typeof express.init>>;
  let user: InstanceType<typeof User>;
  const endpoint = '/api/mobile/v0/auth/mfa/';

  before(async () => {
    app = await express.init(mongoose.connection);
  });

  beforeEach(async () => {
    user = await User.create({
      firstName: 'Fictional',
      lastName: 'Member',
      username: 'nativefixture',
      email: 'nativefixture@example.test',
      password,
      public: true,
      roles: ['user', 'admin'],
      mfaEnabled: true,
      mfaSecretEncrypted: mfa.encryptSecret('GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ'),
      mfaRecoveryCodeHashes: [mfa.hashRecoveryCode(recoveryCode)],
    });
  });
  afterEach(() => vi.restoreAllMocks());
  afterEach(clearDatabase);

  async function start(platform = 'ios') {
    return (
      await request(app)
        .post('/api/mobile/v0/auth/signin')
        .send({
          username: user.username,
          password,
          nativeMfaPlatform: platform,
        })
        .expect(409)
    ).body;
  }

  const verifyCode = (challenge: unknown, code: unknown) =>
    request(app)
      .post(endpoint + 'code')
      .send({ challenge, code });

  it('uses the existing code factors and issues a bearer-only session', async () => {
    const { challenge, passkeyAvailable } = await start();
    assert.equal(passkeyAvailable, false);
    await verifyCode(challenge, 'invalid').expect(422);
    const counter = Buffer.alloc(8);
    counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30_000)));
    const hmac = createHmac('sha1', '12345678901234567890')
      .update(counter)
      .digest();
    const totp = String(
      (hmac.readUInt32BE(hmac[19] & 15) & 0x7fffffff) % 1_000_000,
    ).padStart(6, '0');
    await verifyCode(challenge, totp).expect(200);
    await verifyCode(challenge, totp).expect(401);

    const other = await start('android');
    const { body, headers } = await verifyCode(
      other.challenge,
      recoveryCode,
    ).expect(200);
    assert.equal(headers['set-cookie'], undefined);
    assert.equal(
      await mongoose
        .model('AccountActivity')
        .countDocuments({ user: user._id, eventType: 'recovery_code_used' }),
      1,
    );
    await request(app)
      .get('/api/mobile/v0/me')
      .set('Authorization', 'Bearer ' + body.accessToken)
      .expect(200);
  });

  it('rejects malformed, expired and version-stale challenges', async () => {
    await verifyCode('invalid', recoveryCode).expect(401);
    await verifyCode({ invalid: true }, recoveryCode).expect(401);
    await request(app)
      .post(endpoint + 'options')
      .send({})
      .expect(401);
    const first = await start();
    await Challenge.updateOne({}, { $set: { expiresAt: new Date(0) } });
    await verifyCode(first.challenge, recoveryCode).expect(401);
    const second = await start();
    await User.updateOne({ _id: user._id }, { $inc: { authVersion: 1 } });
    await verifyCode(second.challenge, recoveryCode).expect(401);
  });

  it('lets an enrolled member keep using codes after a role change', async () => {
    await User.updateOne({ _id: user._id }, { $set: { roles: ['user'] } });
    const { challenge, passkeyAvailable } = await start();
    assert.equal(passkeyAvailable, false);
    await request(app)
      .post(endpoint + 'options')
      .send({ challenge })
      .expect(422);
    await request(app)
      .post(endpoint + 'passkey')
      .send({ challenge })
      .expect(422);
    await verifyCode(challenge, recoveryCode).expect(200);
  });

  it('bounds guesses per challenge and account', async () => {
    const entry = await start();
    for (let attempt = 0; attempt < 6; attempt++) {
      await verifyCode(entry.challenge, 'wrong').expect(422);
    }
    await verifyCode(entry.challenge, recoveryCode).expect(401);
    const policy = config.targetedRequestLimits.mfaVerify;
    const originalLimit = policy.identityLimit;
    policy.identityLimit = 6;
    try {
      const next = await start();
      await verifyCode(next.challenge, recoveryCode).expect(429);
    } finally {
      policy.identityLimit = originalLimit;
    }
  });

  it('handles absent passkey configuration and missing credentials', async () => {
    const { challenge } = await start();
    await request(app)
      .post(endpoint + 'options')
      .send({ challenge })
      .expect(422);
    const rpId = config.passkeys.rpId;
    config.passkeys.rpId = '';
    try {
      assert.equal((await start()).passkeyAvailable, false);
      await request(app)
        .post(endpoint + 'options')
        .send({ challenge })
        .expect(422);
      await request(app)
        .post(endpoint + 'passkey')
        .send({ challenge })
        .expect(422);
    } finally {
      config.passkeys.rpId = rpId;
    }
  });

  it('rejects a challenge lost before session issuance and propagates save errors', async () => {
    const first = await start();
    const consumeChallenge = stubMethod(
      Challenge,
      'findOneAndDelete',
    ).mockResolvedValue(null);
    await verifyCode(first.challenge, recoveryCode).expect(401);
    consumeChallenge.mockRestore();
    await User.updateOne(
      { _id: user._id },
      { $push: { mfaRecoveryCodeHashes: mfa.hashRecoveryCode(recoveryCode) } },
    );
    const second = await start();
    stubMethod(mobileSession, 'createVerified').mockImplementation(
      (_user, _verified, callback) => {
        callback(new Error('Fixture session storage error'), null);
      },
    );
    await verifyCode(second.challenge, recoveryCode).expect(500);
  });

  it('surfaces passkey storage errors without converting them into invalid factors', async () => {
    const { challenge } = await start();
    stubMethod(mongoose.model('MemberPasskey'), 'find').mockRejectedValue(
      new Error('Fixture key lookup error'),
    );
    await request(app)
      .post(endpoint + 'options')
      .send({ challenge })
      .expect(500);

    stubMethod(
      mongoose.model('PasskeyCeremony'),
      'findOneAndDelete',
    ).mockRejectedValue(
      Object.assign(new Error('Fixture ceremony lookup error'), {
        status: 503,
      }),
    );
    await request(app)
      .post(endpoint + 'passkey')
      .send({ challenge })
      .expect(503);
  });

  it('honours the configured account limiter opt-out', async () => {
    const policy = config.targetedRequestLimits.mfaVerify as {
      identityLimit: number;
      enabled?: boolean;
    };
    const previous = { ...policy };
    try {
      const first = await start();
      policy.identityLimit = 0;
      await verifyCode(first.challenge, 'wrong').expect(422);
      policy.identityLimit = previous.identityLimit;
      policy.enabled = false;
      await verifyCode(first.challenge, recoveryCode).expect(200);
    } finally {
      policy.identityLimit = previous.identityLimit;
      if (previous.enabled === undefined) delete policy.enabled;
      else policy.enabled = previous.enabled;
    }
  });

  it('uses the default authentication version for an older enrolled record', async () => {
    const { challenge } = await mobileMfa.start('ios', {
      _id: user._id,
      roles: ['user'],
    });
    await verifyCode(challenge, recoveryCode).expect(200);
  });
});
