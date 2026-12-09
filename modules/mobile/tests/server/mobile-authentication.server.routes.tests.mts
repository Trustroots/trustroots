import request from 'supertest';
import mongoose from 'mongoose';
import should from 'should';
import sinon from 'sinon';
import { finalizeEvent, getPublicKey, nip19 } from 'nostr-tools';
import express from '../../../../config/lib/express.mts';
import * as utils from '../../../../testutils/server/data.server.testutil.mts';
import { consume } from '../../../core/server/services/targeted-request-limits.server.service.mts';

const User = mongoose.model('User');
const MobileSession = mongoose.model('MobileSession');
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

    response.body.contractVersion.should.equal('v0');
    response.body.buildVersion.should.match(/^v0\.1-\d{8}-\d{4}$/);
    response.body.startedAt.should.equal(app.locals.appSettings.time);
    should.not.exist(response.body.revision);
    response.headers['cache-control'].should.equal('no-store');
    response.headers.pragma.should.equal('no-cache');

    app.locals.appSettings.commit = originalCommit;
  });

  it('signs in with an opaque token pair and returns the member email', async function () {
    const response = await request(app)
      .post('/api/mobile/v0/auth/signin')
      .send(credentials)
      .expect(200);

    response.body.accessToken.should.match(/^[a-f0-9]{64}$/);
    response.body.refreshToken.should.match(/^[a-f0-9]{64}$/);
    response.headers['cache-control'].should.equal('no-store');
    response.headers.pragma.should.equal('no-cache');
    should.not.exist(response.headers['set-cookie']);
    response.body.member.should.deepEqual({
      id: member._id.toString(),
      username: member.username,
      displayName: member.displayName,
      public: true,
      email: member.email,
      newsletter: false,
    });
    should.not.exist(response.body.member.password);

    const storedSession = await MobileSession.findOne({ user: member._id });
    storedSession.accessTokenHash.should.not.equal(response.body.accessToken);
    storedSession.refreshTokenHash.should.not.equal(response.body.refreshToken);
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
    response.body.code.should.equal('web_sign_in_required');
    should.not.exist(response.body.accessToken);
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

    response.body.signinChallenge.difficulty.should.equal(14);
    response.body.signinChallenge.token.should.be.a.String();
    (await MobileSession.countDocuments({ user: member._id })).should.equal(0);
  });

  it('rejects incorrect credentials without revealing which part failed', async function () {
    const response = await request(app)
      .post('/api/mobile/v0/auth/signin')
      .send({ username: credentials.username, password: 'not-the-password' })
      .expect(401);

    response.body.message.should.equal('Mobile authentication is required.');
    response.body.code.should.equal('authentication_required');
  });

  it('rate limits repeated rejected sign-in attempts', async function () {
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

    response.body.code.should.equal('rate_limited');
    response.headers['retry-after'].should.equal('900');
    const storedAttempt = await MobileAuthenticationAttempt.findOne({}).lean<{
      count: number;
    }>();
    storedAttempt!.count.should.equal(11);
  });

  it('atomically rate limits parallel rejected sign-in attempts', async function () {
    const responses = await Promise.all(
      Array.from({ length: 20 }, function () {
        return request(app).post('/api/mobile/v0/auth/signin').send({
          username: credentials.username,
          password: 'not-the-password',
        });
      }),
    );

    responses
      .filter(function (response) {
        return response.status === 401;
      })
      .length.should.equal(10);
    responses
      .filter(function (response) {
        return response.status === 429;
      })
      .length.should.equal(10);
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

    response.body.member.username.should.equal(member.username);
    response.body.member.email.should.equal(member.email);
    response.headers['cache-control'].should.equal('no-store');
    should.exist((await User.findById(member._id)).seen);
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

    response.body.profile.id.should.equal(member._id.toString());
    response.body.profile.username.should.equal(member.username);
    response.body.profile.tagline.should.equal(member.tagline);
    response.body.profile.nostrNpub.should.equal(member.nostrNpub);
    response.body.profile.languages.should.deepEqual(['eng']);
    response.body.profile.replyRate.should.equal('100%');
    response.body.profile.replyTime.should.equal('2 hours');
    response.body.profile.member.should.deepEqual([]);
    should.not.exist(response.body.profile.password);
    should.not.exist(response.body.profile.roles);
    response.headers['cache-control'].should.equal('no-store');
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
    circles.headers['cache-control'].should.equal('no-store');
    circles.body.should.be.an.Array();

    const memberships = await request(app)
      .get('/api/mobile/v0/memberships')
      .set(authenticated)
      .expect(200);
    memberships.headers['cache-control'].should.equal('no-store');
    memberships.body.should.deepEqual([]);

    const membershipPath = `/api/mobile/v0/memberships/${tribe.id}`;
    const joined = await request(app)
      .post(membershipPath)
      .set(authenticated)
      .expect(200);
    joined.body.tribe.count.should.equal(1);

    const left = await request(app)
      .delete(membershipPath)
      .set(authenticated)
      .expect(200);
    left.body.tribe.count.should.equal(0);
  });

  it('does not allow cookie-free access to mobile offer resources', async function () {
    const response = await request(app)
      .get('/api/mobile/v0/offers')
      .expect(401);

    response.body.code.should.equal('authentication_required');
  });

  it('does not allow cookie-free access to contacts or experiences', async function () {
    const contactResponse = await request(app)
      .get(`/api/mobile/v0/contacts/${member._id}`)
      .expect(401);
    const experienceResponse = await request(app)
      .get(`/api/mobile/v0/experiences?userTo=${member._id}`)
      .expect(401);

    contactResponse.body.code.should.equal('authentication_required');
    experienceResponse.body.code.should.equal('authentication_required');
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
      response.body.code.should.equal('authentication_required');
    }

    const protectedWrites: {
      method: 'put' | 'post' | 'delete';
      path: string;
    }[] = [
      { method: 'put', path: '/api/mobile/v0/blocked-users/traveller' },
      { method: 'delete', path: '/api/mobile/v0/blocked-users/traveller' },
      { method: 'post', path: '/api/mobile/v0/messages-read' },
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
      response.body.code.should.equal('authentication_required');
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
    contacts.body.should.deepEqual([]);

    await request(app)
      .get(`/api/mobile/v0/experiences/with/${member._id}`)
      .set(authenticated)
      .expect(404);

    const messages = await request(app)
      .get(`/api/mobile/v0/messages/${member._id}`)
      .set(authenticated)
      .expect(200);
    messages.body.should.deepEqual([]);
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

    response.body.tagline.should.equal('Updated from the native app.');
    should.not.exist(response.headers['set-cookie']);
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
    should.not.exist(challenge.headers['set-cookie']);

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
    duplicate.body.message.should.match(/already in use/);
    await User.deleteOne({ _id: otherMember._id });

    const linked = await request(app)
      .put(profilePath)
      .set(auth)
      .send({ nostrNpub, nostrProof })
      .expect(200);
    linked.body.nostrNpub.should.equal(nostrNpub);

    await request(app)
      .put(profilePath)
      .set(auth)
      .send({ nostrNpub: '' })
      .expect(200);
    const profile = await request(app)
      .get(`/api/mobile/v0/profiles/${member.username}`)
      .set(auth)
      .expect(200);
    should.equal(profile.body.profile.nostrNpub, null);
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
    search.body
      .some(
        (result: { username: string }) => result.username === other.username,
      )
      .should.equal(true);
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
    connected.body
      .map((result: { username: string }) => result.username)
      .should.deepEqual([other.username]);
    await confirmedContact.deleteOne();
    const hosting = await request(app)
      .get(`/api/mobile/v0/offers-by/${other.id}?types=host`)
      .set(authenticated)
      .expect(200);
    hosting.body
      .map((result: { _id: string }) => result._id)
      .should.deepEqual([offer.id]);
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
    should.not.exist(await Contact.findById(pending._id));
    const blocked = await request(app)
      .get('/api/mobile/v0/blocked-users')
      .set(authenticated)
      .expect(200);
    blocked.body
      .map((user: { username: string }) => user.username)
      .should.deepEqual([other.username]);
    const hidden = await request(app)
      .get('/api/mobile/v0/members?search=Search')
      .set(authenticated)
      .expect(200);
    hidden.body.should.deepEqual([]);
    await request(app)
      .delete(`/api/mobile/v0/blocked-users/${other.username}`)
      .set(authenticated)
      .expect(200);
    (await User.findById(member.id)).blocked.should.have.length(0);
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
    search.body.should.have.length(2);
    (await Thread.findById(thread.id)).read.should.equal(false);
    (await Message.findById(incoming.id)).read.should.equal(false);

    // Make the incoming message the latest before opening the conversation.
    await Message.updateOne(
      { _id: incoming.id },
      { created: new Date(Date.now() + 1000) },
    );
    await request(app)
      .get(`/api/mobile/v0/messages/${otherMember.id}`)
      .set(authenticated)
      .expect(200);
    (await Thread.findById(thread.id)).read.should.equal(true);
    const acknowledged = await request(app)
      .post('/api/mobile/v0/messages-read')
      .set(authenticated)
      .send({ messageIds: [incoming.id, outgoing.id] })
      .expect(200);
    should.not.exist(acknowledged.headers['set-cookie']);
    acknowledged.headers['cache-control'].should.equal('no-store');
    (await Message.findById(incoming.id)).read.should.equal(true);
    (await Message.findById(outgoing.id)).read.should.equal(false);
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
    response.headers['cache-control'].should.equal('no-store');
    should.not.exist(response.headers['set-cookie']);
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

    response.body.profile.should.not.have.property('nostrNpub');
    response.body.profile.should.not.have.property('email');
    should.not.exist(response.body.profile.emailTemporary);
    should.not.exist(response.body.profile.newsletter);
  });

  it('rejects malformed bearer tokens without accepting prefixes', async function () {
    const response = await request(app)
      .get('/api/mobile/v0/me')
      .set('Authorization', 'Bearer not-a-mobile-token')
      .expect(401);

    response.body.code.should.equal('authentication_required');
    response.headers['cache-control'].should.equal('no-store');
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

    refreshed.body.accessToken.should.not.equal(signin.body.accessToken);
    refreshed.body.refreshToken.should.not.equal(signin.body.refreshToken);
    refreshed.headers['cache-control'].should.equal('no-store');

    const rejected = await request(app)
      .post('/api/mobile/v0/auth/refresh')
      .send({ refreshToken: signin.body.refreshToken })
      .expect(401);
    rejected.body.code.should.equal('authentication_required');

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

    const clock = sinon.useFakeTimers({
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
      clock.restore();
    }

    const after = await MobileSession.findOne({
      user: member._id,
    }).lean<SessionHashes>();
    rejected.body.code.should.equal('authentication_required');
    after!.accessTokenHash.should.equal(before!.accessTokenHash);
    after!.refreshTokenHash.should.equal(before!.refreshTokenHash);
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
    rejected.body.code.should.equal('authentication_required');
    after!.accessTokenHash.should.equal(before!.accessTokenHash);
    after!.refreshTokenHash.should.equal(before!.refreshTokenHash);
  });

  it('rejects a suspended member at sign-in', async function () {
    await User.updateOne({ _id: member._id }, { roles: ['suspended'] });

    const rejected = await request(app)
      .post('/api/mobile/v0/auth/signin')
      .send(credentials)
      .expect(401);

    rejected.body.code.should.equal('authentication_required');
    (await MobileSession.countDocuments({ user: member._id })).should.equal(0);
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
    rejected.body.code.should.equal('authentication_required');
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
    rejected.body.code.should.equal('authentication_required');
  });
});
