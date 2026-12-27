import { expect } from 'vitest';
import request from 'supertest';
import mongoose from 'mongoose';
import express from '../../../../config/lib/express.mts';
import * as utils from '../../../../testutils/server/data.server.testutil.mts';
import { catchJobs } from '../../../../testutils/server/server.testutil.mts';

const Contact = mongoose.model('Contact');
const Offer = mongoose.model('Offer');
const Tribe = mongoose.model('Tribe');

let app: Awaited<ReturnType<typeof express.init>>;
let users: Awaited<ReturnType<typeof utils.saveUsers>>;
let accessToken: string;
let password: string;

async function signIn() {
  const response = await request(app)
    .post('/api/mobile/v0/auth/signin')
    .send({ username: users[0].username, password })
    .expect(200);
  accessToken = response.body.accessToken;
}

function mobileRequest(
  method: 'get' | 'post' | 'put' | 'delete',
  path: string,
) {
  return request(app)
    [method](path)
    .set('Authorization', `Bearer ${accessToken}`)
    .set('X-Trustroots-Request', '1');
}

describe('Mobile aliases for existing member features', function () {
  const jobs = catchJobs<{ subject: string; to: { address: string } }>();
  before(async function () {
    app = await express.init(mongoose.connection);
  });

  beforeEach(async function () {
    const generated = utils.generateUsers(2, { public: true });
    password = generated[0].password;
    users = await utils.saveUsers(generated);
    await signIn();
  });

  afterEach(utils.clearDatabase);

  it('loads a mini member through bearer authentication', async function () {
    const response = await mobileRequest(
      'get',
      `/api/mobile/v0/members/${users[1]._id}`,
    ).expect(200);

    expect(response.body._id).toBe(users[1]._id.toString());
    expect(response.headers['set-cookie']).not.to.exist;
  });

  it('requests a contact once through the signed-in mobile account', async function () {
    const path = '/api/mobile/v0/contact';
    const body = {
      friendUserId: users[1]._id.toString(),
      message: 'We met at the park.',
    };
    const response = await mobileRequest('post', path).send(body).expect(200);
    expect(response.headers['set-cookie']).not.to.exist;
    expect(response.headers['cache-control']).toContain('no-store');

    await mobileRequest('post', path).send(body).expect(409);
    const confirmations = jobs.filter(
      job => job.data.subject === 'Confirm contact',
    );
    expect(confirmations).toHaveLength(1);
    expect(confirmations[0].data.to.address).toBe(users[1].email);
    expect(
      await Contact.countDocuments({
        userFrom: users[0]._id,
        userTo: users[1]._id,
        confirmed: false,
      }),
    ).toBe(1);
  });

  it('loads and removes a contact through bearer aliases', async function () {
    const contact = await new Contact({
      userFrom: users[0]._id,
      userTo: users[1]._id,
      confirmed: true,
    }).save();

    const loaded = await mobileRequest(
      'get',
      `/api/mobile/v0/contact-by/${users[1]._id}`,
    ).expect(200);
    expect(loaded.body._id).toBe(contact._id.toString());

    await mobileRequest(
      'delete',
      `/api/mobile/v0/contact/${contact._id}`,
    ).expect(200);
    expect(await Contact.findById(contact._id)).not.to.exist;
  });

  it('returns unified push configuration without a browser session', async function () {
    const response = await mobileRequest(
      'get',
      '/api/mobile/v0/users/unified-push',
    ).expect(200);

    expect(response.body).toHaveProperty('enabled');
    expect(response.headers['set-cookie']).not.to.exist;
  });

  it('accepts a test alert request through bearer authentication', async function () {
    await mobileRequest('post', '/api/mobile/v0/users/unified-push/test')
      .send({ endpoint: 'https://ntfy.sh/unregistered-test-device' })
      .expect(404);
  });

  it('serves the homepage connection discovery through the bearer route', async function () {
    const path = '/api/mobile/v0/connections';
    await request(app).get(path).expect(401);

    const [meeting] = await utils.saveUsers(
      utils.generateUsers(1, { public: true }),
    );
    const host = users[1];
    host.seen = new Date();
    await host.save();
    await Contact.create(
      [host, meeting].map(member => ({
        userFrom: users[0]._id,
        userTo: member._id,
        confirmed: true,
      })),
    );
    const hostPin = [40.001, 6.001];
    const meetingPin = [41.001, 7.001];
    await Offer.collection.insertMany([
      {
        user: host._id,
        type: 'host',
        status: 'yes',
        location: [40, 6],
        locationFuzzy: hostPin,
        updated: new Date(),
      },
      {
        user: meeting._id,
        type: 'host',
        status: 'no',
        meetingStatus: 'yes',
        location: [41, 7],
        locationFuzzy: meetingPin,
        updated: new Date(),
      },
    ]);

    const response = await mobileRequest('get', path)
      .expect('Cache-Control', 'private, no-store')
      .expect(200);
    expect(response.headers['set-cookie']).not.to.exist;
    expect(response.body.recent[0].username).toBe(host.username);
    expect(response.body.recent[0].activity).toBe('today');
    expect(response.body.recent[0].seen).not.to.exist;
    expect(response.body.hosts).toEqual([
      {
        _id: host._id.toString(),
        username: host.username,
        displayName: host.displayName,
        location: hostPin,
      },
    ]);
    expect(response.body.meetings).toEqual([
      {
        _id: meeting._id.toString(),
        username: meeting.username,
        displayName: meeting.displayName,
        location: meetingPin,
      },
    ]);
  });

  it('loads a circle and its members through bearer aliases', async function () {
    const tribe = await new Tribe({
      slug: 'sample-circle',
      label: 'Sample Circle',
      public: true,
    }).save();
    users[0].member = [{ tribe: tribe._id, since: new Date() }];
    await users[0].save();

    const circle = await mobileRequest(
      'get',
      `/api/mobile/v0/circles/${tribe.slug}`,
    ).expect(200);
    expect(circle.body.slug).toBe(tribe.slug);

    const members = await mobileRequest(
      'get',
      `/api/mobile/v0/circles/${tribe.slug}/members`,
    ).expect(200);
    for (const key of ['contacts', 'recommenders', 'active'])
      expect(members.body).toHaveProperty(key);
  });

  it('creates and updates an offer through bearer aliases', async function () {
    await mobileRequest('post', '/api/mobile/v0/offers')
      .send({
        type: 'host',
        status: 'yes',
        description: 'A fictional hosting offer',
        location: [1, 1],
      })
      .expect(200);

    const offer = await Offer.findOne({ user: users[0]._id });
    expect(offer).to.exist;

    await mobileRequest('put', `/api/mobile/v0/offers/${offer._id}`)
      .send({ description: 'An updated fictional offer', location: [1, 1] })
      .expect(200);
    const updated = await Offer.findById(offer._id);
    expect(updated.description).toBe('An updated fictional offer');
  });
});
