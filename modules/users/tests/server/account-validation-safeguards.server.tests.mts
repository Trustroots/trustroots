import { expect } from 'vitest';
import request from 'supertest';
import mongoose from 'mongoose';
import express from '../../../../config/lib/express.mts';
import config from '../../../../config/config.mts';
import defaults from '../../../../config/env/default.mts';
import * as utils from '../../../../testutils/server/data.server.testutil.mts';
import * as testutils from '../../../../testutils/server/server.testutil.mts';
import type {
  UserModel,
  UserRecord,
} from '../../../../testutils/server/model-contracts.mts';

const User = mongoose.model<UserRecord, UserModel>('User');
function assertPresent<T>(value: T | null | undefined): asserts value is T {
  expect(value).to.exist;
  if (value === null || value === undefined)
    throw new Error('Expected a value');
}
function present<T>(value: T | null | undefined): T {
  assertPresent(value);
  return value;
}
const reservedNames = [
  'about',
  'abuse',
  'contact',
  'contacts',
  'contribute',
  'faq',
  'foundation',
  'help',
  'hosting',
  'inbox',
  'legal',
  'media',
  'messages',
  'nip05',
  'nostr',
  'npub',
  'nsec',
  'offer',
  'offers',
  'privacy',
  'relay',
  'rules',
  'safety',
  'search',
  'staff',
  'statistics',
  'team',
  'volunteering',
];
function member(): import('../../../../testutils/common/data.common.testutil.mts').ServerUserFixture & {
  provider: string;
} {
  return {
    firstName: 'Amina',
    lastName: 'Vale',
    username: 'samplemember',
    email: 'sample-member@example.org',
    password: 'M3@n.jsI$Aw3$0m3',
    provider: 'local',
    public: true,
    languages: [],
    roles: ['user'],
  };
}
describe('Account validation safeguards', function () {
  let app: Awaited<ReturnType<typeof express.init>>;
  const jobs = testutils.catchJobs();
  before(async function () {
    app = await express.init(mongoose.connection);
  });
  afterEach(utils.clearDatabase);
  for (const username of reservedNames) {
    it(
      'reserves ' + username + ' in configuration and signup',
      async function () {
        expect(defaults.illegalStrings).toContain(username);
        expect(config.illegalStrings).toContain(username);
        const validation = await request(app)
          .post('/api/auth/signup/validate')
          .send({
            username,
          })
          .expect(200);
        expect(validation.body.valid).toBe(false);
        expect(validation.body.message).toBe('Username is not available.');
        await request(app)
          .post('/api/auth/signup')
          .send({
            ageConfirmed: true,
            ...member(),
            username,
          })
          .expect(400);
        expect(
          await User.findOne({
            username,
          }),
        ).not.to.exist;
      },
    );
  }
  it('preserves profile changes for an existing reserved username', async function () {
    const [user] = await utils.saveUsers([member()]);
    await User.updateOne(
      {
        _id: user._id,
      },
      {
        $set: {
          username: 'nostr',
        },
      },
    );
    const agent = request.agent(app);
    await utils.signIn(
      {
        ...member(),
        username: 'nostr',
      },
      agent,
    );
    for (const body of [
      {
        lastName: 'River',
      },
      {
        username: 'nostr',
        lastName: 'River',
      },
    ]) {
      await agent.put('/api/users').send(body).expect(200);
      const saved = await User.findById(user._id);
      assertPresent(saved);
      expect(saved.username).toBe('nostr');
      expect(saved.lastName).toBe('River');
    }
  });
  for (const email of [
    'member@example.org extra',
    {},
    [],
    42,
    0,
    false,
    null,
  ]) {
    it(
      'rejects invalid profile email ' + JSON.stringify(email),
      async function () {
        const [user] = await utils.saveUsers([member()]);
        const agent = request.agent(app);
        await utils.signIn(member(), agent);
        const response = await agent
          .put('/api/users')
          .send({
            email,
          })
          .expect(400);
        expect(response.body.message).toBe(
          'Please enter a valid email address.',
        );
        const saved = await User.findById(user._id);
        assertPresent(saved);
        expect(saved.email).toBe(member().email);
        expect(present(saved.emailTemporary)).toBe('');
      },
    );
  }
  it('keeps an empty email update as an unchanged email', async function () {
    const [user] = await utils.saveUsers([member()]);
    const agent = request.agent(app);
    await utils.signIn(member(), agent);
    await agent
      .put('/api/users')
      .send({
        email: '',
      })
      .expect(200);
    const saved = await User.findById(user._id);
    assertPresent(saved);
    expect(saved.email).toBe(member().email);
  });
  for (const step of ['first', 'second', 'third']) {
    it(
      'acknowledges the disabled ' +
        step +
        ' welcome job without sending email',
      async function () {
        const handler = (
          await import(
            '../../server/jobs/user-welcome-sequence-' +
              step +
              '.server.job.mts'
          )
        ).default;
        let calls = 0;
        const jobCount = jobs.length;
        handler({}, function (err: Error | null) {
          expect(err).not.to.exist;
          calls += 1;
        });
        expect(calls).toBe(1);
        handler({});
        handler({}, null);
        expect(jobs.length).toBe(jobCount);
      },
    );
  }
});
