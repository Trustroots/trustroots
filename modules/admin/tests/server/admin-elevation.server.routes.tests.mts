import { expect, vi } from 'vitest';
import {
  stubMethod,
  restoreMocks,
  overrideProperty,
} from '../../../../testutils/server/mocks.mts';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import request from 'supertest';
import config from '../../../../config/config.mts';
import express from '../../../../config/lib/express.mts';
import {
  encryptSecret,
  hashRecoveryCode,
} from '../../../users/server/services/mfa.server.service.mts';
import { webauthn } from '../../../users/server/services/passkey.server.service.mts';
import * as utils from '../../../../testutils/server/data.server.testutil.mts';
import {
  confirmAdminPassword,
  elevationLifetimeMs,
  isAdminElevated,
  requireAdminElevation,
} from '../../server/services/admin-elevation.server.service.mts';

describe('Admin elevation route tests', () => {
  let app: Awaited<ReturnType<typeof express.init>>;
  const usersRaw = utils.generateUsers(2);
  usersRaw[0].roles = ['user', 'admin'];
  usersRaw[1].roles = ['user'];

  before(async function () {
    app = await express.init(mongoose.connection);
  });

  beforeEach(async () => {
    await utils.saveUsers(usersRaw);
  });
  afterEach(utils.clearDatabase);
  afterEach(() => restoreMocks());

  it('uses a half-hour default when no elevation lifetime is configured', () => {
    overrideProperty(config, 'adminElevation', undefined);
    expect(elevationLifetimeMs()).toBe(30 * 60 * 1000);
  });

  it('expires elevation at the configured deadline', () => {
    overrideProperty(config, 'adminElevation', { lifetimeMs: 1200 });
    const now = 100000;
    assert.equal(isAdminElevated(undefined, now), false);
    assert.equal(isAdminElevated({ adminElevatedAt: Infinity }, now), false);
    assert.equal(isAdminElevated({ adminElevatedAt: now - 1199 }, now), true);
    assert.equal(isAdminElevated({ adminElevatedAt: now - 1200 }, now), false);
  });

  it('counts elevation confirmed at this instant and ignores sign-in without MFA', () => {
    overrideProperty(config, 'adminElevation', { lifetimeMs: 1200 });
    const now = 100000;
    assert.equal(isAdminElevated({ adminElevatedAt: now }, now), true);
    assert.equal(isAdminElevated({ browserSigninAt: now }, now), false);
    assert.equal(isAdminElevated(undefined, now, true), false);
  });

  it('offers passkey renewal only to MFA-verified members on a configured site', () => {
    const answer = (user?: {
      mfaEnabled?: boolean;
      $locals?: { mfaVerified?: boolean };
    }) => {
      let body: { passkeySupported?: boolean } | undefined;
      const res = {
        set: () => res,
        vary: () => res,
        status: () => res,
        json: (sent: typeof body) => {
          body = sent;
          return res;
        },
      };
      requireAdminElevation({ session: {}, user }, res, () =>
        assert.fail('An unelevated member was let through'),
      );
      return body?.passkeySupported;
    };
    const verified = { mfaEnabled: true, $locals: { mfaVerified: true } };
    overrideProperty(config, 'passkeys', {
      rpId: 'trustroots.test',
      origins: ['https://trustroots.test'],
    });
    assert.equal(answer(verified), true);
    assert.equal(answer(undefined), false);
    assert.equal(answer({ mfaEnabled: true }), false);
    assert.equal(
      answer({ mfaEnabled: false, $locals: { mfaVerified: true } }),
      false,
    );
    restoreMocks();
    overrideProperty(config, 'passkeys', {
      rpId: 'trustroots.test',
      origins: [],
    });
    assert.equal(answer(verified), false);
    restoreMocks();
    overrideProperty(config, 'passkeys', {
      rpId: '',
      origins: ['https://trustroots.test'],
    });
    assert.equal(answer(verified), false);
  });

  it('counts completed MFA sign-in only during the elevation window', () => {
    overrideProperty(config, 'adminElevation', { lifetimeMs: 1200 });
    const now = 100000;
    const session = { browserSigninAt: now - 1199 };
    assert.equal(isAdminElevated(session, now, true), true);
    assert.equal(isAdminElevated(session, now + 1, true), false);
    assert.equal(isAdminElevated(session, now, false), false);
    assert.equal(
      isAdminElevated({ browserSigninAt: now + 1 }, now, true),
      false,
    );
    assert.equal(
      isAdminElevated({ ...session, adminElevatedAt: now }, now + 1, true),
      true,
    );
  });

  it('keeps the member signed in while requiring password step-up for admin APIs', async () => {
    const agent = request.agent(app);
    await agent
      .post('/api/auth/signin')
      .send({
        username: usersRaw[0].username,
        password: usersRaw[0].password,
      })
      .expect(200);

    const blocked = await agent.get('/api/admin/dashboard').expect(403);
    assert.deepEqual(blocked.body, {
      code: 'ADMIN_ELEVATION_REQUIRED',
      message: 'Confirm admin access to continue with admin tools.',
      passkeySupported: false,
    });
    assert.equal(blocked.headers['cache-control'], 'no-store');
    assert.match(blocked.headers.vary, /\bCookie\b/);

    await agent
      .post('/api/admin/elevate')
      .set('X-Trustroots-Request', '1')
      .send({})
      .expect(400);
    await agent
      .post('/api/admin/elevate')
      .set('X-Trustroots-Request', '1')
      .send({ password: '' })
      .expect(400);
    await agent
      .post('/api/admin/elevate')
      .set('X-Trustroots-Request', '1')
      .send({ password: 'x'.repeat(1025) })
      .expect(400, { message: 'Enter your current password.' });

    await agent
      .post('/api/admin/elevate')
      .set('X-Trustroots-Request', '1')
      .send({ password: 'x'.repeat(1024) })
      .expect(400, { message: 'Current password is incorrect.' });

    const earliestExpiry = Date.now() + elevationLifetimeMs();
    const elevated = await agent
      .post('/api/admin/elevate')
      .set('X-Trustroots-Request', '1')
      .send({ password: usersRaw[0].password })
      .expect(200);
    const expiry = Date.parse(elevated.body.elevatedUntil);
    assert(expiry >= earliestExpiry);
    assert(expiry <= Date.now() + elevationLifetimeMs());

    const dashboard = await agent.get('/api/admin/dashboard').expect(200);
    assert.equal(dashboard.headers['cache-control'], 'no-store');
    assert.match(dashboard.headers.vary, /\bCookie\b/);

    const session = await agent.get('/api/auth/session').expect(200);
    expect(session.body.userId).toBeTruthy();
  });

  it('uses recent MFA sign-in and renews expired admin access with a passkey', async () => {
    const code = 'ABCDEF0123456789';
    const user = await mongoose
      .model('User')
      .findOneAndUpdate(
        { username: usersRaw[0].username },
        {
          $set: {
            mfaEnabled: true,
            mfaSecretEncrypted: encryptSecret('GEZDGNBVGY3TQOJQ'),
            mfaRecoveryCodeHashes: [hashRecoveryCode(code)],
          },
        },
      )
      .orFail();
    await mongoose.model('MemberPasskey').create({
      _id: 'fictional-key',
      user: user._id,
      userHandle: 'fictional-handle',
      label: 'Fictional laptop',
      publicKey: Buffer.from([1, 2]),
      counter: 1,
      deviceType: 'singleDevice',
      backedUp: false,
    });
    const verifier = stubMethod(webauthn, 'verifyAuthenticationResponse');
    verifier.mockRejectedValueOnce(new Error('Invalid assertion'));
    verifier.mockResolvedValueOnce({
      verified: true,
      authenticationInfo: { newCounter: 2, credentialBackedUp: false },
    } as never);

    const agent = request.agent(app);
    await agent
      .post('/api/auth/signin')
      .send({
        username: usersRaw[0].username,
        password: usersRaw[0].password,
      })
      .expect(202);
    await agent.get('/api/admin/dashboard').expect(403);
    const signedIn = await agent
      .post('/api/auth/mfa/verify')
      .set('X-Trustroots-Request', '1')
      .send({ code })
      .expect(200);
    await agent.get('/api/admin/dashboard').expect(200);

    const cookie = (signedIn.headers['set-cookie'] as unknown as string[])[0];
    const sessionId = decodeURIComponent(cookie.split(';')[0].split('=')[1])
      .slice(2)
      .split('.')[0];
    const sessions = mongoose.connection.collection<{
      _id: string;
      session: string;
    }>(config.sessionCollection);
    const record = await sessions.findOne({ _id: sessionId });
    assert(record);
    const session = JSON.parse(record.session);
    session.browserSigninAt = Date.now() - elevationLifetimeMs() - 1;
    await sessions.updateOne(
      { _id: sessionId },
      { $set: { session: JSON.stringify(session) } },
    );

    await agent
      .get('/api/admin/dashboard')
      .expect(403)
      .expect(({ body }) => {
        assert.equal(body.passkeySupported, true);
      });
    const start = () =>
      agent
        .post('/api/admin/elevate/passkey/options')
        .set('X-Trustroots-Request', '1')
        .send({})
        .expect(200);
    const verify = (ceremonyId: string) =>
      agent
        .post('/api/admin/elevate/passkey/verify')
        .set('X-Trustroots-Request', '1')
        .send({ ceremonyId, response: { id: 'fictional-key' } });
    const first = await start();
    await verify(first.body.ceremonyId).expect(400, {
      message: 'Passkey request was not accepted. Try again.',
    });
    await verify(first.body.ceremonyId).expect(400, {
      message: 'Passkey request has expired. Try again.',
    });
    await agent.get('/api/admin/dashboard').expect(403);

    const second = await start();
    const confirmed = await verify(second.body.ceremonyId).expect(200);
    assert.equal(confirmed.headers['cache-control'], 'no-store');
    assert(Date.parse(confirmed.body.elevatedUntil) > Date.now());
    await agent.get('/api/admin/dashboard').expect(200);
    assert(
      (await sessions.findOne({ _id: sessionId }))?.session.includes(
        'adminElevatedAt',
      ),
    );
  });

  it('does not elevate regular members', async () => {
    const agent = request.agent(app);
    await utils.signIn(
      {
        username: usersRaw[1].username,
        password: usersRaw[1].password,
      },
      agent,
    );
    await agent
      .post('/api/admin/elevate')
      .set('X-Trustroots-Request', '1')
      .send({ password: usersRaw[1].password })
      .expect(403);
    for (const action of ['options', 'verify']) {
      await agent
        .post('/api/admin/elevate/passkey/' + action)
        .set('X-Trustroots-Request', '1')
        .send({})
        .expect(403);
    }
    await agent.get('/api/admin/dashboard').expect(403);
  });

  it('requires a valid password and the current member authentication version', async () => {
    const user = await mongoose
      .model('User')
      .findOne({ username: usersRaw[0].username })
      .orFail();
    await mongoose
      .model('User')
      .updateOne({ _id: user._id }, { $inc: { authVersion: 1 } });

    const res = {
      statusCode: 200,
      body: undefined as { message: string } | undefined,
      status(code: number) {
        this.statusCode = code;
        return this;
      },
      json(body: { message: string }) {
        this.body = body;
        return this;
      },
    };
    const next = vi.fn();
    const member = { _id: user._id, authVersion: 1 };

    for (const body of [undefined, { password: 123 }]) {
      await confirmAdminPassword({ body, user: member }, res, next);
      assert.equal(res.statusCode, 400);
      assert.equal(res.body?.message, 'Enter your current password.');
    }

    const body = { password: usersRaw[0].password };
    await confirmAdminPassword(
      { body, user: { ...member, authVersion: 0 } },
      res,
      next,
    );
    assert.equal(res.statusCode, 403);
    assert.equal(res.body?.message, 'Sign in again.');
    expect(next).not.toHaveBeenCalled();

    await confirmAdminPassword({ body, user: member }, res, next);
    expect(next).toHaveBeenCalledExactlyOnceWith();
  });

  it('forwards account lookup errors while confirming the password', async () => {
    const res = {
      status() {
        return this;
      },
      json() {
        return this;
      },
    };
    let nextError: unknown;
    await confirmAdminPassword(
      { body: { password: 'Password123!' }, user: { _id: 'not-an-id' } },
      res,
      error => {
        nextError = error;
      },
    );
    assert(nextError instanceof Error);
  });
});
