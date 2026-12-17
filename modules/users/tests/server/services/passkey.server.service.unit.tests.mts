import { vi, type Mock } from 'vitest';
import {
  stubMethod,
  restoreMocks,
  overrideProperty,
} from '../../../../../testutils/server/mocks.mts';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import type { Types } from 'mongoose';
import '../../../server/models/member-passkey.server.model.mts';
import '../../../server/models/passkey-ceremony.server.model.mts';
import '../../../server/models/user.server.model.mts';

const require = createRequire(import.meta.url);
const mongoose = require('mongoose');
const config = require('../../../../../config/config.mts').default;
const { default: mfa } =
  await import('../../../server/services/mfa.server.service.mts');
const service =
  await import('../../../server/services/passkey.server.service.mts');
const webauthn = service.webauthn as unknown as {
  [Operation in keyof typeof service.webauthn]: Mock;
};
const User = mongoose.model('User');
const Key = mongoose.model('MemberPasskey');
const Ceremony = mongoose.model('PasskeyCeremony');

type MemberFixture = {
  _id: Types.ObjectId;
  id: string;
  username: string;
  roles: string[];
  mfaEnabled: boolean;
  authVersion: number;
  $locals: { mfaVerified: boolean };
  authenticate: Mock<(...args: [string]) => Promise<boolean>>;
};

type Challenge = ReturnType<
  typeof import('../../../server/services/mfa.server.service.mts').createChallenge
>;

type RequestFixture = {
  user: MemberFixture | null;
  sessionID: string;
  session: { mfaChallenge?: Challenge } | undefined;
  body: {
    currentPassword: string | null;
    code: string;
    label: string | null;
    ceremonyId: unknown;
    response?: { id?: string };
  };
  params: { id: string };
};

type KeyFixture = {
  id: string;
  label: string;
  user: Types.ObjectId;
  publicKey: Buffer;
  counter: number;
  transports: string[];
  createdAt: Date;
};

describe('Staff passkey ceremonies', function () {
  let user: MemberFixture;
  let req: RequestFixture;
  let keys: KeyFixture[];
  let key: KeyFixture;
  let verifyAndConsume: Mock<
    (
      ...args: Parameters<typeof mfa.verifyAndConsume>
    ) => ReturnType<typeof mfa.verifyAndConsume>
  >;
  beforeEach(function () {
    user = {
      _id: new mongoose.Types.ObjectId(),
      id: 'fictional-member',
      username: 'fictional-member',
      roles: ['user', 'admin'],
      mfaEnabled: true,
      authVersion: 0,
      $locals: { mfaVerified: true },
      authenticate: vi
        .fn<(...args: [string]) => Promise<boolean>>()
        .mockResolvedValue(true),
    };
    req = {
      user,
      sessionID: 'fictional-session',
      session: { mfaChallenge: mfa.createChallenge(user) },
      body: {
        currentPassword: 'fictional-password',
        code: '123456',
        label: 'Laptop',
        ceremonyId: 'fictional-ceremony',
        response: { id: 'fictional-key' },
      },
      params: { id: 'fictional-key' },
    };
    keys = [];
    const ceremony = {
      challenge: 'expected-challenge',
      userHandle: 'opaque',
      label: 'Laptop',
    };
    key = {
      id: 'fictional-key',
      label: 'Laptop',
      user: user._id,
      publicKey: Buffer.from([1, 2]),
      counter: 1,
      transports: ['internal'],
      createdAt: new Date(),
    };
    overrideProperty(config, 'passkeys', {
      rpId: 'localhost',
      origins: ['http://localhost:4300'],
    });
    stubMethod(User, 'findById').mockResolvedValue(user);
    stubMethod(User, 'findOne').mockResolvedValue(user);
    verifyAndConsume = stubMethod(mfa, 'verifyAndConsume').mockResolvedValue({
      user,
      recovery: false,
      secret: 'fictional-secret',
    });
    stubMethod(Key, 'find').mockImplementation(() => ({
      then: (resolve: (results: KeyFixture[]) => unknown) =>
        Promise.resolve(keys).then(resolve),
      sort: async () => keys,
    }));
    stubMethod(Key, 'findOne').mockReturnValue({ select: async () => key });
    stubMethod(Key, 'create').mockResolvedValue(key);
    stubMethod(Key, 'findOneAndUpdate').mockResolvedValue(key);
    stubMethod(Key, 'findOneAndDelete').mockResolvedValue(key);
    stubMethod(Ceremony, 'create').mockResolvedValue({});
    stubMethod(Ceremony, 'findOneAndDelete').mockResolvedValue(ceremony);
    stubMethod(webauthn, 'generateRegistrationOptions').mockResolvedValue({
      challenge: 'expected-challenge',
    });
    stubMethod(webauthn, 'generateAuthenticationOptions').mockResolvedValue({
      challenge: 'expected-challenge',
    });
    stubMethod(webauthn, 'verifyRegistrationResponse').mockResolvedValue({
      verified: true,
      registrationInfo: {
        credential: {
          id: key.id,
          publicKey: new Uint8Array([1, 2]),
          counter: 0,
          transports: ['internal'],
        },
        credentialDeviceType: 'singleDevice',
        credentialBackedUp: false,
      },
    });
    stubMethod(webauthn, 'verifyAuthenticationResponse').mockResolvedValue({
      verified: true,
      authenticationInfo: { newCounter: 2, credentialBackedUp: false },
    });
  });
  afterEach(() => restoreMocks());

  it('binds registration options to a configured site, verified member and session', async function () {
    const result = await service.registrationOptions(req);
    assert.match(result.ceremonyId, /^[a-f0-9]{64}$/);
    const options = webauthn.generateRegistrationOptions.mock.calls[0][0];
    assert.equal(options.rpID, 'localhost');
    assert.equal(options.authenticatorSelection.userVerification, 'required');
    assert.equal(options.attestationType, 'none');
    const saved = Ceremony.create.mock.calls[0][0];
    assert.notEqual(saved.session, req.sessionID);
    assert.equal(saved.authVersion, 0);
    assert.equal(saved.type, 'registration');
    keys.push(key);
    await service.registrationOptions(req);
    assert.deepEqual(
      webauthn.generateRegistrationOptions.mock.calls[1][0].userID,
      options.userID,
    );
    assert.equal(
      webauthn.generateRegistrationOptions.mock.calls[1][0]
        .excludeCredentials[0].id,
      key.id,
    );
  });
  it('stores only verified registration material and consumes the bound ceremony', async function () {
    assert.deepEqual(await service.register(req), { registered: true });
    const query = Ceremony.findOneAndDelete.mock.calls[0][0];
    assert.equal(query.user, user._id);
    assert.equal(query.type, 'registration');
    assert.equal(query.authVersion, 0);
    assert(query.expiresAt.$gt instanceof Date);
    assert.equal(
      webauthn.verifyRegistrationResponse.mock.calls[0][0]
        .requireUserVerification,
      true,
    );
    assert.equal(Key.create.mock.calls[0][0].publicKey.toString('hex'), '0102');
    Ceremony.findOneAndDelete.mockResolvedValue(null);
    await assert.rejects(service.register(req), /expired/);
  });
  it('lists only display metadata for the owner and removes a confirmed key', async function () {
    keys.push(key);
    assert.deepEqual(await service.list(req), [
      {
        id: key.id,
        label: key.label,
        createdAt: key.createdAt,
        lastUsedAt: undefined,
      },
    ]);
    assert.deepEqual(Key.find.mock.calls[0][0], { user: user._id });
    assert.deepEqual(await service.remove(req), { removed: true });
    assert.deepEqual(Key.findOneAndDelete.mock.calls[0][0], {
      _id: key.id,
      user: user._id,
    });
    Key.findOneAndDelete.mockResolvedValue(null);
    await assert.rejects(service.remove(req), /not found/);
  });
  it('requires a password-stage challenge and atomically advances the stored counter', async function () {
    keys.push(key);
    await service.authenticationOptions(req);
    assert.equal(
      webauthn.generateAuthenticationOptions.mock.calls[0][0].userVerification,
      'required',
    );
    assert.equal(await service.authenticate(req), user);
    assert.equal(user.$locals.mfaVerified, true);
    assert.ok(req.session);
    assert.equal(req.session.mfaChallenge, undefined);
    assert.deepEqual(Key.findOneAndUpdate.mock.calls[0][0], {
      _id: key.id,
      user: user._id,
      counter: 1,
    });
    assert.equal(Key.findOneAndUpdate.mock.calls[0][1].$set.counter, 2);
    assert.equal(
      webauthn.verifyAuthenticationResponse.mock.calls[0][0].expectedRPID,
      'localhost',
    );
    assert.deepEqual(
      webauthn.verifyAuthenticationResponse.mock.calls[0][0].expectedOrigin,
      ['http://localhost:4300'],
    );
  });
  it('rejects missing deployment configuration', async function () {
    for (const settings of [
      {},
      { rpId: 'localhost' },
      { rpId: 'localhost', origins: [] },
    ]) {
      config.passkeys = settings;
      await assert.rejects(service.registrationOptions(req), /not configured/);
      await assert.rejects(service.list(req), /not configured/);
    }
  });
  it('rejects unverified and ordinary members at management entry points', async function () {
    for (const change of [
      () => {
        req.user = null;
      },
      () => {
        user.roles = ['user'];
      },
      () => {
        user.mfaEnabled = false;
      },
      () => {
        user.$locals.mfaVerified = false;
      },
    ]) {
      const saved = {
        roles: user.roles,
        mfaEnabled: user.mfaEnabled,
        $locals: { ...user.$locals },
      };
      change();
      await assert.rejects(service.registrationOptions(req), /verified staff/);
      await assert.rejects(service.register(req), /verified staff/);
      await assert.rejects(
        service.adminConfirmationOptions(req),
        /verified staff/,
      );
      if (!req.user || !mfa.isPrivileged(user))
        await assert.rejects(service.list(req), /Staff account/);
      Object.assign(user, saved);
      req.user = user;
    }
  });
  it('rejects a changed, missing or demoted account at confirmation', async function () {
    for (const stored of [
      null,
      { ...user, authVersion: 1 },
      { ...user, roles: ['user'] },
      { ...user, mfaEnabled: false },
    ]) {
      User.findById.mockResolvedValue(stored);
      await assert.rejects(service.registrationOptions(req), /Sign in again/);
    }
  });
  it('requires current credentials, a valid unused factor, and a bounded label', async function () {
    for (const password of [null, '', 'x'.repeat(1025)]) {
      req.body.currentPassword = password;
      await assert.rejects(
        service.registrationOptions(req),
        /Password confirmation/,
      );
    }
    req.body.currentPassword = 'fictional-password';
    user.authenticate.mockResolvedValue(false);
    await assert.rejects(
      service.registrationOptions(req),
      /Password confirmation/,
    );
    user.authenticate.mockResolvedValue(true);
    verifyAndConsume.mockResolvedValue(null);
    await assert.rejects(service.registrationOptions(req), /code is invalid/);
    verifyAndConsume.mockResolvedValue({
      user,
      recovery: false,
      secret: 'fictional-secret',
    });
    for (const label of [null, '', 'x'.repeat(65)]) {
      req.body.label = label;
      await assert.rejects(service.registrationOptions(req), /passkey name/);
    }
    keys.push(...Array(10).fill(key));
    await assert.rejects(service.registrationOptions(req), /Remove a passkey/);
  });
  it('rejects stale registration state and failed attestation', async function () {
    for (const stored of [null, { ...user, roles: ['user'] }]) {
      User.findOne.mockResolvedValue(stored);
      await assert.rejects(service.register(req), /Sign in again/);
    }
    User.findOne.mockResolvedValue(user);
    webauthn.verifyRegistrationResponse.mockResolvedValue({ verified: false });
    await assert.rejects(service.register(req), /not accepted/);
    req.body.ceremonyId = {};
    await assert.rejects(service.register(req), /not accepted/);
    assert.equal(Ceremony.findOneAndDelete.mock.calls.at(-1)![0]._id, '');
  });
  it('binds admin confirmation to a separate MFA-verified session ceremony', async function () {
    await assert.rejects(
      service.adminConfirmationOptions(req),
      /Use your current password/,
    );
    keys.push(key);
    const challenge = req.session?.mfaChallenge;
    const result = await service.adminConfirmationOptions(req);
    const saved = Ceremony.create.mock.calls.at(-1)![0];
    assert.equal(saved.type, 'admin-confirmation');
    assert.equal(saved._id, result.ceremonyId);
    assert.equal(saved.authVersion, user.authVersion);

    req.body.ceremonyId = result.ceremonyId;
    Ceremony.findOneAndDelete.mockImplementation(async (query: typeof saved) =>
      query.type === saved.type && query.session === saved.session
        ? { challenge: saved.challenge }
        : null,
    );
    await assert.rejects(service.authenticate(req), /expired/);
    req.sessionID = 'different-session';
    await assert.rejects(service.verifyAdminConfirmation(req), /expired/);
    req.sessionID = 'fictional-session';
    await service.verifyAdminConfirmation(req);

    assert.equal(req.session?.mfaChallenge, challenge);
    assert.equal(
      webauthn.verifyAuthenticationResponse.mock.calls.at(-1)![0]
        .requireUserVerification,
      true,
    );

    user.$locals.mfaVerified = false;
    await assert.rejects(
      service.verifyAdminConfirmation(req),
      /verified staff/,
    );
  });

  it('rejects expired password challenges and missing or demoted users', async function () {
    req.session = undefined;
    await assert.rejects(service.authenticationOptions(req), /Sign in again/);
    req.session = { mfaChallenge: mfa.createChallenge(user) };
    for (const stored of [null, { ...user, roles: ['user'] }]) {
      User.findOne.mockResolvedValue(stored);
      await assert.rejects(service.authenticationOptions(req), /Sign in again/);
    }
    User.findOne.mockResolvedValue(user);
    await assert.rejects(service.authenticationOptions(req), /No passkey/);
  });
  it('rejects missing keys, failed assertions, concurrent removal and changed account state', async function () {
    Key.findOne.mockReturnValue({ select: async () => null });
    req.body.response = {};
    await assert.rejects(service.authenticate(req), /not accepted/);
    assert.equal(Key.findOne.mock.calls[0][0]._id, '');
    req.body.response = undefined;
    await assert.rejects(service.authenticate(req), /not accepted/);
    Key.findOne.mockReturnValue({ select: async () => key });
    webauthn.verifyAuthenticationResponse.mockRejectedValue(
      new Error('Fixture assertion rejected'),
    );
    await assert.rejects(service.authenticate(req), /not accepted/);
    webauthn.verifyAuthenticationResponse.mockResolvedValue({
      verified: false,
    });
    await assert.rejects(service.authenticate(req), /not accepted/);
    webauthn.verifyAuthenticationResponse.mockResolvedValue({
      verified: true,
      authenticationInfo: { newCounter: 2, credentialBackedUp: false },
    });
    Key.findOneAndUpdate.mockResolvedValue(null);
    await assert.rejects(service.authenticate(req), /Passkey changed/);
    Key.findOneAndUpdate.mockResolvedValue(key);
    for (const stored of [null, { ...user, roles: ['user'] }]) {
      User.findOne.mockReset();
      User.findOne.mockResolvedValueOnce(user);
      User.findOne.mockResolvedValueOnce(stored);
      User.findOne.mockClear();
      await assert.rejects(service.authenticate(req), /Sign in again/);
    }
  });
});
