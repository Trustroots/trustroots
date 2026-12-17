import { expect, vi } from 'vitest';
import {
  stubMethod,
  restoreMocks,
  overrideProperty,
} from '../../../../testutils/server/mocks.mts';
import assert from 'node:assert/strict';
import { createHash, createHmac, randomBytes } from 'node:crypto';
import { createRequire } from 'node:module';
import mongoose from 'mongoose';
import request from 'supertest';
import config from '../../../../config/config.mts';
import express from '../../../../config/lib/express.mts';
import { clearDatabase } from '../../../../testutils/server/data.server.testutil.mts';
import {
  encryptSecret,
  hashRecoveryCode,
} from '../../../users/server/services/mfa.server.service.mts';

const Handoff = mongoose.model('MobileBrowserHandoff');
const Session = mongoose.model('MobileSession');
const User = mongoose.model('User');
const credentials = {
  username: 'phonefixture',
  password: 'FictionalPassword123!',
};
const recoveryCode = '1A2B3C4D5E6F7A8B';
const fixtureTotpSecret = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';
const exchangePath = '/api/mobile/v0/auth/browser/exchange';
const unavailableExchange = {
  code: 'authentication_required',
  message: 'Start sign-in again from the Trustroots app.',
};
const require = createRequire(import.meta.url);
const handoffController =
  require('../../server/controllers/mobile-browser-handoff.server.controller.cts') as {
    confirmation: (
      req: {
        user?: unknown;
        session: { browserSigninAt?: number; mobileHandoffCsrf?: unknown };
        params: { requestId?: string };
        body?: { csrf?: unknown };
      },
      res: unknown,
    ) => Promise<unknown>;
    issue: (
      req: {
        user?: unknown;
        session: { browserSigninAt?: number; mobileHandoffCsrf?: unknown };
        params: { requestId?: string };
        body?: { csrf?: unknown };
      },
      res: unknown,
    ) => Promise<unknown>;
  };

function fixtureTotp() {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30_000)));
  const digest = createHmac('sha1', '12345678901234567890')
    .update(counter)
    .digest();
  const offset = digest[digest.length - 1] & 15;
  return String(
    (digest.readUInt32BE(offset) & 0x7fffffff) % 1_000_000,
  ).padStart(6, '0');
}

describe('Mobile browser sign-in handoff', () => {
  let app: Awaited<ReturnType<typeof express.init>>;
  let user: InstanceType<typeof User>;

  before(async () => {
    app = await express.init(mongoose.connection);
  });
  beforeEach(async () => {
    user = await User.create({
      ...credentials,
      email: 'phonefixture@example.test',
      firstName: 'Fictional',
      lastName: 'Member',
      displayName: 'Fictional Member',
      provider: 'local',
      roles: ['user', 'admin'],
      public: true,
    });
  });
  afterEach(() => restoreMocks());
  afterEach(clearDatabase);

  function transaction(platform = 'ios') {
    const codeVerifier = randomBytes(32).toString('base64url');
    const state = randomBytes(32).toString('base64url');
    const codeChallenge = createHash('sha256')
      .update(codeVerifier)
      .digest('base64url');
    const query = {
      platform,
      state,
      code_challenge: codeChallenge,
    };
    return { query, codeVerifier, codeChallenge, state };
  }

  async function start(platform = 'ios') {
    const flow = transaction(platform);
    const response = await request(app)
      .get('/auth/mobile/start')
      .query(flow.query)
      .expect(303);
    assert.equal(response.headers['referrer-policy'], 'no-referrer');
    assert.equal(response.headers['cache-control'], 'no-store');
    const signin = new URL(response.headers.location, 'https://example.test');
    assert.equal(signin.pathname, '/signin');
    assert.equal(signin.searchParams.get('continue'), 'true');
    const confirmation = signin.searchParams.get('returnTo');
    assert.ok(confirmation);
    assert.match(confirmation, /^\/auth\/mobile\/confirm\/[a-f0-9]{64}$/);
    const handoff = await Handoff.findById(confirmation.split('/').at(-1));
    assert.ok(handoff);
    assert.equal(handoff.platform, platform);
    assert.equal(handoff.codeChallenge, flow.query.code_challenge);
    assert.equal(handoff.state, flow.state);
    assert.equal(
      handoff.expiresAt.getTime() - handoff.createdAt.getTime(),
      300_000,
    );
    assert.equal(handoff.codeHash, undefined);
    return { ...flow, confirmation };
  }

  async function authorize(platform = 'ios') {
    const flow = await start(platform);
    const browser = request.agent(app);
    await browser.post('/api/auth/signin').send(credentials).expect(200);
    const current = await browser.get('/api/auth/session').expect(200);
    assert.equal(current.body.userId, user._id.toString());
    const consent = await browser.get(flow.confirmation).expect(200);
    assert.equal(consent.headers['cache-control'], 'no-store');
    assert.equal(consent.headers['referrer-policy'], 'same-origin');
    assert.match(consent.text, /<h1>Confirm app sign-in<\/h1>/);
    const platformName = platform === 'ios' ? 'iOS' : 'Android';
    assert.ok(
      consent.text.includes(
        `Continue with your signed-in Trustroots account <strong>${credentials.username}</strong> on ${platformName}.`,
      ),
    );
    assert.match(
      consent.text,
      /Only confirm if you started sign-in in the Trustroots app\./,
    );
    const form = consent.text.match(/<form\b[^>]*>/)?.[0];
    assert.ok(form);
    assert.ok(form.includes('method="post"'));
    assert.ok(form.includes(`action="${flow.confirmation}"`));
    const csrf = consent.text.match(/name="csrf" value="([a-f0-9]{64})"/)?.[1];
    assert.ok(csrf);
    return { ...flow, browser, csrf };
  }

  async function issue(flow: Awaited<ReturnType<typeof authorize>>) {
    const response = await flow.browser
      .post(flow.confirmation)
      .type('form')
      .send({ csrf: flow.csrf })
      .expect(200);
    assert.equal(response.headers['cache-control'], 'no-store');
    assert.equal(response.headers['referrer-policy'], 'no-referrer');
    assert.match(response.text, /<h1>Return to Trustroots<\/h1>/);
    assert.match(response.text, />Open the Trustroots app<\/a>/);
    const href = response.text.match(/href="([^"]+)"/)?.[1];
    assert.ok(href);
    assert.match(href, /\?code=[a-zA-Z0-9_-]{43}&amp;state=/);
    const target = new URL(href.replace('&amp;', '&'));
    assert.equal(
      `${target.protocol}//${target.host}${target.pathname}`,
      'org.trustroots.mobile://auth/complete',
    );
    assert.equal(target.searchParams.get('state'), flow.state);
    const code = target.searchParams.get('code');
    assert.ok(code);
    assert.match(code, /^[A-Za-z0-9_-]{43}$/);
    return {
      code,
      codeVerifier: flow.codeVerifier,
      platform: flow.query.platform,
    };
  }

  for (const factor of ['authenticator', 'recovery'] as const) {
    it(`requires a fresh ${factor} code, redeems once, and keeps the mobile session verified across refresh`, async () => {
      await User.updateOne(
        { _id: user._id },
        {
          $set: {
            mfaEnabled: true,
            mfaSecretEncrypted: encryptSecret(fixtureTotpSecret),
            mfaLastTotpCounter: -1,
            mfaRecoveryCodeHashes: [hashRecoveryCode(recoveryCode)],
          },
        },
      );
      const flow = await start();
      const browser = request.agent(app);
      await browser.post('/api/auth/signin').send(credentials).expect(202);
      await browser.get(flow.confirmation).expect(303);
      await browser
        .post('/api/auth/mfa/verify')
        .set('X-Trustroots-Request', '1')
        .send({
          code: factor === 'authenticator' ? fixtureTotp() : recoveryCode,
        })
        .expect(200);
      const consent = await browser.get(flow.confirmation).expect(200);
      const csrf = consent.text.match(
        /name="csrf" value="([a-f0-9]{64})"/,
      )?.[1];
      assert.ok(csrf);
      const input = await issue({ ...flow, browser, csrf });
      const unrelatedProof = randomBytes(32).toString('base64url');
      await request(app)
        .post(exchangePath)
        .send({ ...input, codeVerifier: unrelatedProof })
        .expect(401);
      const results = await Promise.all([
        request(app).post(exchangePath).send(input),
        request(app).post(exchangePath).send(input),
      ]);
      assert.deepEqual(
        results.map(response => response.status).sort(),
        [200, 401],
      );
      const success = results.find(result => result.status === 200)!;
      assert.deepEqual(Object.keys(success.body).sort(), [
        'accessToken',
        'accessTokenExpiresAt',
        'member',
        'refreshToken',
      ]);
      assert.equal(success.headers['set-cookie'], undefined);
      assert.equal(success.body.member.id, user._id.toString());
      const session = await Session.findOne({ user: user._id });
      assert.equal(session?.mfaVerified, true);
      assert.equal(await Handoff.countDocuments(), 0);
      await request(app)
        .get('/api/mobile/v0/me')
        .set('Authorization', `Bearer ${success.body.accessToken}`)
        .expect(200);
      const refreshed = await request(app)
        .post('/api/mobile/v0/auth/refresh')
        .send({ refreshToken: success.body.refreshToken })
        .expect(200);
      await request(app)
        .get('/api/mobile/v0/me')
        .set('Authorization', `Bearer ${refreshed.body.accessToken}`)
        .expect(200);
      await User.updateOne({ _id: user._id }, { $inc: { authVersion: 1 } });
      await request(app)
        .post('/api/mobile/v0/auth/refresh')
        .send({ refreshToken: refreshed.body.refreshToken })
        .expect(401);
    });
  }

  it('requires explicit same-session POST confirmation and issues only once', async () => {
    await User.updateOne({ _id: user._id }, { $set: { authVersion: null } });
    const flow = await authorize();
    const missingProof = await flow.browser
      .post(flow.confirmation)
      .type('text')
      .send('confirmation')
      .expect(403);
    assert.equal(missingProof.headers['cache-control'], 'no-store');
    assert.equal(missingProof.headers['referrer-policy'], 'no-referrer');
    assert.equal(
      missingProof.text,
      'App sign-in confirmation expired. Start again from the app.',
    );
    const otherProof = randomBytes(32).toString('hex');
    await flow.browser
      .post(flow.confirmation)
      .type('form')
      .send({ csrf: otherProof })
      .expect(403);
    await request(app)
      .post(flow.confirmation)
      .type('form')
      .send({ csrf: flow.csrf })
      .expect(403);
    await flow.browser
      .post(flow.confirmation)
      .set('Origin', 'https://invalid.example')
      .type('form')
      .send({ csrf: flow.csrf })
      .expect(403);
    assert.equal(await Session.countDocuments(), 0);
    const findPending = vi.spyOn(Handoff, 'findOne');
    await flow.browser
      .post('/auth/mobile/confirm/invalid')
      .type('form')
      .send({ csrf: flow.csrf })
      .expect(400);
    await flow.browser.get('/auth/mobile/confirm/invalid').expect(400);
    expect(findPending).not.toHaveBeenCalled();
    findPending.mockRestore();
    const claim = stubMethod(Handoff, 'findOneAndUpdate').mockResolvedValue(
      null,
    );
    await flow.browser
      .post(flow.confirmation)
      .type('form')
      .send({ csrf: flow.csrf })
      .expect(400);
    claim.mockRestore();
    const input = await issue(flow);
    const invalidConfirmation = await flow.browser
      .get(flow.confirmation)
      .expect(400);
    assert.match(
      invalidConfirmation.text,
      /<h1>Could not continue sign-in<\/h1>/,
    );
    assert.match(
      invalidConfirmation.text,
      /Start again from the Trustroots app\./,
    );
    await flow.browser
      .post(flow.confirmation)
      .type('form')
      .send({ csrf: flow.csrf })
      .expect(400);
    const exchanged = await request(app)
      .post(exchangePath)
      .send(input)
      .expect(200);
    assert.equal(exchanged.body.member.username, credentials.username);
    assert.equal(
      (await Session.findOne({ user: user._id }))?.mfaVerified,
      false,
    );
  });

  it('requires a new sign-in even when the browser already has an authenticated session', async () => {
    const previous = await authorize();
    const { browser } = previous;
    const flow = await start();
    const stale = await browser.get(flow.confirmation).expect(303);
    assert.match(stale.headers.location, /^\/signin\?/);
    await browser
      .post(flow.confirmation)
      .type('form')
      .send({ csrf: previous.csrf })
      .expect(400);
    await browser.post('/api/auth/signin').send(credentials).expect(200);
    await browser.get(flow.confirmation).expect(200);
  });

  it('requires both an authenticated browser and sign-in strictly after the request', async () => {
    const flow = await start();
    await request(app).get(flow.confirmation).expect(303);
    const browser = request.agent(app);
    await browser.post('/api/auth/signin').send(credentials).expect(200);
    const stored = await mongoose.connection
      .collection(config.sessionCollection)
      .findOne({ session: { $regex: `"id":"${user._id.toString()}"` } });
    assert.ok(stored);
    const { browserSigninAt } = JSON.parse(stored.session) as {
      browserSigninAt: number;
    };
    assert.ok(Number.isInteger(browserSigninAt));
    const changed = await Handoff.collection.updateOne(
      { codeChallenge: flow.codeChallenge },
      { $set: { createdAt: new Date(browserSigninAt) } },
    );
    assert.equal(changed.matchedCount, 1);
    await browser.get(flow.confirmation).expect(303);
  });

  it('requires the signed-in browser to have verified the currently enrolled factor', async () => {
    const flow = await authorize();
    await User.updateOne({ _id: user._id }, { $set: { mfaEnabled: true } });
    await flow.browser
      .get(flow.confirmation)
      .expect(302)
      .expect('Location', '/signin');
    await flow.browser
      .post(flow.confirmation)
      .type('form')
      .send({ csrf: flow.csrf })
      .expect(302)
      .expect('Location', '/signin');
    assert.equal(
      await Handoff.countDocuments({ codeHash: { $exists: true } }),
      0,
    );
  });

  it('denies unsafe browser identities within the confirmation handlers', async () => {
    const flow = await start();
    const requestId = flow.confirmation.split('/').at(-1);
    const csrf = randomBytes(32).toString('hex');
    const session = {
      browserSigninAt: Date.now() + 1,
      mobileHandoffCsrf: csrf,
    };
    for (const browserUser of [
      undefined,
      { roles: ['suspended'], mfaEnabled: false },
      { roles: ['user'], mfaEnabled: true, $locals: { mfaVerified: false } },
    ]) {
      const browserRequest = {
        user: browserUser,
        session,
        params: { requestId },
        body: { csrf },
      };
      const response = {
        redirect: vi.fn(),
        send: vi.fn(),
        set: vi.fn().mockReturnThis(),
        status: vi.fn().mockReturnThis(),
        type: vi.fn().mockReturnThis(),
      };
      await handoffController.confirmation(browserRequest, response);
      expect(response.redirect).toHaveBeenCalledExactlyOnceWith(
        303,
        expect.any(String),
      );
      expect(response.send).not.toHaveBeenCalled();
      await handoffController.issue(browserRequest, response);
      expect(response.status).toHaveBeenCalledExactlyOnceWith(400);
    }
    assert.equal(
      await Handoff.countDocuments({ codeHash: { $exists: true } }),
      0,
    );
  });

  it('rejects a malformed session confirmation proof before accessing storage', async () => {
    const pending = vi.spyOn(Handoff, 'findOne');
    for (const malformed of ['invalid', 123]) {
      const response = {
        send: vi.fn(),
        set: vi.fn().mockReturnThis(),
        status: vi.fn().mockReturnThis(),
      };
      await handoffController.issue(
        {
          params: { requestId: 'a'.repeat(64) },
          body: { csrf: 'b'.repeat(64) },
          session: { mobileHandoffCsrf: malformed },
        },
        response,
      );
      expect(response.status).toHaveBeenCalledExactlyOnceWith(403);
    }
    expect(pending).not.toHaveBeenCalled();
  });

  it('rejects invalid inputs, expired requests and credential changes', async () => {
    const { query } = transaction();
    await request(app)
      .get('/auth/mobile/start')
      .query({ ...query, platform: 'other' })
      .expect(400);
    await request(app)
      .get('/auth/mobile/start')
      .query({ ...query, code_challenge: 'short' })
      .expect(400);
    await request(app)
      .get('/auth/mobile/start')
      .query({ ...query, state: 'short' })
      .expect(400);
    const missingInput = await request(app)
      .post(exchangePath)
      .set('X-Trustroots-Request', '1')
      .type('text')
      .send('sign-in')
      .expect(401);
    assert.equal(missingInput.headers['cache-control'], 'no-store');
    assert.equal(missingInput.headers['referrer-policy'], 'no-referrer');
    assert.deepEqual(missingInput.body, unavailableExchange);
    await request(app)
      .post(exchangePath)
      .send({})
      .expect(401, unavailableExchange);
    const flow = await authorize();
    const input = await issue(flow);
    const consume = vi.spyOn(Handoff, 'findOneAndDelete');
    for (const invalid of [
      { ...input, code: 'bad' },
      { ...input, codeVerifier: 'bad' },
      { ...input, code: [input.code] },
      { ...input, codeVerifier: [input.codeVerifier] },
      { ...input, platform: 'other' },
    ]) {
      await request(app)
        .post(exchangePath)
        .send(invalid)
        .expect(401, unavailableExchange);
    }
    expect(consume).not.toHaveBeenCalled();
    consume.mockRestore();
    await User.updateOne({ _id: user._id }, { $inc: { authVersion: 1 } });
    await request(app).post(exchangePath).send(input).expect(401);
    const expired = await authorize();
    const expiredInput = await issue(expired);
    await Handoff.updateOne({}, { $set: { expiresAt: new Date(0) } });
    await request(app).post(exchangePath).send(expiredInput).expect(401);
    assert.equal(await Session.countDocuments(), 0);
  });

  it('does not give an unenrolled browser handoff to a newly enrolled or suspended account', async () => {
    const prior = await issue(await authorize());
    await User.updateOne({ _id: user._id }, { $set: { mfaEnabled: true } });
    await request(app).post(exchangePath).send(prior).expect(401);

    await User.updateOne({ _id: user._id }, { $set: { mfaEnabled: false } });
    const pending = await issue(await authorize());
    await User.updateOne(
      { _id: user._id },
      { $set: { roles: ['user', 'suspended'] } },
    );
    await request(app).post(exchangePath).send(pending).expect(401);
    assert.equal(await Session.countDocuments(), 0);
  });

  it('consumes the handoff even when the resulting session cannot be saved', async () => {
    const input = await issue(await authorize());
    stubMethod(Session.prototype, 'save').mockRejectedValue(
      new Error('database unavailable'),
    );
    await request(app).post(exchangePath).send(input).expect(500);
    await request(app).post(exchangePath).send(input).expect(401);
  });

  it('does not render a legacy username as browser markup', async () => {
    const flow = await start();
    const browser = request.agent(app);
    await browser.post('/api/auth/signin').send(credentials).expect(200);
    for (const username of ['<em>legacy', 'legacy</em>']) {
      await User.collection.updateOne(
        { _id: user._id },
        { $set: { username } },
      );
      const consent = await browser.get(flow.confirmation).expect(200);
      assert.ok(!consent.text.includes(username));
      assert.match(
        consent.text,
        /<p>Continue with your signed-in Trustroots account on iOS\.<\/p>/,
      );
    }
  });

  it('uses only the configured Android App Link and shows an explicit return link', async () => {
    const { query } = transaction('android');
    await request(app).get('/auth/mobile/start').query(query).expect(400);
    overrideProperty(config, 'domain', 'www.trustroots.org');
    await request(app)
      .get('/auth/mobile/start')
      .query({ ...query, platform: 'other' })
      .expect(400);
    const flow = await authorize('android');
    const response = await flow.browser
      .post(flow.confirmation)
      .type('form')
      .send({ csrf: flow.csrf })
      .expect(200);
    const href = response.text.match(/href="([^"]+)"/)?.[1];
    assert.ok(href);
    const target = new URL(href.replace('&amp;', '&'));
    assert.equal(target.origin, 'https://www.trustroots.org');
    assert.equal(target.pathname, '/mobile-auth/complete');
    assert.equal(target.searchParams.get('state'), flow.state);
    const body = {
      code: target.searchParams.get('code'),
      codeVerifier: flow.codeVerifier,
    };
    const fallback = await request(app)
      .get(target.pathname + target.search)
      .expect(200);
    assert.equal(fallback.headers['cache-control'], 'no-store');
    assert.equal(fallback.headers['referrer-policy'], 'no-referrer');
    assert.match(fallback.text, /<h1>Open Trustroots on Android<\/h1>/);
    assert.match(fallback.text, /open supported links in Android Settings/);
    assert.ok(body.code);
    assert.ok(!fallback.text.includes(body.code));
    await request(app)
      .post(exchangePath)
      .send({ ...body, platform: 'ios' })
      .expect(401);
    restoreMocks();
    await request(app)
      .post(exchangePath)
      .send({ ...body, platform: 'android' })
      .expect(401, unavailableExchange);
    overrideProperty(config, 'domain', 'www.trustroots.org');
    await request(app)
      .post(exchangePath)
      .send({ ...body, platform: 'android' })
      .expect(200);
  });

  it('stops browser approval if Android links are no longer configured', async () => {
    const domain = overrideProperty(config, 'domain', 'www.trustroots.org');
    const flow = await authorize('android');
    domain.mockRestore();
    await flow.browser.get(flow.confirmation).expect(400);
    await flow.browser
      .post(flow.confirmation)
      .type('form')
      .send({ csrf: flow.csrf })
      .expect(400);
    assert.equal(
      await Handoff.countDocuments({ codeHash: { $exists: true } }),
      0,
    );
  });
});
