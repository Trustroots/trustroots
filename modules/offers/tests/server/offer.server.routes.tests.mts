import { expect } from 'vitest';
import type {
  Credentials,
  OfferDocument,
  OfferModel,
  OfferRecord,
  TestAgent,
  TestExpressApp,
  TribeDocument,
  TribeModel,
  TribeRecord,
  UserModel,
  UserModelDocument,
  UserRecord,
} from '../../../../testutils/server/model-contracts.mts';
import request from 'supertest';
import { addDays, subDays } from 'date-fns';
import mongoose from 'mongoose';
import express from './../../../../config/lib/express.mts';
import * as utils from '../../../../testutils/server/data.server.testutil.mts';
const User = mongoose.model<UserRecord, UserModel>('User');
const Offer = mongoose.model<OfferRecord, OfferModel>('Offer');
const Tribe = mongoose.model<TribeRecord, TribeModel>('Tribe');

type OfferQueryFilter = import('mongoose').QueryFilter<OfferRecord>;

async function findOneOffer(
  filter: OfferQueryFilter,
): Promise<OfferDocument | null> {
  return Offer.findOne(filter);
}

function assertPresent<T>(value: T | null | undefined): asserts value is T {
  expect(value).to.exist;
}

/**
 * Globals
 */
let app: TestExpressApp;
let agent: TestAgent;
let credentials: Credentials;
let credentials2: Credentials;
let user1: UserModelDocument;
let user2: UserModelDocument;
let user3: UserModelDocument;
let user1Id: UserModelDocument['_id'];
let user2Id: UserModelDocument['_id'];
let user3Id: UserModelDocument['_id'];
let offer1: OfferRecord;
let offer2: OfferDocument;
let offer2Id: OfferDocument['_id'];
let offer3: OfferDocument;
let tribe1: TribeDocument;
let tribe2: TribeDocument;
let tribe1Id: TribeDocument['_id'];
let tribe2Id: TribeDocument['_id'];
const testLocations = {
  Europe: {
    queryBoundingBox:
      '?northEastLat=55.31212135084999' +
      '&northEastLng=18.73318142361111' +
      '&southWestLat=44.66407507240992' +
      '&southWestLng=3.689914279513889',
    location: [52.48556355813466, 13.489011526107788],
  },
  China: {
    queryBoundingBox:
      '?northEastLat=68.58321725728176' +
      '&northEastLng=151.23828125000003' +
      '&southWestLat=-3.9332268264771106' +
      '&southWestLng=61.63281250000001',
    location: [34.632532, 103.767519],
  },
  US: {
    queryBoundingBox:
      '?northEastLat=70.1061015189654' +
      '&northEastLng=-48.44921875000001' +
      '&southWestLat=0.021065118766989688' +
      '&southWestLng=-138.05468750000003',
    location: [40.514402, -88.990735],
  },
  NorthPole: {
    queryBoundingBox:
      '?northEastLat=89.99703020040681' +
      '&northEastLng=145.61328125000003' +
      '&southWestLat=78.02765497223292' +
      '&southWestLng=56.00781250000001',
    location: [80.912672, 79.732322],
  },
};

/**
 * Plain request payload for a meet offer; Mongoose documents can't be sent as request bodies
 */
function meetOfferPayload(overrides?: Partial<OfferRecord>): OfferRecord {
  return Object.assign(
    {
      type: 'meet',
      description: '<p>Dinner party!</p>',
      location: testLocations.Europe.location,
    },
    overrides,
  );
}

/**
 * Time window in which a defaulted `validUntil` ("30 days from now") has to fall,
 * given the moments just before and after the request was made
 */
function expectDefaultValidUntil(
  validUntil: Date | undefined,
  before: Date,
  after: Date,
): asserts validUntil is Date {
  assertPresent(validUntil);
  expect(validUntil).toBeInstanceOf(Date);
  expect(validUntil.getTime()).to.be.within(
    addDays(before, 30).getTime(),
    addDays(after, 30).getTime(),
  );
}

async function signIn(user: Credentials) {
  await agent.post('/api/auth/signin').send(user).expect(200);
}

async function postMeetOffer(payload: OfferRecord) {
  const before = new Date();
  await agent.post('/api/offers').send(payload).expect(200);
  const after = new Date();
  const offer = await Offer.findOne({ user: user1Id });
  assertPresent(offer);
  return { offer, before, after };
}

async function putOffer(
  offerId: OfferDocument['_id'],
  payload: Partial<OfferRecord>,
) {
  const before = new Date();
  await agent
    .put('/api/offers/' + offerId)
    .send(payload)
    .expect(200);
  const after = new Date();
  const offer = await Offer.findById(offerId);
  assertPresent(offer);
  return { offer, before, after };
}

async function saveMeetOffer(validUntil: Date) {
  return new Offer(
    meetOfferPayload({ user: user1Id, validUntil, updated: new Date() }),
  ).save();
}

/**
 * Offer routes tests
 */
describe('Offer CRUD tests', function () {
  before(function (done) {
    (async () => {
      // Get application
      app = await express.init(mongoose.connection);
      agent = request.agent(app);
      done();
    })().catch(done);
  });
  beforeEach(async function () {
    // Create user credentials
    credentials = {
      username: 'loremipsum',
      password: 'Password123!',
    };

    // Create user2 credentials
    credentials2 = {
      username: 'loremipsum2',
      password: 'Password123!',
    };

    // Create a new user
    user1 = new User({
      firstName: 'Full',
      lastName: 'Name',
      displayName: 'Full Name',
      email: 'test1@test.com',
      member: [],
      username: credentials.username,
      password: credentials.password,
      provider: 'local',
      public: true,
    });

    // Create a new user
    user2 = new User({
      firstName: 'Full',
      lastName: 'Name',
      displayName: 'Full Name',
      email: 'test2@test.com',
      member: [],
      username: credentials2.username,
      password: credentials2.password,
      languages: ['fin', 'ita'],
      provider: 'local',
      public: true,
    });

    // Create a new user
    user3 = new User({
      firstName: 'Full',
      lastName: 'Name',
      displayName: 'Full Name',
      email: 'test3@test.com',
      username: credentials.username + '3',
      password: credentials.password,
      languages: ['ita'],
      provider: 'local',
      public: true,
    });

    // Used only for sending via POST and thus doesn't include some data
    offer1 = {
      type: 'host',
      status: 'yes',
      description: '<p>1 I can host! :)</p>',
      noOfferDescription: '<p>1 I cannot host... :(</p>',
      maxGuests: 5,
      location: testLocations.Europe.location,
      showOnlyInMyCircles: false,
    };
    offer2 = new Offer({
      type: 'host',
      status: 'yes',
      description: '<p>2 I can host! :)</p>',
      noOfferDescription: '<p>2 I cannot host... :(</p>',
      maxGuests: 3,
      updated: new Date(),
      location: [52.498981209298776, 13.418329954147339],
    });
    offer3 = new Offer({
      type: 'host',
      status: 'yes',
      description: '<p>3 I can host! :)</p>',
      noOfferDescription: '<p>3 I cannot host... :(</p>',
      maxGuests: 1,
      updated: new Date(),
      location: [52.49898120929877, 13.41832995414733],
    });

    tribe1 = new Tribe({
      slug: 'tribe1',
      label: 'tribe1',
      color: '111111',
      tribe: true,
      count: 1,
      public: true,
    });
    tribe2 = new Tribe({
      slug: 'tribe2',
      label: 'tribe2',
      color: '222222',
      count: 1,
      public: true,
    });

    // Save data to the test db
    const savedTribe1 = await tribe1.save();
    tribe1Id = savedTribe1._id;

    const savedTribe2 = await tribe2.save();
    tribe2Id = savedTribe2._id;

    // Save user 1 (without tribe membership)
    const user1res = await utils.saveUserWithCachedPassword(user1);
    user1Id = user1res._id;

    // Save user 2 (with tribe membership)
    user2.member = [
      {
        tribe: tribe2Id,
        since: new Date(),
      },
    ];
    const user2res = await utils.saveUserWithCachedPassword(user2);
    user2Id = user2res._id;

    // Save user 3 (with tribe membership)
    user3.member = [
      {
        tribe: tribe1Id,
        since: new Date(),
      },
    ];
    const user3res = await utils.saveUserWithCachedPassword(user3);
    user3Id = user3res._id;

    // Save hosting offer 2
    offer2.user = user2Id;
    const savedOffer2 = await offer2.save();
    offer2Id = savedOffer2._id;

    // Save hosting offer 3
    offer3.user = user3Id;
    await offer3.save();
  });
  afterEach(utils.clearDatabase);
  describe('Circle visibility on direct reads', function () {
    beforeEach(async function () {
      offer2.showOnlyInMyCircles = true;
      await offer2.save();
    });

    it('loads only circle IDs and only for restricted offers of another member', async function () {
      await signIn(credentials2);
      const { vi } = await import('vitest');
      const lookup = vi.spyOn(User, 'findById');
      try {
        await agent.get('/api/offers-by/' + user2Id).expect(200);
        await agent.get('/api/offers-by/' + user3Id).expect(200);
        expect(lookup).not.toHaveBeenCalled();
        offer3.showOnlyInMyCircles = true;
        await offer3.save();
        await agent.get('/api/offers-by/' + user3Id).expect(404);
        expect(lookup).toHaveBeenCalledTimes(1);
        expect(lookup.mock.results[0].value.projection()).toEqual({
          'member.tribe': 1,
        });
      } finally {
        lookup.mockRestore();
      }
    });

    it('returns 404 on both routes when circles do not overlap', async function () {
      user1.member = [{ tribe: tribe1Id, since: new Date() }];
      await user1.save();
      await signIn(credentials);
      await agent.get('/api/offers/' + offer2Id).expect(404);
      await agent.get('/api/offers-by/' + user2Id).expect(404);
    });

    it('returns the offer on both routes when any circle overlaps', async function () {
      user1.member = [
        { tribe: tribe1Id, since: new Date() },
        { tribe: tribe2Id, since: new Date() },
      ];
      await user1.save();
      await signIn(credentials);
      const single = await agent.get('/api/offers/' + offer2Id).expect(200);
      expect(single.body._id).toBe(offer2Id.toString());
      const list = await agent.get('/api/offers-by/' + user2Id).expect(200);
      expect(list.body[0]._id).toBe(offer2Id.toString());
    });

    it('lists only unrestricted offers for a viewer without circles', async function () {
      const meet = await new Offer(meetOfferPayload({ user: user2Id })).save();
      await signIn(credentials);
      const list = await agent.get('/api/offers-by/' + user2Id).expect(200);
      expect(list.body).toHaveLength(1);
      expect(list.body[0]._id).toBe(meet._id.toString());
      await agent.get('/api/offers-by/' + user2Id + '?types=host').expect(404);
    });

    it('keeps both reads available to an owner who left all circles', async function () {
      user2.member = [];
      await user2.save();
      await signIn(credentials2);
      await agent.get('/api/offers/' + offer2Id).expect(200);
      await agent.get('/api/offers-by/' + user2Id).expect(200);
    });
  });
  describe('Read offer by offer id:', function () {
    it('should be able to read offers of other users by offer id when authenticated', function (done) {
      agent
        .post('/api/auth/signin')
        // authenticated as `user1`
        .send(credentials)
        .expect(200)
        .end(function (signinErr) {
          // Handle signin error
          if (signinErr) return done(signinErr);

          // Get a offer from the other user by offer id
          agent
            .get('/api/offers/' + offer2Id)
            .expect(200)
            .end(function (offerGetErr, offerGetRes) {
              // Handle offer get error
              if (offerGetErr) return done(offerGetErr);

              // Set assertions
              expect(offerGetRes.body.user._id).toBe(user2Id.toString());
              expect(offerGetRes.body.status).toBe(offer2.status);
              expect(offerGetRes.body.description).toBe(offer2.description);
              expect(offerGetRes.body.noOfferDescription).toBe(
                offer2.noOfferDescription,
              );
              expect(offerGetRes.body.maxGuests).toBe(offer2.maxGuests);
              expect(offerGetRes.body.location).toBeInstanceOf(Array);
              expect(offerGetRes.body.location).toHaveLength(2);
              assertPresent(offer2.locationFuzzy);
              expect(offerGetRes.body.location[0]).to.be.approximately(
                offer2.locationFuzzy[0],
                0.0000000000001,
              );
              expect(offerGetRes.body.location[1]).to.be.approximately(
                offer2.locationFuzzy[1],
                0.0000000000001,
              );
              expect(offerGetRes.body.updated).not.to.be.empty;
              expect(offerGetRes.body.locationFuzzy).not.to.exist;

              // Call the assertion callback
              return done();
            });
        });
    });
    it('should be able to read offers by id and get populated tribes array', function (done) {
      agent
        .post('/api/auth/signin')
        // authenticated as `user1`
        .send(credentials)
        .expect(200)
        .end(function (signinErr) {
          // Handle signin error
          if (signinErr) return done(signinErr);

          // Get a offer from the other user by offer id
          agent
            .get('/api/offers/' + offer2Id)
            .expect(200)
            .end(function (offerGetErr, offerGetRes) {
              // Handle offer get error
              if (offerGetErr) return done(offerGetErr);

              // Set assertions
              expect(offerGetRes.body.user.member.length).toBe(1);
              expect(offerGetRes.body.user.member[0].since).not.to.be.empty;
              expect(offerGetRes.body.user.member[0].tribe._id).toBe(
                tribe2Id.toString(),
              );
              expect(offerGetRes.body.user.member[0].tribe.color).toBe(
                tribe2.color,
              );
              expect(offerGetRes.body.user.member[0].tribe.count).toBe(
                tribe2.count,
              );
              expect(offerGetRes.body.user.member[0].tribe.slug).toBe(
                tribe2.slug,
              );
              expect(offerGetRes.body.user.member[0].tribe.label).toBe(
                tribe2.label,
              );
              expect(offerGetRes.body.user.member[0].tribe).not.toHaveProperty(
                'modified',
              );

              // Call the assertion callback
              return done();
            });
        });
    });
  });
  describe('Read offer by user id:', function () {
    it('should be able to read offers of other users by user id when authenticated', function (done) {
      agent
        .post('/api/auth/signin')
        // authenticated as `user1`
        .send(credentials)
        .expect(200)
        .end(function (signinErr) {
          // Handle signin error
          if (signinErr) return done(signinErr);

          // Get a offer from the other user
          agent
            .get('/api/offers-by/' + user2Id)
            .expect(200)
            .end(function (offerGetErr, offerGetRes) {
              // Handle offer get error
              if (offerGetErr) return done(offerGetErr);

              // Set assertions
              expect(offerGetRes.body).toBeInstanceOf(Array);
              expect(offerGetRes.body).toHaveLength(1);
              expect(offerGetRes.body[0]._id).toBe(offer2._id.toString());
              expect(offerGetRes.body[0].status).toBe(offer2.status);
              expect(offerGetRes.body[0].type).toBe(offer2.type);
              expect(offerGetRes.body[0].description).toBe(offer2.description);
              expect(offerGetRes.body[0].noOfferDescription).toBe(
                offer2.noOfferDescription,
              );
              expect(offerGetRes.body[0].maxGuests).toBe(offer2.maxGuests);
              expect(offerGetRes.body[0].location).toBeInstanceOf(Array);
              expect(offerGetRes.body[0].location).toHaveLength(2);
              assertPresent(offer2.locationFuzzy);
              assertPresent(offer2.user);
              expect(offerGetRes.body[0].location[0]).to.be.approximately(
                offer2.locationFuzzy[0],
                0.0000000000001,
              );
              expect(offerGetRes.body[0].location[1]).to.be.approximately(
                offer2.locationFuzzy[1],
                0.0000000000001,
              );
              expect(offerGetRes.body[0].user).toBe(offer2.user.toString());
              expect(offerGetRes.body[0].updated).not.to.be.empty;
              expect(offerGetRes.body[0].locationFuzzy).not.to.exist;
              expect(offerGetRes.body[0].created).not.to.exist;

              // Call the assertion callback
              return done();
            });
        });
    });
  });
  describe('Deleting offer', function () {
    it('should be able to delete offer if authenticated', function (done) {
      agent
        .post('/api/auth/signin')
        .send(credentials2)
        .expect(200)
        .end(function (signinErr) {
          // Handle signin error
          if (signinErr) return done(signinErr);

          // Save a new offer
          agent
            .delete('/api/offers/' + offer2Id)
            .send(offer2.toObject())
            .expect(200)
            .end(function (offerSaveErr) {
              // Handle offer save error
              if (offerSaveErr) return done(offerSaveErr);
              findOneOffer({ _id: offer2Id }).then(function (offer) {
                expect(offer).not.to.exist;
                done();
              }, done);
            });
        });
    });
  });
  describe('Creating offer', function () {
    it('should be able to create offer if authenticated', function (done) {
      agent
        .post('/api/auth/signin')
        .send(credentials)
        .expect(200)
        .end(function (signinErr) {
          // Handle signin error
          if (signinErr) return done(signinErr);

          // Save a new offer
          agent
            .post('/api/offers')
            .send(offer1)
            .expect(200)
            .end(function (offerSaveErr, offerSaveRes) {
              // Handle offer save error
              if (offerSaveErr) return done(offerSaveErr);

              // Set assertions
              expect(offerSaveRes.body.message).toBe('Offer saved.');
              return done();
            });
        });
    });
    it('should be able to create offer if authenticated', function (done) {
      agent
        .post('/api/auth/signin')
        .send(credentials)
        .expect(200)
        .end(function (signinErr) {
          // Handle signin error
          if (signinErr) return done(signinErr);

          // Save a new offer
          agent
            .post('/api/offers')
            .send(offer1)
            .expect(200)
            .end(function (offerSaveErr) {
              // Handle offer save error
              if (offerSaveErr) return done(offerSaveErr);

              // Get a offer
              agent
                .get('/api/offers-by/' + user1Id)
                .expect(200)
                .end(function (offerGetErr, offerGetRes) {
                  // Handle offer get error
                  if (offerGetErr) return done(offerGetErr);

                  // Set assertions
                  expect(offerGetRes.body).toBeInstanceOf(Array);
                  expect(offerGetRes.body).toHaveLength(1);
                  expect(offerGetRes.body[0]._id).not.to.be.empty;
                  expect(offerGetRes.body[0].status).toBe(offer1.status);
                  expect(offerGetRes.body[0].description).toBe(
                    offer1.description,
                  );
                  expect(offerGetRes.body[0].noOfferDescription).toBe(
                    offer1.noOfferDescription,
                  );
                  expect(offerGetRes.body[0].maxGuests).toBe(offer1.maxGuests);
                  expect(offerGetRes.body[0].location).toBeInstanceOf(Array);
                  expect(offerGetRes.body[0].location).toHaveLength(2);
                  expect(offerGetRes.body[0].location[0]).to.be.approximately(
                    offer1.location[0],
                    0.0000000000001,
                  );
                  expect(offerGetRes.body[0].location[1]).to.be.approximately(
                    offer1.location[1],
                    0.0000000000001,
                  );
                  expect(offerGetRes.body[0].user).toBe(user1Id.toString());
                  expect(offerGetRes.body[0].updated).not.to.be.empty;
                  expect(offerGetRes.body[0].locationFuzzy).not.to.exist;

                  // Call the assertion callback
                  return done();
                });
            });
        });
    });
    it('should be able to create offer without status and status should default to "yes"', function (done) {
      agent
        .post('/api/auth/signin')
        .send(credentials)
        .expect(200)
        .end(function (signinErr) {
          // Handle signin error
          if (signinErr) return done(signinErr);
          const offerWithoutStatus = offer1;
          delete offerWithoutStatus.status;

          // Save a new offer
          agent
            .post('/api/offers')
            .send(offerWithoutStatus)
            .expect(200)
            .end(function (offerSaveErr) {
              if (offerSaveErr) return done(offerSaveErr);

              // Get the offer
              agent
                .get('/api/offers-by/' + user1Id)
                .expect(200)
                .end(function (offerGetErr, offerGetRes) {
                  // Handle offer get error
                  if (offerGetErr) return done(offerGetErr);

                  // Set assertions
                  expect(offerGetRes.body[0].status).toBe('yes');

                  // Call the assertion callback
                  return done();
                });
            });
        });
    });
    it('should not be able to create offer without type', function (done) {
      agent
        .post('/api/auth/signin')
        .send(credentials)
        .expect(200)
        .end(function (signinErr) {
          // Handle signin error
          if (signinErr) return done(signinErr);
          const offerWithoutType = offer1;
          delete offerWithoutType.type;

          // Save a new offer
          agent
            .post('/api/offers')
            .send(offerWithoutType)
            .expect(400)
            .end(function (offerSaveErr, offerSaveRes) {
              if (offerSaveErr) return done(offerSaveErr);
              expect(offerSaveRes.body.message).toBe(
                'Missing or invalid offer type.',
              );
              return done();
            });
        });
    });

    it('should default to 30 days from now when trying to set `validUntil` to past', async function () {
      await signIn(credentials);
      const validUntil = subDays(new Date(), 5);

      const { offer, before, after } = await postMeetOffer(
        meetOfferPayload({ validUntil }),
      );

      expectDefaultValidUntil(offer.validUntil, before, after);
    });

    it('should default to 30 days from now when not explicitly setting `validUntil`', async function () {
      await signIn(credentials);

      const { offer, before, after } = await postMeetOffer(meetOfferPayload());

      expectDefaultValidUntil(offer.validUntil, before, after);
    });
  });
  describe('Updating offer', function () {
    it('should be able to update `validUntil` value to 31 days from now', async function () {
      const saved = await saveMeetOffer(addDays(new Date(), 2));
      await signIn(credentials);

      const { offer, before, after } = await putOffer(
        saved._id,
        meetOfferPayload({ validUntil: addDays(new Date(), 31) }),
      );

      expectDefaultValidUntil(offer.validUntil, before, after);
    });

    it('should remove reactivation flag field when updating offer', async function () {
      await signIn(credentials2);
      await Offer.updateOne(
        { _id: offer2Id },
        { reactivateReminderSent: new Date() },
      );

      const { offer } = await putOffer(offer2Id, {
        status: offer2.status,
        description: offer2.description,
        location: offer2.location,
      });

      expect(offer.reactivateReminderSent).not.to.exist;
    });
  });
});
