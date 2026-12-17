import { vi, type Mock } from 'vitest';
import { stubMethod } from '../../../../testutils/server/mocks.mts';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import mongoose from 'mongoose';
import request from 'supertest';
import express from '../../../../config/lib/express.mts';
import config from '../../../../config/config.mts';
import * as utils from '../../../../testutils/server/data.server.testutil.mts';
import type { UserRecord } from '../../../../testutils/server/model-contracts.mts';
import service, {
  webauthn,
} from '../../server/services/passkey.server.service.mts';

const User = mongoose.model<
  UserRecord & { mfaEnabled: boolean; authVersion?: number }
>('User');
const Ceremony = mongoose.model<{
  _id: string;
  user: mongoose.Types.ObjectId;
  session: string;
  authVersion: number;
  type: string;
  challenge: string;
  userHandle: string;
  label: string;
  expiresAt: Date;
}>('PasskeyCeremony');
const Key = mongoose.model<{ user: mongoose.Types.ObjectId }>('MemberPasskey');

describe('Passkey database and route integration', function () {
  let app: Awaited<ReturnType<typeof express.init>>;
  let verifyRegistrationResponse: Mock;
  let user: mongoose.HydratedDocument<
    UserRecord & {
      mfaEnabled: boolean;
      authVersion?: number;
    }
  >;
  before(async () => {
    app = await express.init(mongoose.connection);
  });
  beforeEach(async () => {
    user = await User.create({
      firstName: 'Fictional',
      lastName: 'Member',
      username: 'fictionalstaff',
      email: 'fictional-staff@example.test',
      password: 'FictionalPassword123!',
      roles: ['user', 'admin'],
      mfaEnabled: true,
    });
    user.$locals.mfaVerified = true;
  });
  afterEach(() => vi.restoreAllMocks());
  afterEach(utils.clearDatabase);
  function req(sessionID: string = 'fictional-session') {
    return {
      user,
      sessionID,
      params: {},
      body: {
        ceremonyId: 'fictional-ceremony',
        response: { id: 'fictional-key' },
      },
    };
  }
  async function ceremony(): Promise<void> {
    await Ceremony.create({
      _id: 'fictional-ceremony',
      user: user._id,
      session: crypto
        .createHmac('sha256', config.sessionSecret)
        .update('passkey-session:fictional-session')
        .digest('hex'),
      authVersion: 0,
      type: 'registration',
      challenge: 'fictional-challenge',
      userHandle: 'opaque',
      label: 'Laptop',
      expiresAt: new Date(Date.now() + 300000),
    });
    verifyRegistrationResponse = stubMethod(
      webauthn,
      'verifyRegistrationResponse',
    ).mockResolvedValue({
      verified: true,
      registrationInfo: {
        credential: {
          id: 'fictional-key',
          publicKey: new Uint8Array([1, 2]),
          counter: 0,
        },
        credentialDeviceType: 'singleDevice',
        credentialBackedUp: false,
      },
    } as never);
  }
  it('consumes one registration ceremony once under concurrent submissions', async () => {
    await ceremony();
    const results = await Promise.allSettled([
      service.register(req()),
      service.register(req()),
    ]);
    assert.equal(
      results.filter(result => result.status === 'fulfilled').length,
      1,
    );
    assert.equal(await Key.countDocuments({ user: user._id }), 1);
    assert.equal(await Ceremony.countDocuments(), 0);
    await assert.rejects(service.register(req()), /expired/);
  });
  it('does not consume an owner ceremony from another session or changed auth version', async () => {
    await ceremony();
    await assert.rejects(service.register(req('different-session')), /expired/);
    assert.equal(await Ceremony.countDocuments(), 1);
    await User.updateOne({ _id: user._id }, { $inc: { authVersion: 1 } });
    await assert.rejects(service.register(req()), /Sign in again/);
    assert.equal(verifyRegistrationResponse.mock.calls.length, 0);
  });
  it('rejects an expired ceremony without invoking the verifier', async () => {
    await ceremony();
    await Ceremony.updateOne({}, { $set: { expiresAt: new Date(0) } });
    await assert.rejects(service.register(req()), /expired/);
    assert.equal(verifyRegistrationResponse.mock.calls.length, 0);
  });
  it('cleans credentials and outstanding ceremonies when an account is removed', async () => {
    await ceremony();
    await service.register(req());
    await User.findOneAndDelete({ _id: user._id });
    assert.equal(await Key.countDocuments({ user: user._id }), 0);
    assert.equal(await Ceremony.countDocuments({ user: user._id }), 0);
    await User.findOneAndDelete({ _id: user._id });
  });
  it('binds mobile passkey verification to the password attempt and Android origin', async () => {
    await ceremony();
    await service.register(req());
    const verify = stubMethod(
      webauthn,
      'verifyAuthenticationResponse',
    ).mockResolvedValue({
      verified: true,
      authenticationInfo: { newCounter: 1, credentialBackedUp: false },
    } as never);
    const start = () =>
      request(app)
        .post('/api/mobile/v0/auth/signin')
        .send({
          username: user.username,
          password: 'FictionalPassword123!',
          nativeMfaPlatform: 'android',
        })
        .expect(409);
    const { body: first } = await start();
    const { body: second } = await start();
    assert.equal(first.passkeyAvailable, true);
    assert.equal(first.accessToken, undefined);

    const { body: passkey } = await request(app)
      .post('/api/mobile/v0/auth/mfa/options')
      .send({ challenge: first.challenge })
      .expect(200);
    assert.equal(passkey.options.allowCredentials[0].id, 'fictional-key');
    const complete = (challenge: string) =>
      request(app)
        .post('/api/mobile/v0/auth/mfa/passkey')
        .send({
          challenge,
          ceremonyId: passkey.ceremonyId,
          response: { id: 'fictional-key' },
        });
    await complete(second.challenge).expect(422);
    assert.equal(verify.mock.calls.length, 0);
    const { body: signedIn } = await complete(first.challenge).expect(200);
    assert.match(signedIn.accessToken, /^[a-f0-9]{64}$/);
    assert.equal(verify.mock.calls.length, 1);
    assert.match(
      String(verify.mock.calls[0][0].expectedOrigin),
      /^android:apk-key-hash:[A-Za-z0-9_-]+$/,
    );
    assert.equal(
      verify.mock.calls[0][0].expectedChallenge,
      passkey.options.challenge,
    );
    assert.equal(verify.mock.calls[0][0].requireUserVerification, true);
    await complete(first.challenge).expect(401);
  });

  it('keeps credential routes private and authentication routes staged', async () => {
    await request(app).get('/api/users/passkeys').expect(403);
    await request(app)
      .post('/api/users/passkeys/register/options')
      .send({})
      .expect(403);
    await request(app)
      .post('/api/users/passkeys/register/verify')
      .send({})
      .expect(403);
    await request(app)
      .delete('/api/users/passkeys/fictional-key')
      .send({})
      .expect(403);
    await request(app).post('/api/auth/passkeys/options').send({}).expect(401);
    await request(app).post('/api/auth/passkeys/verify').send({}).expect(401);
  });
});
