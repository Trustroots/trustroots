import { expect } from 'vitest';
import type {
  ContactModel,
  ContactRecord,
  Credentials,
  ExperienceModel,
  ExperienceRecord,
  OfferRecord,
  TestAgent,
  TestExpressApp,
  TribeDocument,
  TribeModel,
  TribeRecord,
  UserModelDocument,
  UserModel,
  UserRecord,
} from '../../../../testutils/server/model-contracts.mts';
import request from 'supertest';
import mongoose from 'mongoose';
import sinon from 'sinon';
import express from './../../../../config/lib/express.mts';
import * as utils from '../../../../testutils/server/data.server.testutil.mts';
const User = mongoose.model<UserRecord, UserModel>('User');
const Tribe = mongoose.model<TribeRecord, TribeModel>('Tribe');
const Contact = mongoose.model<ContactRecord, ContactModel>('Contact');
const Offer = mongoose.model<OfferRecord>('Offer');
const Experience = mongoose.model<ExperienceRecord, ExperienceModel>(
  'Experience',
);
/**
 * Globals
 */
let app: TestExpressApp;
let agent: TestAgent;
let credentials: Credentials;
let user: UserModelDocument;
let _user: UserRecord;
let tribe: TribeDocument;
let _tribe: TribeRecord;
let tribeNonPublic: TribeDocument;
let _tribeNonPublic: TribeRecord;
/**
 * User routes tests
 */
describe('Tribe CRUD tests', function () {
  before(function (done) {
    (async () => {
      // Get application
      app = await express.init(mongoose.connection);
      agent = request.agent(app);
      done();
    })().catch(done);
  });
  beforeEach(function (done) {
    // Create user credentials
    credentials = {
      username: 'trusername',
      password: 'M3@n.jsI$Aw3$0m3',
    };
    // Create a new user
    _user = {
      firstName: 'Full',
      lastName: 'Name',
      displayName: 'Full Name',
      email: 'test@test.com',
      username: credentials.username,
      password: credentials.password,
      provider: 'local',
      public: true,
    };
    // Create a new tribe
    _tribe = {
      label: 'Awesome Tribe',
      attribution: 'Photo credits',
      attribution_url: 'http://www.trustroots.org/team',
      image: false,
      tribe: true,
      description: 'Lorem ipsum.',
    };
    // Create a new non-public tribe
    _tribeNonPublic = {
      label: 'Non-public Tribe',
      tribe: true,
      public: false,
    };
    user = new User(_user);
    tribe = new Tribe(_tribe);
    tribeNonPublic = new Tribe(_tribeNonPublic);
    // Save a user to the test db
    user
      .save()
      .then(() => {
        tribe
          .save()
          .then(() => {
            tribeNonPublic
              .save()
              .then(() => {
                done(null);
              })
              .catch(done);
          })
          .catch(done);
      })
      .catch(done);
  });
  afterEach(utils.clearDatabase);

  it('shares the circle request limit across routes for each client', async () => {
    const clientAddressHeader = '!~Passenger-Client-Address';
    const clientAddress = '2001:db8:1234::1';
    for (let count = 0; count < 120; count += 1) {
      await request(app)
        .get('/api/tribes')
        .set(clientAddressHeader, clientAddress)
        .expect(200);
    }

    const detail = `/api/tribes/${tribe.slug}`;
    const findBySlug = sinon.spy(Tribe, 'findOne');
    try {
      for (const path of [
        '/api/tribes',
        '/api/tribes/discovery/connections',
        `${detail}/members`,
        detail,
      ]) {
        await request(app)
          .get(path)
          .set(clientAddressHeader, '2001:db8:1234::2')
          .expect('Retry-After', /^\d+$/)
          .expect(429);
      }
      await request(app)
        .patch(detail)
        .set(clientAddressHeader, clientAddress)
        .send({ description: 'Sample circle' })
        .expect(429);
      sinon.assert.notCalled(findBySlug);
    } finally {
      findBySlug.restore();
    }

    await request(app)
      .get(detail)
      .set(clientAddressHeader, '2001:db8:5678::1')
      .expect(200);
  });

  it('accepts requests when no client address is available', async () => {
    const appWithoutClientAddress = await express.init(mongoose.connection);
    Object.defineProperty(appWithoutClientAddress.request, 'ip', {
      value: undefined,
    });
    await request(appWithoutClientAddress).get('/api/tribes').expect(200);
  });

  it('returns only current, visible organiser identities to signed-in viewers', async () => {
    const organisers = await utils.saveUsersWithCachedPasswords(
      utils.generateUsersWithSharedPassword(7).map((member, index) => ({
        ...member,
        username: `sampleorganiser${index}`,
        public: true,
      })),
    );
    const [
      visible,
      hidden,
      suspended,
      shadowbanned,
      blocker,
      blocked,
      deleted,
    ] = organisers;
    await User.updateOne(
      { _id: visible._id },
      { username: 'renamedorganiser' },
    );
    await User.updateOne({ _id: hidden._id }, { public: false });
    await User.updateOne({ _id: suspended._id }, { roles: ['suspended'] });
    await User.updateOne({ _id: shadowbanned._id }, { roles: ['shadowban'] });
    await User.updateOne({ _id: blocker._id }, { blocked: [user._id] });
    await User.updateOne({ _id: user._id }, { blocked: [blocked._id] });
    await deleted.deleteOne();
    tribe.organiserIds = organisers.map(member => member._id);
    await tribe.save();

    const detail = `/api/tribes/${tribe.slug}`;
    const guest = await request(app).get(detail).expect(200);
    expect(guest.headers['cache-control']).toBe('private, no-store');
    expect(guest.body.organiserIds).not.to.exist;
    expect(guest.body.organisers).not.to.exist;

    await utils.signIn(credentials, agent);
    const member = await agent.get(detail).expect(200);
    expect(member.headers['cache-control']).toBe('private, no-store');
    expect(member.body.organiserIds).not.to.exist;
    expect(member.body.organisers).toEqual([
      { username: 'renamedorganiser', displayName: visible.displayName },
    ]);
    const catalogue = await agent.get('/api/tribes').expect(200);
    expect(catalogue.body[0].organiserIds).not.to.exist;
    expect(catalogue.body[0].organisers).not.to.exist;
    const joined = await agent
      .post(`/api/users/memberships/${tribe._id}`)
      .send({})
      .expect(200);
    expect(joined.body.tribe.organiserIds).not.to.exist;
    expect(joined.body.tribe.organisers).not.to.exist;
  });

  it('allows current organisers to edit only their visible circle details', async () => {
    const path = `/api/tribes/${tribe.slug}`;
    const details = {
      label: 'Example readers',
      description: 'Visit example.org',
    };

    await request(app).patch(path).send(details).expect(403);
    await utils.signIn(credentials, agent);
    await agent.patch(path).send(details).expect(403);
    expect((await agent.get(path).expect(200)).body.canEdit).not.to.exist;

    const previousModified = new Date(0);
    await Tribe.updateOne(
      { _id: tribe._id },
      {
        organiserIds: [new mongoose.Types.ObjectId(), user._id],
        modified: previousModified,
      },
    );
    const otherCircle = await Tribe.create({
      label: 'Example other circle',
      organiserIds: [user._id],
    });
    await Tribe.updateOne(
      { _id: tribeNonPublic._id },
      { organiserIds: [user._id] },
    );
    await agent
      .patch(`/api/tribes/${tribeNonPublic.slug}`)
      .send(details)
      .expect(403);
    const detail = await agent.get(path).expect(200);
    expect(detail.body.canEdit).toBe(true);
    expect(detail.body.organiserIds).not.to.exist;
    expect((await request(app).get(path).expect(200)).body.canEdit).not.to
      .exist;
    expect((await agent.get('/api/tribes').expect(200)).body[0].canEdit).not.to
      .exist;

    await User.updateOne({ _id: user._id }, { public: false });
    const privateViewer = await agent.get(path).expect(200);
    expect(privateViewer.body.canEdit).toBe(true);
    expect(privateViewer.body.organisers).not.to.exist;
    await User.updateOne({ _id: user._id }, { public: true });

    await agent.patch(path).set('X-Trustroots-Request', '1').expect(400);
    const duplicate = await agent
      .patch(path)
      .send({ label: tribeNonPublic.label })
      .expect(400);
    expect(duplicate.body.message).toBe('Tribe exists already.');

    for (const invalid of [
      {},
      { ...details, label: 'x' },
      { ...details, label: ['Example readers'] },
      { ...details, description: 42 },
      { ...details, description: 'x'.repeat(4000) + ' ' },
    ]) {
      await agent.patch(path).send(invalid).expect(400);
    }

    const saved = await agent
      .patch(path)
      .send({
        ...details,
        description:
          '<b>Visit example.org</b><iframe src="about:blank"></iframe>',
        organiserIds: [],
        public: false,
        count: 200,
        slug: 'changed',
      })
      .expect(200);
    expect(saved.headers['cache-control']).toBe('private, no-store');
    expect(saved.body.label).toBe(details.label);
    expect(saved.body.description).toBe('<b>Visit example.org</b>');
    expect(saved.body.slug).toBe(tribe.slug);
    expect(saved.body.count).toBe(tribe.count);
    expect(saved.body.organiserIds).not.to.exist;
    const persisted = await Tribe.findById(tribe._id).orFail().exec();
    expect(persisted.modified!.getTime()).toBeGreaterThan(
      previousModified.getTime(),
    );
    expect((await Tribe.findById(otherCircle._id).orFail().exec()).label).toBe(
      otherCircle.label,
    );
    expect((await agent.get(path).expect(200)).body.canEdit).toBe(true);
    const newDescription = 'x'.repeat(4000);
    const descriptionOnly = await agent
      .patch(path)
      .send({ description: newDescription })
      .expect(200);
    expect(descriptionOnly.body.label).toBe(details.label);
    expect(descriptionOnly.body.description).toBe(newDescription);

    const labelOnly = await agent
      .patch(path)
      .send({ label: 'Example reading club' })
      .expect(200);
    expect(labelOnly.body.label).toBe('Example reading club');
    expect(labelOnly.body.description).toBe(newDescription);

    await User.updateOne({ _id: user._id }, { roles: ['user', 'shadowban'] });
    await agent.patch(path).send(details).expect(403);
    expect((await agent.get(path).expect(200)).body.canEdit).not.to.exist;
    await User.updateOne({ _id: user._id }, { roles: ['user'] });

    await Tribe.updateOne({ _id: tribe._id }, { organiserIds: [] });
    await agent.patch(path).send(details).expect(403);
    const afterRevocation = await agent.get(path).expect(200);
    expect(afterRevocation.body.canEdit).not.to.exist;
    expect(afterRevocation.body.description).toBe(
      descriptionOnly.body.description,
    );
  });

  it('formats stored descriptions consistently in catalogue and detail responses', async () => {
    tribe.description = [
      '<p>Sample <b>formatted</b> <a href="https://example.org/">linked</a> text</p>',
      '<a href="javascript:alert(1)">unsafe</a><iframe src="about:blank"></iframe>',
    ].join('');
    await tribe.save();
    const catalogue = await agent.get('/api/tribes').expect(200);
    const detail = await agent.get(`/api/tribes/${tribe.slug}`).expect(200);
    for (const circle of [catalogue.body[0], detail.body]) {
      expect(circle.description).toBe(
        '<p>Sample <b>formatted</b> <a href="https://example.org/">linked</a> text</p>',
      );
    }
  });
  it('builds catalogue page links with ordinary nested query fields', async () => {
    await new Tribe({
      label: 'Another Sample Circle',
    }).save();
    const response = await agent
      .get(
        '/api/tribes?limit=1&filter[label]=sample&filter[constructor][label]=unused',
      )
      .expect(200);
    expect(response.headers.link).toContain('rel="next"');
    expect(response.headers.link).not.toContain('constructor');
    expect(response.body).toHaveLength(1);
  });
  it('lists only recent, visible members of circles the viewer joined', async () => {
    user.member!.push({ tribe: tribe._id });
    await user.save();
    const createCandidate = (
      username: string,
      attributes: Partial<UserRecord> = {},
    ) =>
      new User({
        ..._user,
        username,
        email: `${username}@example.com`,
        displayName: `Member ${username}`,
        password: 'M3@n.jsI$Aw3$0m3',
        public: true,
        member: [{ tribe: tribe._id }],
        seen: new Date(),
        ...attributes,
      });
    const activeMember = createCandidate('activemember');
    const circleContact = createCandidate('circlecontact');
    const circleRecommender = createCandidate('circlerecommender');
    const oldMember = createCandidate('oldmember', {
      seen: new Date(Date.now() - 32 * 24 * 60 * 60 * 1000),
    });
    const privateMember = createCandidate('privatemember', { public: false });
    const suspendedMember = createCandidate('suspendedmember', {
      roles: ['suspended'],
    });
    const blockedViewerMember = createCandidate('blockedviewermember', {
      blocked: [user._id],
    });
    await Promise.all([
      activeMember.save(),
      circleContact.save(),
      circleRecommender.save(),
      oldMember.save(),
      privateMember.save(),
      suspendedMember.save(),
      blockedViewerMember.save(),
    ]);
    await Contact.create(
      [circleContact, oldMember].map(contact => ({
        userFrom: user._id,
        userTo: contact._id,
        confirmed: true,
      })),
    );
    await Experience.create([
      {
        userFrom: circleRecommender._id,
        userTo: user._id,
        public: true,
        recommend: 'yes',
      },
      {
        userFrom: circleContact._id,
        userTo: user._id,
        public: true,
        recommend: 'yes',
      },
    ]);
    await Offer.collection.insertOne({
      user: circleContact._id,
      type: 'host',
      status: 'yes',
      location: [40, 6],
      locationFuzzy: [40.001, 6.001],
      showOnlyInMyCircles: true,
    });
    await agent.post('/api/auth/signin').send(credentials).expect(200);
    const response = await agent
      .get(`/api/tribes/${tribe.slug}/members`)
      .expect(200);
    expect(
      response.body.contacts.map(
        (member: { username: string }) => member.username,
      ),
    ).toEqual(['circlecontact', 'oldmember']);
    expect(
      response.body.recommenders.map(
        (member: { username: string }) => member.username,
      ),
    ).toEqual(['circlerecommender']);
    expect(
      response.body.active.map(
        (member: { username: string }) => member.username,
      ),
    ).toEqual(['activemember']);
    for (const key of ['_id', 'username', 'displayName'])
      expect(response.body.active[0]).toHaveProperty(key);
    expect(response.body.contacts[0].hosting).toBe(true);
    expect(response.body.contacts[0].activity).toBe('today');
    expect(response.body.contacts[1].activity).toBe('older');
    expect(response.body.contacts[0].locationFuzzy).not.to.exist;
    expect(response.body.active[0].seen).not.to.exist;
  });
  it('lists recent connections separately from visible hosting and meeting connections', async () => {
    await agent.get('/api/tribes/discovery/connections').expect(403);
    user.member!.push({ tribe: tribe._id });
    await user.save();
    const connectionFixture = (
      username: string,
      fields: Partial<
        Pick<UserRecord, 'seen' | 'member' | 'public' | 'blocked'>
      >,
    ) => ({
      firstName: _user.firstName,
      lastName: _user.lastName,
      displayName: _user.displayName,
      provider: _user.provider,
      public: true,
      password: credentials.password,
      username,
      email: `${username}@example.com`,
      ...fields,
    });
    const daysAgo = (days: number) =>
      new Date(Date.now() - days * 24 * 60 * 60 * 1000);
    const [
      newer,
      olderHost,
      restrictedHost,
      hidden,
      blocked,
      expired,
      meeting,
      ...otherContacts
    ] = await utils.saveUsersWithCachedPasswords([
      connectionFixture('recentcontact', { seen: daysAgo(2) }),
      connectionFixture('olderhost', {
        seen: daysAgo(40),
        member: [{ tribe: tribe._id }],
      }),
      connectionFixture('restrictedhost', { seen: daysAgo(12) }),
      connectionFixture('hiddenhost', { public: false, seen: daysAgo(1) }),
      connectionFixture('blockedhost', {
        blocked: [user._id],
        seen: daysAgo(1),
      }),
      connectionFixture('expiredhost', { seen: daysAgo(40) }),
      connectionFixture('oldermeeting', { seen: daysAgo(40) }),
      ...Array.from({ length: 8 }, (_, index) =>
        connectionFixture(`contact${index}`, { seen: daysAgo(13 + index) }),
      ),
    ]);
    await Contact.create(
      [
        newer,
        olderHost,
        hidden,
        blocked,
        expired,
        meeting,
        ...otherContacts,
      ].map(connection => ({
        userFrom: connection._id,
        userTo: user._id,
        confirmed: true,
      })),
    );
    await Experience.create(
      [newer, restrictedHost].map(connection => ({
        userFrom: connection._id,
        userTo: user._id,
        public: true,
        recommend: 'yes' as const,
      })),
    );
    const approximate = [40.001, 6.001];
    await Offer.collection.insertMany(
      [olderHost, restrictedHost, hidden, blocked, expired].map(connection => ({
        user: connection._id,
        type: 'host',
        status: 'yes',
        location: [40, 6],
        locationFuzzy: approximate,
        updated: daysAgo(2),
        showOnlyInMyCircles: [olderHost, restrictedHost].includes(connection),
        ...(connection === expired && { validUntil: daysAgo(1) }),
      })),
    );
    await Offer.collection.insertOne({
      user: olderHost._id,
      type: 'host',
      status: 'maybe',
      location: [42, 6],
      locationFuzzy: [42.001, 6.001],
      updated: daysAgo(45),
    });
    const approximateMeeting = [41.001, 7.001];
    await Offer.collection.insertMany(
      [meeting, olderHost, restrictedHost, hidden, blocked, expired, newer].map(
        connection => ({
          user: connection._id,
          type: 'host',
          status: 'no',
          meetingStatus: connection === newer ? 'maybe' : 'yes',
          location: [41, 7],
          locationFuzzy: approximateMeeting,
          updated: daysAgo(1),
          showOnlyInMyCircles: connection === restrictedHost,
          ...(connection === expired && { validUntil: daysAgo(1) }),
        }),
      ),
    );
    await agent.post('/api/auth/signin').send(credentials).expect(200);
    const response = await agent
      .get('/api/tribes/discovery/connections')
      .expect(200);
    expect(response.headers['cache-control']).toBe('private, no-store');
    expect(
      response.body.recent.map(
        ({ username, activity }: { username: string; activity: string }) => [
          username,
          activity,
        ],
      ),
    ).toEqual([
      ['recentcontact', 'week'],
      ['restrictedhost', 'month'],
      ...otherContacts.slice(0, 7).map(({ username }) => [username, 'month']),
    ]);
    expect(response.body.recent[0].seen).not.to.exist;
    expect(response.body.hosts).toEqual([
      {
        _id: olderHost._id.toString(),
        username: olderHost.username,
        displayName: olderHost.displayName,
        location: approximate,
      },
    ]);
    expect(response.body.meetings).toEqual([
      {
        _id: meeting._id.toString(),
        username: meeting.username,
        displayName: meeting.displayName,
        location: approximateMeeting,
      },
    ]);
  });
  it('filters contacts before applying the result limit and deduplicates pairs', async () => {
    user.member!.push({ tribe: tribe._id });
    await user.save();
    const candidates = Array.from({ length: 21 }, (_, index) => {
      const username = `unrelated${index.toString().padStart(2, '0')}`;
      return {
        ..._user,
        username,
        email: `${username}@example.com`,
        displayName: `A ${username}`,
        password: 'M3@n.jsI$Aw3$0m3',
        public: true,
        member: [],
      };
    });
    const eligibleFixture = {
      ..._user,
      username: 'eligiblecontact',
      email: 'eligible-contact@example.com',
      displayName: 'Z Eligible contact',
      password: 'M3@n.jsI$Aw3$0m3',
      public: true,
      member: [{ tribe: tribe._id }],
    };
    const [eligibleContact, ...savedCandidates] =
      await utils.saveUsersWithCachedPasswords([
        eligibleFixture,
        ...candidates,
      ]);
    await Contact.create([
      ...savedCandidates.map(candidate => ({
        userFrom: user._id,
        userTo: candidate._id,
        confirmed: true,
      })),
      {
        userFrom: user._id,
        userTo: eligibleContact._id,
        confirmed: true,
      },
      {
        userFrom: eligibleContact._id,
        userTo: user._id,
        confirmed: true,
      },
    ]);
    await agent.post('/api/auth/signin').send(credentials).expect(200);
    const response = await agent
      .get(`/api/tribes/${tribe.slug}/members`)
      .expect(200);
    expect(
      response.body.contacts.map(
        (member: { username: string }) => member.username,
      ),
    ).toEqual(['eligiblecontact']);
  });

  const circleFixture = (
    username: string,
    attributes: Partial<UserRecord> & Record<string, unknown> = {},
  ) => ({
    ..._user,
    username,
    email: `${username}@example.com`,
    displayName: `Member ${username}`,
    password: 'M3@n.jsI$Aw3$0m3',
    public: true,
    member: [{ tribe: tribe._id }],
    seen: new Date(),
    ...attributes,
  });
  const usernames = (members: { username: string }[]) =>
    members.map(member => member.username);

  it('lists confirmed contacts in either direction ordered by name', async () => {
    user.member!.push({ tribe: tribe._id });
    await user.save();
    const [fromViewer, toViewer, unconfirmed, otherA, otherB] =
      await utils.saveUsersWithCachedPasswords([
        circleFixture('fromviewer', { displayName: 'A From viewer' }),
        circleFixture('toviewer', { displayName: 'B To viewer' }),
        circleFixture('unconfirmed'),
        circleFixture('othera'),
        circleFixture('otherb'),
      ]);
    await Contact.create([
      { userFrom: user._id, userTo: fromViewer._id, confirmed: true },
      { userFrom: toViewer._id, userTo: user._id, confirmed: true },
      { userFrom: user._id, userTo: unconfirmed._id, confirmed: false },
      { userFrom: otherA._id, userTo: otherB._id, confirmed: true },
    ]);
    await agent.post('/api/auth/signin').send(credentials).expect(200);
    const response = await agent
      .get(`/api/tribes/${tribe.slug}/members`)
      .expect(200);
    expect(usernames(response.body.contacts)).toEqual([
      'fromviewer',
      'toviewer',
    ]);
  });

  it('lists only public recommending experiences, newest first', async () => {
    user.member!.push({ tribe: tribe._id });
    await user.save();
    const [older, newer, notRecommending, privateExperience, forOther, other] =
      await utils.saveUsersWithCachedPasswords([
        circleFixture('older'),
        circleFixture('newer'),
        circleFixture('notrecommending'),
        circleFixture('privateexperience'),
        circleFixture('forother'),
        circleFixture('other'),
      ]);
    await Experience.create([
      {
        userFrom: older._id,
        userTo: user._id,
        public: true,
        recommend: 'yes',
        created: new Date('2021-01-01'),
      },
      {
        userFrom: newer._id,
        userTo: user._id,
        public: true,
        recommend: 'yes',
        created: new Date('2024-01-01'),
      },
      {
        userFrom: notRecommending._id,
        userTo: user._id,
        public: true,
        recommend: 'no',
      },
      {
        userFrom: privateExperience._id,
        userTo: user._id,
        public: false,
        recommend: 'yes',
      },
      {
        userFrom: forOther._id,
        userTo: other._id,
        public: true,
        recommend: 'yes',
      },
    ]);
    await agent.post('/api/auth/signin').send(credentials).expect(200);
    const response = await agent
      .get(`/api/tribes/${tribe.slug}/members`)
      .expect(200);
    expect(usernames(response.body.recommenders)).toEqual(['newer', 'older']);
  });

  it('limits active members to the eight most recently seen', async () => {
    user.member!.push({ tribe: tribe._id });
    await user.save();
    const now = Date.now();
    // Saved oldest first so insertion order differs from the expected order.
    await utils.saveUsersWithCachedPasswords(
      Array.from({ length: 9 }, (_, index) =>
        circleFixture(`active${index}`, {
          seen: new Date(now - (9 - index) * 60 * 1000),
        }),
      ),
    );
    await agent.post('/api/auth/signin').send(credentials).expect(200);
    const response = await agent
      .get(`/api/tribes/${tribe.slug}/members`)
      .expect(200);
    expect(usernames(response.body.active)).toEqual([
      'active8',
      'active7',
      'active6',
      'active5',
      'active4',
      'active3',
      'active2',
      'active1',
    ]);
  });

  it('does not serve non-public circles by slug', async () => {
    await agent.post('/api/auth/signin').send(credentials).expect(200);
    const response = await agent.get(`/api/tribes/${tribeNonPublic.slug}`);
    expect(response.body).not.toHaveProperty('label');
  });

  it('requires circle membership to list active members', async () => {
    await agent.post('/api/auth/signin').send(credentials).expect(200);
    await agent.get(`/api/tribes/${tribe.slug}/members`).expect(403);
  });
  it('should be able to read tribes when logged in', function (done) {
    agent
      .post('/api/auth/signin')
      .send(credentials)
      .expect(200)
      .end(function (signinErr) {
        // Handle signin error
        if (signinErr) return done(signinErr);
        // Read tribes
        agent
          .get('/api/tribes')
          .expect(200)
          .end(function (tribesReadErr, tribesReadRes) {
            expect(tribesReadRes.body).toHaveLength(1);
            expect(tribesReadRes.body[0].label).toBe('Awesome Tribe');
            expect(tribesReadRes.body[0].slug).toBe('awesome-tribe');
            expect(tribesReadRes.body[0].description).toBe(_tribe.description);
            expect(tribesReadRes.body[0].attribution).toBe(_tribe.attribution);
            expect(tribesReadRes.body[0].attribution_url).toBe(
              _tribe.attribution_url,
            );
            expect(tribesReadRes.body[0].new).toBe(true); // Virtual field
            expect(tribesReadRes.body[0].count).toEqual(0);
            expect(tribesReadRes.body[0].created).to.exist;
            expect(tribesReadRes.body[0]._id).to.exist;
            // `color` and `image` are published only for tribes
            expect(tribesReadRes.body[0].color).to.exist;
            expect(tribesReadRes.body[0].image).toBe(_tribe.image);
            // These are at the model, but aren't exposed
            expect(tribesReadRes.body[0].synonyms).not.to.exist;
            expect(tribesReadRes.body[0].labelHistory).not.to.exist;
            expect(tribesReadRes.body[0].slugHistory).not.to.exist;
            // Call the assertion callback
            return done(tribesReadErr);
          });
      });
  });
  it('should be able to read only 2 most popular tribes from page 1', function (done) {
    // Create more tribes
    const tribe1 = new Tribe(_tribe);
    tribe1.label = 'Tribe 1';
    tribe1.count = 50;
    tribe1
      .save()
      .then(() => {
        const tribe2 = new Tribe(_tribe);
        tribe2.label = 'Tribe 2';
        tribe2.count = 40;
        tribe2
          .save()
          .then(() => {
            const tribe3 = new Tribe(_tribe);
            tribe3.label = 'Tribe 3';
            tribe3.count = 30;
            tribe3
              .save()
              .then(() => {
                const tribe4 = new Tribe(_tribe);
                tribe4.label = 'Tribe 4';
                tribe4.count = 20;
                tribe4
                  .save()
                  .then(() => {
                    // Read tribes
                    agent
                      .get('/api/tribes?limit=2') // defaults to `&page=1`
                      .expect(200)
                      .end(function (tribesReadErr, tribesReadRes) {
                        expect(tribesReadRes.body).toHaveLength(2);
                        expect(tribesReadRes.body[0].label).toBe('Tribe 1');
                        expect(tribesReadRes.body[1].label).toBe('Tribe 2');
                        // Call the assertion callback
                        return done(tribesReadErr);
                      });
                  })
                  .catch(done);
              })
              .catch(done);
          })
          .catch(done);
      })
      .catch(done);
  });
  it('should be able to read most popular tribes from page 2', function (done) {
    // Create more tribes
    const tribe1 = new Tribe(_tribe);
    tribe1.label = 'Tribe 1';
    tribe1.count = 50;
    tribe1
      .save()
      .then(() => {
        const tribe2 = new Tribe(_tribe);
        tribe2.label = 'Tribe 2';
        tribe2.count = 40;
        tribe2
          .save()
          .then(() => {
            const tribe3 = new Tribe(_tribe);
            tribe3.label = 'Tribe 3';
            tribe3.count = 30;
            tribe3
              .save()
              .then(() => {
                const tribe4 = new Tribe(_tribe);
                tribe4.label = 'Tribe 4';
                tribe4.count = 20;
                tribe4
                  .save()
                  .then(() => {
                    // Read tribes
                    agent
                      .get('/api/tribes?limit=2&page=2')
                      .expect(200)
                      .end(function (tribesReadErr, tribesReadRes) {
                        expect(tribesReadRes.body).toHaveLength(2);
                        expect(tribesReadRes.body[0].label).toBe('Tribe 3');
                        expect(tribesReadRes.body[1].label).toBe('Tribe 4');
                        // Call the assertion callback
                        return done(tribesReadErr);
                      });
                  })
                  .catch(done);
              })
              .catch(done);
          })
          .catch(done);
      })
      .catch(done);
  });
});
