import { expect, onTestFinished, vi } from 'vitest';
import request from 'supertest';
import mongoose from 'mongoose';
import { finalizeEvent, getPublicKey, nip19 } from 'nostr-tools';
import express from '../../../../config/lib/express.mts';
import * as utils from '../../../../testutils/server/data.server.testutil.mts';
import { consume } from '../../../core/server/services/targeted-request-limits.server.service.mts';
import passwordHashing from '../../../users/server/services/password-hashing.server.service.mts';

const User = mongoose.model('User');
const MobileSession = mongoose.model('MobileSession');
const tokenPattern = /^[a-f0-9]{64}$/;
type SessionHashes = { accessTokenHash: string; refreshTokenHash: string };
const MobileAuthenticationAttempt = mongoose.model(
  'MobileAuthenticationAttempt',
);
const Contact = mongoose.model('Contact');
const Message = mongoose.model('Message');
const MessageStat = mongoose.model('MessageStat');
const Thread = mongoose.model('Thread');

let app: Awaited<ReturnType<typeof express.init>>;
let member: InstanceType<typeof User>;
let credentials: { username: string; password: string };

function createMember() {
  credentials = {
    username: 'mobilemember',
    password: 'strong-password',
  };
  member = new User({
    public: true,
    firstName: 'Mobile',
    lastName: 'Member',
    displayName: 'Mobile Member',
    email: 'mobile.member@example.org',
    username: credentials.username,
    password: credentials.password,
    provider: 'local',
    roles: ['user'],
  });
  return member.save();
}

describe('Mobile authentication API', function () {
  before(async function () {
    app = await express.init(mongoose.connection);
  });

  beforeEach(createMember);
  afterEach(utils.clearDatabase);

  it('reports the pre-release API contract and deployed build', async function () {
    const originalCommit = app.locals.appSettings.commit;
    app.locals.appSettings.commit = '1234abc';

    const response = await request(app)
      .get('/api/mobile/v0/status')
      .expect(200);

    expect(response.body.contractVersion).toBe('v0');
    expect(response.body.buildVersion).toMatch(/^v0\.1-\d{8}-\d{4}$/);
    expect(response.body.startedAt).toBe(app.locals.appSettings.time);
    expect(response.body.revision).not.to.exist;
    expect(response.headers['cache-control']).toBe('no-store');
    expect(response.headers.pragma).toBe('no-cache');

    app.locals.appSettings.commit = originalCommit;
  });

  it('signs in with an opaque token pair and returns the member email', async function () {
    const response = await request(app)
      .post('/api/mobile/v0/auth/signin')
      .send(credentials)
      .expect(200);

    expect(response.body.accessToken).toMatch(tokenPattern);
    expect(response.body.refreshToken).toMatch(tokenPattern);
    expect(response.headers['cache-control']).toBe('no-store');
    expect(response.headers.pragma).toBe('no-cache');
    expect(response.headers['set-cookie']).not.to.exist;
    expect(response.body.member).toEqual({
      id: member._id.toString(),
      username: member.username,
      displayName: member.displayName,
      public: true,
      email: member.email,
      newsletter: false,
    });
    expect(response.body.member.password).not.to.exist;

    const storedSession = await MobileSession.findOne({ user: member._id });
    expect(storedSession.accessTokenHash).toMatch(tokenPattern);
    expect(storedSession.refreshTokenHash).toMatch(tokenPattern);
    expect(storedSession.accessTokenHash).not.toBe(response.body.accessToken);
    expect(storedSession.refreshTokenHash).not.toBe(response.body.refreshToken);
  });

  it('requires enrolled members to complete MFA on the web', async function () {
    const { body: tokens } = await request(app)
      .post('/api/mobile/v0/auth/signin')
      .send(credentials)
      .expect(200);
    await User.updateOne({ _id: member._id }, { $set: { mfaEnabled: true } });

    const response = await request(app)
      .post('/api/mobile/v0/auth/signin')
      .send(credentials)
      .expect(403);
    expect(response.body.code).toBe('web_sign_in_required');
    expect(response.body.accessToken).not.to.exist;
    await request(app)
      .get('/api/mobile/v0/me')
      .set('Authorization', `Bearer ${tokens.accessToken}`)
      .expect(401);
    await request(app)
      .post('/api/mobile/v0/auth/refresh')
      .send({ refreshToken: tokens.refreshToken })
      .expect(401);
  });

  it('requires an account challenge before creating a mobile session', async function () {
    for (let attempt = 0; attempt < 20; attempt += 1) {
      await consume({
        operation: 'signin-account',
        dimensions: [
          { name: 'account', value: credentials.username, limit: 20 },
        ],
        windowMs: 15 * 60 * 1000,
      });
    }

    const response = await request(app)
      .post('/api/mobile/v0/auth/signin')
      .send(credentials)
      .expect(429);

    expect(response.body.signinChallenge.difficulty).toBe(14);
    expect(response.body.signinChallenge.token).toBeTypeOf('string');
    expect(await MobileSession.countDocuments({ user: member._id })).toBe(0);
  });

  it('rejects incorrect credentials without revealing which part failed', async function () {
    const response = await request(app)
      .post('/api/mobile/v0/auth/signin')
      .send({ username: credentials.username, password: 'not-the-password' })
      .expect(401);

    expect(response.body.message).toBe('Mobile authentication is required.');
    expect(response.body.code).toBe('authentication_required');
  });

  // Ten serial scrypt checks can exhaust the mutation runner's test timeout.
  function rejectPasswords() {
    const verifyPassword = vi
      .spyOn(passwordHashing, 'verifyPassword')
      .mockResolvedValue({ valid: false, needsRehash: false });
    onTestFinished(() => verifyPassword.mockRestore());
    return verifyPassword;
  }

  it('rate limits repeated rejected sign-in attempts', async function () {
    const verifyPassword = rejectPasswords();
    for (let attempt = 0; attempt < 10; attempt += 1) {
      await request(app)
        .post('/api/mobile/v0/auth/signin')
        .send({ username: credentials.username, password: 'not-the-password' })
        .expect(401);
    }

    const response = await request(app)
      .post('/api/mobile/v0/auth/signin')
      .send({ username: credentials.username, password: 'not-the-password' })
      .expect(429);

    expect(verifyPassword).toHaveBeenCalledTimes(10);
    expect(response.body.code).toBe('rate_limited');
    expect(response.headers['retry-after']).toBe('900');
    const storedAttempt = await MobileAuthenticationAttempt.findOne({}).lean<{
      count: number;
    }>();
    expect(storedAttempt!.count).toBe(11);
  });

  it('atomically rate limits parallel rejected sign-in attempts', async function () {
    const verifyPassword = rejectPasswords();
    const responses = await Promise.all(
      Array.from({ length: 20 }, function () {
        return request(app).post('/api/mobile/v0/auth/signin').send({
          username: credentials.username,
          password: 'not-the-password',
        });
      }),
    );

    expect(verifyPassword).toHaveBeenCalledTimes(10);
    expect(
      responses.filter(function (response) {
        return response.status === 401;
      }).length,
    ).toBe(10);
    expect(
      responses.filter(function (response) {
        return response.status === 429;
      }).length,
    ).toBe(10);
  });

  it('authenticates the current member with an access token', async function () {
    const signin = await request(app)
      .post('/api/mobile/v0/auth/signin')
      .send(credentials)
      .expect(200);

    const response = await request(app)
      .get('/api/mobile/v0/me')
      .set('Authorization', `Bearer ${signin.body.accessToken}`)
      .expect(200);

    expect(response.body.member.username).toBe(member.username);
    expect(response.body.member.email).toBe(member.email);
    expect(response.headers['cache-control']).toBe('no-store');
    expect((await User.findById(member._id)).seen).to.exist;
  });

  it('returns the signed-in member profile through the bearer API', async function () {
    member.tagline = 'A mobile profile';
    member.languages = ['eng'];
    member.nostrNpub = 'npub1examplemobile';
    await member.save();
    const senders = [1, 2, 3].map(index =>
      utils.createTestUser({
        username: `mobilesender${index}`,
        email: `mobilesender${index}@example.org`,
      }),
    );
    await User.collection.insertMany(senders.map(sender => sender.toObject()));
    const replyTime = 2 * 60 * 60 * 1000;
    const firstMessageCreated = new Date(Date.now() - 2 * replyTime);
    await MessageStat.insertMany(
      senders.map(sender => ({
        firstMessageUserFrom: sender._id,
        firstMessageUserTo: member._id,
        firstMessageCreated,
        firstReplyCreated: new Date(firstMessageCreated.getTime() + replyTime),
        timeToFirstReply: replyTime,
      })),
    );
    const signin = await request(app)
      .post('/api/mobile/v0/auth/signin')
      .send(credentials)
      .expect(200);

    const response = await request(app)
      .get(`/api/mobile/v0/profiles/${member.username}`)
      .set('Authorization', `Bearer ${signin.body.accessToken}`)
      .expect(200);

    expect(response.body.profile.id).toBe(member._id.toString());
    expect(response.body.profile.username).toBe(member.username);
    expect(response.body.profile.tagline).toBe(member.tagline);
    expect(response.body.profile.nostrNpub).toBe(member.nostrNpub);
    expect(response.body.profile.languages).toEqual(['eng']);
    expect(response.body.profile.replyRate).toBe('100%');
    expect(response.body.profile.replyTime).toBe('2 hours');
    expect(response.body.profile.member).toEqual([]);
    expect(response.body.profile.password).not.to.exist;
    expect(response.body.profile.roles).not.to.exist;
    expect(response.headers['cache-control']).toBe('no-store');
  });

  it('uses bearer authentication for mobile circles and memberships', async function () {
    const tribe = await mongoose
      .model('Tribe')
      .create({ label: 'Mobile Circle' });
    const signin = await request(app)
      .post('/api/mobile/v0/auth/signin')
      .send(credentials)
      .expect(200);
    const authenticated = {
      Authorization: `Bearer ${signin.body.accessToken}`,
      'X-Trustroots-Request': '1',
    };

    const circles = await request(app)
      .get('/api/mobile/v0/circles?limit=1')
      .set(authenticated)
      .expect(200);
    expect(circles.headers['cache-control']).toBe('no-store');
    expect(circles.body).toBeInstanceOf(Array);

    const memberships = await request(app)
      .get('/api/mobile/v0/memberships')
      .set(authenticated)
      .expect(200);
    expect(memberships.headers['cache-control']).toBe('no-store');
    expect(memberships.body).toEqual([]);

    const membershipPath = `/api/mobile/v0/memberships/${tribe.id}`;
    const joined = await request(app)
      .post(membershipPath)
      .set(authenticated)
      .expect(200);
    expect(joined.body.tribe.count).toBe(1);

    const left = await request(app)
      .delete(membershipPath)
      .set(authenticated)
      .expect(200);
    expect(left.body.tribe.count).toBe(0);
  });

  it('does not allow cookie-free access to mobile offer resources', async function () {
    const response = await request(app)
      .get('/api/mobile/v0/offers')
      .expect(401);

    expect(response.body.code).toBe('authentication_required');
  });

  it('does not allow cookie-free access to contacts or experiences', async function () {
    const contactResponse = await request(app)
      .get(`/api/mobile/v0/contacts/${member._id}`)
      .expect(401);
    const experienceResponse = await request(app)
      .get(`/api/mobile/v0/experiences?userTo=${member._id}`)
      .expect(401);

    expect(contactResponse.body.code).toBe('authentication_required');
    expect(experienceResponse.body.code).toBe('authentication_required');
  });

  it('protects every remaining mobile member resource with bearer authentication', async function () {
    const protectedReads = [
      '/api/mobile/v0/members?search=traveller',
      `/api/mobile/v0/members/${member._id}/avatar`,
      `/api/mobile/v0/offers-by/${member._id}`,
      '/api/mobile/v0/blocked-users',
      '/api/mobile/v0/memberships',
      `/api/mobile/v0/contacts/${member._id}`,
      `/api/mobile/v0/experiences?userTo=${member._id}`,
      `/api/mobile/v0/experiences/with/${member._id}`,
      '/api/mobile/v0/messages',
      `/api/mobile/v0/messages-hosting?userTo=${member._id}`,
      `/api/mobile/v0/messages/${member._id}`,
    ];

    for (const path of protectedReads) {
      const response = await request(app).get(path).expect(401);
      expect(response.body.code).toBe('authentication_required');
    }

    const protectedWrites: {
      method: 'put' | 'post' | 'delete';
      path: string;
    }[] = [
      { method: 'put', path: '/api/mobile/v0/blocked-users/traveller' },
      { method: 'delete', path: '/api/mobile/v0/blocked-users/traveller' },
      { method: 'post', path: '/api/mobile/v0/messages-read' },
      { method: 'post', path: '/api/mobile/v0/contact' },
      { method: 'post', path: '/api/mobile/v0/experiences' },
      { method: 'post', path: '/api/mobile/v0/messages' },
      { method: 'put', path: '/api/mobile/v0/account' },
      { method: 'put', path: '/api/mobile/v0/profile' },
      { method: 'post', path: '/api/mobile/v0/account/password' },
      { method: 'post', path: '/api/mobile/v0/support' },
    ];
    for (const requestDetails of protectedWrites) {
      const response = await request(app)
        [requestDetails.method](requestDetails.path)
        .set('X-Trustroots-Request', '1')
        .expect(401);
      expect(response.body.code).toBe('authentication_required');
    }
  });

  it('runs mobile resource adapters only after bearer authentication', async function () {
    const signin = await request(app)
      .post('/api/mobile/v0/auth/signin')
      .send(credentials)
      .expect(200);
    const authenticated = {
      Authorization: `Bearer ${signin.body.accessToken}`,
      'X-Trustroots-Request': '1',
    };

    await request(app)
      .get(`/api/mobile/v0/offers/${member._id}`)
      .set(authenticated)
      .expect(404);

    const contacts = await request(app)
      .get(`/api/mobile/v0/contacts/${member._id}`)
      .set(authenticated)
      .expect(200);
    expect(contacts.body).toEqual([]);

    await request(app)
      .get(`/api/mobile/v0/experiences/with/${member._id}`)
      .set(authenticated)
      .expect(404);

    const messages = await request(app)
      .get(`/api/mobile/v0/messages/${member._id}`)
      .set(authenticated)
      .expect(200);
    expect(messages.body).toEqual([]);
  });

  it('updates a profile through bearer authentication without creating a browser cookie', async function () {
    const signin = await request(app)
      .post('/api/mobile/v0/auth/signin')
      .send(credentials)
      .expect(200);

    const response = await request(app)
      .put('/api/mobile/v0/profile')
      .set('Authorization', `Bearer ${signin.body.accessToken}`)
      .send({ tagline: 'Updated from the native app.' })
      .expect(200);

    expect(response.body.tagline).toBe('Updated from the native app.');
    expect(response.headers['set-cookie']).not.to.exist;
  });

  it('links and unlinks a mobile Nostr key using the existing ownership proof', async function () {
    const challengePath = '/api/mobile/v0/profile/nostr/challenge';
    const profilePath = '/api/mobile/v0/profile';
    const secret = new Uint8Array(32);
    secret[31] = 1;
    const nostrNpub = nip19.npubEncode(getPublicKey(secret));
    await request(app).post(challengePath).send({ nostrNpub }).expect(401);

    const signin = await request(app)
      .post('/api/mobile/v0/auth/signin')
      .send(credentials)
      .expect(200);
    const auth = { Authorization: `Bearer ${signin.body.accessToken}` };

    await request(app)
      .post(challengePath)
      .set(auth)
      .send({ nostrNpub: nip19.nsecEncode(secret) })
      .expect(400);
    await request(app)
      .put(profilePath)
      .set(auth)
      .send({ nostrNpub })
      .expect(400);

    const challenge = await request(app)
      .post(challengePath)
      .set(auth)
      .send({ nostrNpub })
      .expect('Cache-Control', 'no-store')
      .expect(200);
    expect(challenge.headers['set-cookie']).not.to.exist;

    const nostrProof = finalizeEvent(challenge.body.event, secret);
    const otherMember = await new User({
      username: 'linkedtraveller',
      firstName: 'Linked',
      lastName: 'Traveller',
      email: 'linked@example.test',
      password: 'strong-password',
      provider: 'local',
      roles: ['user'],
      nostrNpub,
    }).save();
    const duplicate = await request(app)
      .put(profilePath)
      .set(auth)
      .send({ nostrNpub, nostrProof })
      .expect(403);
    expect(duplicate.body.message).toMatch(/already in use/);
    await User.deleteOne({ _id: otherMember._id });

    const linked = await request(app)
      .put(profilePath)
      .set(auth)
      .send({ nostrNpub, nostrProof })
      .expect(200);
    expect(linked.body.nostrNpub).toBe(nostrNpub);

    await request(app)
      .put(profilePath)
      .set(auth)
      .send({ nostrNpub: '' })
      .expect(200);
    const profile = await request(app)
      .get(`/api/mobile/v0/profiles/${member.username}`)
      .set(auth)
      .expect(200);
    expect(profile.body.profile.nostrNpub).toBe(null);
    await request(app)
      .put(profilePath)
      .set(auth)
      .send({ nostrNpub, nostrProof })
      .expect(400);
  });

  it('applies publication policies without blocking account confirmation resources', async function () {
    member.public = false;
    await member.save();
    const otherMember = await new User({
      username: 'publishedtraveller',
      firstName: 'Published',
      lastName: 'Traveller',
      email: 'published@example.org',
      password: 'strong-password',
      provider: 'local',
      public: true,
      displayName: 'Published Traveller',
      roles: ['user'],
    }).save();
    const signin = await request(app)
      .post('/api/mobile/v0/auth/signin')
      .send(credentials)
      .expect(200);
    const authenticated = {
      Authorization: `Bearer ${signin.body.accessToken}`,
      'X-Trustroots-Request': '1',
    };
    const denied: ['get' | 'post' | 'put' | 'delete', string][] = [
      ['get', '/api/mobile/v0/offers'],
      ['get', `/api/mobile/v0/offers/${member.id}`],
      ['get', `/api/mobile/v0/contacts/${member.id}`],
      ['post', '/api/mobile/v0/contact'],
      ['get', '/api/mobile/v0/experiences'],
      ['post', '/api/mobile/v0/experiences'],
      ['get', `/api/mobile/v0/experiences/with/${member.id}`],
      ['get', '/api/mobile/v0/messages'],
      ['get', `/api/mobile/v0/messages-hosting?userTo=${member.id}`],
      ['post', '/api/mobile/v0/messages'],
      ['get', `/api/mobile/v0/messages/${member.id}`],
      ['post', '/api/mobile/v0/messages-read'],
      ['get', `/api/mobile/v0/profiles/${otherMember.username}`],
    ];
    for (const [method, path] of denied) {
      await request(app)[method](path).set(authenticated).expect(403);
    }
    for (const path of [
      '/api/mobile/v0/me',
      '/api/mobile/v0/circles',
      '/api/mobile/v0/memberships',
      `/api/mobile/v0/profiles/${member.username}`,
    ]) {
      await request(app).get(path).set(authenticated).expect(200);
    }
    await request(app)
      .put('/api/mobile/v0/profile')
      .set(authenticated)
      .send({ tagline: 'Completing my profile.' })
      .expect(200);
  });

  it('enforces role permissions as well as bearer authentication', async function () {
    member.roles = [];
    await member.save();
    const signin = await request(app)
      .post('/api/mobile/v0/auth/signin')
      .send(credentials)
      .expect(200);
    await request(app)
      .get('/api/mobile/v0/messages')
      .set('Authorization', `Bearer ${signin.body.accessToken}`)
      .expect(403);
  });

  it('retains member search, hosting, avatars and blocking through bearer adapters', async function () {
    const other = await new User({
      username: 'searchtraveller',
      firstName: 'Search',
      lastName: 'Traveller',
      displayName: 'Search Traveller',
      email: 'search.traveller@example.org',
      password: 'strong-password',
      provider: 'local',
      public: true,
      roles: ['user'],
    }).save();
    const offer = await new (mongoose.model('Offer'))({
      user: other.id,
      type: 'host',
      status: 'yes',
      location: [1, 1],
      description: 'An example hosting offer.',
    }).save();
    const signin = await request(app)
      .post('/api/mobile/v0/auth/signin')
      .send(credentials)
      .expect(200);
    const authenticated = {
      Authorization: `Bearer ${signin.body.accessToken}`,
      'X-Trustroots-Request': '1',
    };
    const search = await request(app)
      .get('/api/mobile/v0/members?search=Search')
      .set(authenticated)
      .expect(200);
    expect(
      search.body.some(
        (result: { username: string }) => result.username === other.username,
      ),
    ).toBe(true);
    const connectedSearch =
      '/api/mobile/v0/members?search=Search&connectionsOnly=true';
    await request(app).get(connectedSearch).set(authenticated).expect(200, []);
    const confirmedContact = await mongoose.model('Contact').create({
      userFrom: member._id,
      userTo: other._id,
      confirmed: true,
    });
    const connected = await request(app)
      .get(connectedSearch)
      .set(authenticated)
      .expect(200);
    expect(
      connected.body.map((result: { username: string }) => result.username),
    ).toEqual([other.username]);
    await confirmedContact.deleteOne();
    const hosting = await request(app)
      .get(`/api/mobile/v0/offers-by/${other.id}?types=host`)
      .set(authenticated)
      .expect(200);
    expect(hosting.body.map((result: { _id: string }) => result._id)).toEqual([
      offer.id,
    ]);
    await request(app)
      .get(`/api/mobile/v0/members/${other.id}/avatar?size=128`)
      .set(authenticated)
      .expect(302);
    const pending = await Contact.create({
      userFrom: other._id,
      userTo: member._id,
      confirmed: false,
    });
    await request(app)
      .put(`/api/mobile/v0/blocked-users/${other.username}`)
      .set(authenticated)
      .expect(200);
    expect(await Contact.findById(pending._id)).not.to.exist;
    const blocked = await request(app)
      .get('/api/mobile/v0/blocked-users')
      .set(authenticated)
      .expect(200);
    expect(
      blocked.body.map((user: { username: string }) => user.username),
    ).toEqual([other.username]);
    const hidden = await request(app)
      .get('/api/mobile/v0/members?search=Search')
      .set(authenticated)
      .expect(200);
    expect(hidden.body).toEqual([]);
    await request(app)
      .delete(`/api/mobile/v0/blocked-users/${other.username}`)
      .set(authenticated)
      .expect(200);
    expect((await User.findById(member.id)).blocked).toHaveLength(0);
  });

  it('keeps search unread and acknowledges only messages addressed to the reader', async function () {
    const otherMember = await new User({
      username: 'messagetraveller',
      firstName: 'Message',
      lastName: 'Traveller',
      email: 'message.traveller@example.org',
      password: 'strong-password',
      provider: 'local',
      public: true,
      displayName: 'Message Traveller',
      roles: ['user'],
    }).save();
    const incoming = await new Message({
      userFrom: otherMember.id,
      userTo: member.id,
      content: 'An incoming example.',
    }).save();
    const outgoing = await new Message({
      userFrom: member.id,
      userTo: otherMember.id,
      content: 'An outgoing example.',
    }).save();
    const thread = await new Thread({
      userFrom: otherMember.id,
      userTo: member.id,
      message: incoming.id,
    }).save();
    const signin = await request(app)
      .post('/api/mobile/v0/auth/signin')
      .send(credentials)
      .expect(200);
    const authenticated = {
      Authorization: `Bearer ${signin.body.accessToken}`,
      'X-Trustroots-Request': '1',
    };

    const search = await request(app)
      .get(`/api/mobile/v0/messages/${otherMember.id}?markRead=false`)
      .set(authenticated)
      .expect(200);
    expect(search.body).toHaveLength(2);
    expect((await Thread.findById(thread.id)).read).toBe(false);
    expect((await Message.findById(incoming.id)).read).toBe(false);

    // Make the incoming message the latest before opening the conversation.
    await Message.updateOne(
      { _id: incoming.id },
      { created: new Date(Date.now() + 1000) },
    );
    await request(app)
      .get(`/api/mobile/v0/messages/${otherMember.id}`)
      .set(authenticated)
      .expect(200);
    expect((await Thread.findById(thread.id)).read).toBe(true);
    const acknowledged = await request(app)
      .post('/api/mobile/v0/messages-read')
      .set(authenticated)
      .send({ messageIds: [incoming.id, outgoing.id] })
      .expect(200);
    expect(acknowledged.headers['set-cookie']).not.to.exist;
    expect(acknowledged.headers['cache-control']).toBe('no-store');
    expect((await Message.findById(incoming.id)).read).toBe(true);
    expect((await Message.findById(outgoing.id)).read).toBe(false);
  });

  it('preserves both mobile history formats and the session after a blocked send', async () => {
    const peer = await new User({
      username: 'welcometraveller',
      firstName: 'Welcome',
      lastName: 'Traveller',
      email: 'welcome.traveller@example.org',
      password: 'strong-password',
      provider: 'local',
      public: true,
      displayName: 'Welcome Traveller',
      roles: ['user'],
      blocked: [member.id],
    }).save();
    await new Message({
      userFrom: member.id,
      userTo: peer.id,
      content: 'Welcome aboard!',
    }).save();
    const signin = await request(app)
      .post('/api/mobile/v0/auth/signin')
      .send(credentials)
      .expect(200);
    const authenticated = {
      Authorization: `Bearer ${signin.body.accessToken}`,
      'X-Trustroots-Request': '1',
    };
    const path = `/api/mobile/v0/messages/${peer.id}`;
    const legacy = await request(app).get(path).set(authenticated).expect(200);
    expect(legacy.body).toHaveLength(1);
    expect(legacy.body[0].userTo).toEqual({
      _id: peer.id,
      username: peer.username,
      displayName: peer.displayName,
    });
    const denied = await request(app)
      .post('/api/mobile/v0/messages')
      .set(authenticated)
      .send({ userTo: peer.id, content: 'A stale reply' })
      .expect(409);
    expect(denied.body.error).toBe('conversation-read-only');
    const page = await request(app)
      .get(`${path}?includeHostingReplyStatus=true`)
      .set(authenticated)
      .expect(200);
    expect(page.body).toMatchObject({
      readOnly: true,
      messages: legacy.body,
      hasUnansweredHostingMessage: false,
      hostingRequest: null,
    });
    const incoming = await new Message({
      userFrom: peer.id,
      userTo: member.id,
      content: 'Earlier reply',
    }).save();
    const thread = await new Thread({
      userFrom: peer.id,
      userTo: member.id,
      message: incoming.id,
    }).save();
    // iOS loads without acknowledging, then clears the badge for the opened page.
    const history = await request(app)
      .get(`${path}?markRead=false&includeHostingReplyStatus=true`)
      .set(authenticated)
      .expect(200);
    expect(history.body.readOnly).toBe(true);
    expect((await Thread.findById(thread.id)).read).toBe(false);
    await request(app)
      .post('/api/mobile/v0/messages-read')
      .set(authenticated)
      .send({ messageIds: [incoming.id] })
      .expect(200);
    expect((await Thread.findById(thread.id)).read).toBe(true);
    expect(
      (await Message.findById(incoming.id).select('+privatelyRead')).toObject(),
    ).toMatchObject({
      read: false,
      privatelyRead: true,
    });
    await User.updateOne({ _id: member.id }, { blocked: [peer.id] });
    const blocked = await request(app)
      .get('/api/mobile/v0/blocked-users')
      .set(authenticated)
      .expect(200);
    expect(blocked.body).toMatchObject([
      { username: peer.username, hasConversation: true },
    ]);
  });

  it('provides hosting context through the authenticated mobile API', async function () {
    const signin = await request(app)
      .post('/api/mobile/v0/auth/signin')
      .send(credentials)
      .expect(200);
    const response = await request(app)
      .get(`/api/mobile/v0/messages-hosting?userTo=${member.id}`)
      .set('Authorization', `Bearer ${signin.body.accessToken}`)
      .expect(200, { description: '', acknowledgementRequired: false });
    expect(response.headers['cache-control']).toBe('no-store');
    expect(response.headers['set-cookie']).not.to.exist;
  });

  it('rejects malformed or unbounded message acknowledgements', async function () {
    const signin = await request(app)
      .post('/api/mobile/v0/auth/signin')
      .send(credentials)
      .expect(200);
    for (const messageIds of [
      undefined,
      'not-an-array',
      [],
      [123],
      ['not-an-id'],
      Array(101).fill(member.id),
    ]) {
      await request(app)
        .post('/api/mobile/v0/messages-read')
        .set('Authorization', `Bearer ${signin.body.accessToken}`)
        .send({ messageIds })
        .expect(400);
    }
  });

  it("does not return another member's account details in a bearer profile", async function () {
    const otherMember = new User({
      public: true,
      firstName: 'Other',
      lastName: 'Member',
      displayName: 'Other Member',
      email: 'other.member@example.org',
      username: 'othermobilemember',
      nostrNpub: 'npub1exampleother',
      password: 'strong-password',
      provider: 'local',
      roles: ['user'],
      newsletter: true,
    });
    await otherMember.save();
    const signin = await request(app)
      .post('/api/mobile/v0/auth/signin')
      .send(credentials)
      .expect(200);

    const response = await request(app)
      .get(`/api/mobile/v0/profiles/${otherMember.username}`)
      .set('Authorization', `Bearer ${signin.body.accessToken}`)
      .expect(200);

    expect(response.body.profile).not.toHaveProperty('nostrNpub');
    expect(response.body.profile).not.toHaveProperty('email');
    expect(response.body.profile.emailTemporary).not.to.exist;
    expect(response.body.profile.newsletter).not.to.exist;
  });

  it('rejects malformed bearer tokens without accepting prefixes', async function () {
    const response = await request(app)
      .get('/api/mobile/v0/me')
      .set('Authorization', 'Bearer not-a-mobile-token')
      .expect(401);

    expect(response.body.code).toBe('authentication_required');
    expect(response.headers['cache-control']).toBe('no-store');
  });

  it('revokes a session when a rotated refresh token is replayed', async function () {
    const signin = await request(app)
      .post('/api/mobile/v0/auth/signin')
      .send(credentials)
      .expect(200);

    const refreshed = await request(app)
      .post('/api/mobile/v0/auth/refresh')
      .send({ refreshToken: signin.body.refreshToken })
      .expect(200);

    expect(refreshed.body.accessToken).toMatch(tokenPattern);
    expect(refreshed.body.refreshToken).toMatch(tokenPattern);
    expect(refreshed.body.accessToken).not.toBe(signin.body.accessToken);
    expect(refreshed.body.refreshToken).not.toBe(signin.body.refreshToken);
    expect(refreshed.headers['cache-control']).toBe('no-store');
    await request(app)
      .get('/api/mobile/v0/me')
      .set('Authorization', `Bearer ${refreshed.body.accessToken}`)
      .expect(200);

    const rejected = await request(app)
      .post('/api/mobile/v0/auth/refresh')
      .send({ refreshToken: signin.body.refreshToken })
      .expect(401);
    expect(rejected.body.code).toBe('authentication_required');

    await request(app)
      .get('/api/mobile/v0/me')
      .set('Authorization', `Bearer ${refreshed.body.accessToken}`)
      .expect(401);
    await request(app)
      .post('/api/mobile/v0/auth/refresh')
      .send({ refreshToken: refreshed.body.refreshToken })
      .expect(401);
  });

  it('rejects an expired refresh token without changing the session', async function () {
    const signin = await request(app)
      .post('/api/mobile/v0/auth/signin')
      .send(credentials)
      .expect(200);
    const refreshExpiresAt = new Date(Date.now() + 60_000);
    await MobileSession.updateOne({ user: member._id }, { refreshExpiresAt });
    const before = await MobileSession.findOne({
      user: member._id,
    }).lean<SessionHashes>();

    const clock = vi.useFakeTimers({
      now: refreshExpiresAt.getTime() + 1,
      toFake: ['Date'],
    });
    let rejected: request.Response;
    try {
      rejected = await request(app)
        .post('/api/mobile/v0/auth/refresh')
        .send({ refreshToken: signin.body.refreshToken })
        .expect(401);
    } finally {
      clock.useRealTimers();
    }

    const after = await MobileSession.findOne({
      user: member._id,
    }).lean<SessionHashes>();
    expect(rejected.body.code).toBe('authentication_required');
    expect(after!.accessTokenHash).toBe(before!.accessTokenHash);
    expect(after!.refreshTokenHash).toBe(before!.refreshTokenHash);
  });

  it('rejects a suspended member before changing refresh tokens', async function () {
    const signin = await request(app)
      .post('/api/mobile/v0/auth/signin')
      .send(credentials)
      .expect(200);
    const before = await MobileSession.findOne({
      user: member._id,
    }).lean<SessionHashes>();
    await User.updateOne({ _id: member._id }, { roles: ['suspended'] });

    const rejected = await request(app)
      .post('/api/mobile/v0/auth/refresh')
      .send({ refreshToken: signin.body.refreshToken })
      .expect(401);

    const after = await MobileSession.findOne({
      user: member._id,
    }).lean<SessionHashes>();
    expect(rejected.body.code).toBe('authentication_required');
    expect(after!.accessTokenHash).toBe(before!.accessTokenHash);
    expect(after!.refreshTokenHash).toBe(before!.refreshTokenHash);
  });

  it('rejects a suspended member at sign-in', async function () {
    await User.updateOne({ _id: member._id }, { roles: ['suspended'] });

    const rejected = await request(app)
      .post('/api/mobile/v0/auth/signin')
      .send(credentials)
      .expect(401);

    expect(rejected.body.code).toBe('authentication_required');
    expect(await MobileSession.countDocuments({ user: member._id })).toBe(0);
  });

  it('revokes an access token on sign-out', async function () {
    const signin = await request(app)
      .post('/api/mobile/v0/auth/signin')
      .send(credentials)
      .expect(200);

    await request(app)
      .post('/api/mobile/v0/auth/signout')
      .set('X-Trustroots-Request', '1')
      .set('Authorization', `Bearer ${signin.body.accessToken}`)
      .expect(204);

    const rejected = await request(app)
      .get('/api/mobile/v0/me')
      .set('Authorization', `Bearer ${signin.body.accessToken}`)
      .expect(401);
    expect(rejected.body.code).toBe('authentication_required');
  });

  it('rejects an expired access token', async function () {
    const signin = await request(app)
      .post('/api/mobile/v0/auth/signin')
      .send(credentials)
      .expect(200);
    await MobileSession.updateOne(
      { user: member._id },
      { accessExpiresAt: new Date(Date.now() - 1000) },
    );

    const rejected = await request(app)
      .get('/api/mobile/v0/me')
      .set('Authorization', `Bearer ${signin.body.accessToken}`)
      .expect(401);
    expect(rejected.body.code).toBe('authentication_required');
  });
});
