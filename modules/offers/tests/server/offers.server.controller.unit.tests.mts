import { expect, vi, type Mock } from 'vitest';
import {
  stubMethod,
  restoreMocks,
  overrideProperty,
} from '../../../../testutils/server/mocks.mts';
import { addDays } from 'date-fns';
import type {
  OfferDocument,
  OfferModel,
  OfferRecord,
  UserDocument,
  UserModel,
  UserRecord,
} from '../../../../testutils/server/model-contracts.mts';
import type { OfferPayload, PlaceHostResult } from '../../shared/offer.js';
/**
 * Unit tests for the offers controller guard, validation, middleware and error
 * branches that the route tests do not exercise. Handlers are invoked directly
 * with mock req/res/next against the test database.
 */
import mongoose from 'mongoose';

import winston from 'winston';

import config from './../../../../config/config.mts';
import offersController from './../../server/controllers/offers.server.controller.mts';
import { findSearchConnectionIds } from '../../../experiences/server/services/search-connections.server.service.mts';
import userProfile from './../../../users/server/controllers/users.profile.server.controller.mts';
import * as utils from '../../../../testutils/server/data.server.testutil.mts';

const list = offersController.createListHandler(findSearchConnectionIds);
const User = mongoose.model<UserRecord, UserModel>('User');
const Offer = mongoose.model<OfferRecord, OfferModel>('Offer');

interface OfferResponseBody extends Record<string, unknown> {
  message: string;
  type: string;
  description: string;
  location: number[];
  noOfferDescription: string;
  features: unknown[];
  offers: unknown[];
}
interface MockOfferResponse {
  statusCode: number;
  body: OfferResponseBody;
  _next?: boolean;
  _nextArg?: unknown;
  status(code: number): MockOfferResponse;
  send(body: unknown): MockOfferResponse;
  json(body: unknown): MockOfferResponse;
}
type HandlerResult = {
  res: MockOfferResponse;
  nextCalled: boolean;
  nextArg: unknown;
};
function runHandler(
  invoke: (
    res: import('express').Response,
    next: (arg?: unknown) => void,
  ) => unknown,
): Promise<HandlerResult> {
  return new Promise(resolve => {
    const res = {} as MockOfferResponse;
    const finish = () =>
      resolve({ res, nextCalled: res._next === true, nextArg: res._nextArg });
    Object.assign(res, {
      statusCode: 200,
      body: {} as OfferResponseBody,
      status(code: number) {
        res.statusCode = code;
        return res;
      },
      send(body: unknown) {
        res.body = body as OfferResponseBody;
        finish();
        return res;
      },
      json(body: unknown) {
        res.body = body as OfferResponseBody;
        finish();
        return res;
      },
    });
    const next = (arg?: unknown) => {
      res._next = true;
      res._nextArg = arg;
      finish();
    };
    invoke(res as unknown as import('express').Response, next);
  });
}

function required<T>(value: T): NonNullable<T> {
  if (value === null || value === undefined) throw new Error('Expected value');
  return value as NonNullable<T>;
}

type PopulatedOffer = OfferDocument & {
  user: UserRecord & { _id: UserDocument['_id'] };
};
function populatedOffer(offer: OfferDocument | null): PopulatedOffer {
  return required(offer) as unknown as PopulatedOffer;
}

async function createOffer(
  userId: UserDocument['_id'],
  overrides: Partial<OfferRecord> = {},
): Promise<OfferDocument> {
  const offer = new Offer({
    type: 'host',
    location: [10, 20],
    user: userId,
    ...overrides,
  });
  await offer.save();
  return offer;
}

type ByUserRequest = Parameters<typeof offersController.offersByUserId>[0] & {
  offers?: Array<{ _id: unknown }>;
};
const idsOf = (...offers: OfferDocument[]) =>
  offers.map(offer => offer._id.toString()).sort();

describe('Offers controller unit tests', () => {
  let owner: UserDocument;
  let stranger: UserDocument;

  beforeEach(async () => {
    [owner, stranger] = await utils.saveUsers(
      utils.generateUsers(2, { public: true }),
    );
  });

  afterEach(() => {
    restoreMocks();
    return utils.clearDatabase();
  });

  describe('create', () => {
    it('responds with 403 without a user', async () => {
      const { res } = await runHandler(res =>
        offersController.create({ body: {} }, res),
      );
      expect(res.statusCode).toBe(403);
    });

    it('rejects a missing or invalid type', async () => {
      const { res } = await runHandler(res =>
        offersController.create(
          { user: owner, body: { type: 'invalid' } },
          res,
        ),
      );
      expect(res.statusCode).toBe(400);
    });

    it('rejects offer types when schema enum values are unavailable', async () => {
      const typePath = Offer.schema.path(
        'type',
      ) as import('mongoose').SchemaType & { enumValues?: string[] };
      const enumValues = typePath.enumValues;
      typePath.enumValues = undefined;

      try {
        const { res } = await runHandler(res =>
          offersController.create(
            { user: owner, body: { type: 'host', location: [10, 20] } },
            res,
          ),
        );
        expect(res.statusCode).toBe(400);
      } finally {
        typePath.enumValues = enumValues;
      }
    });

    it('rejects a missing location', async () => {
      const { res } = await runHandler(res =>
        offersController.create({ user: owner, body: { type: 'host' } }, res),
      );
      expect(res.statusCode).toBe(400);
      expect(res.body.message).toBe('Missing offer location.');
    });

    it('rejects the unchosen map starting location', async () => {
      const { res } = await runHandler(res =>
        offersController.create(
          {
            user: owner,
            body: {
              type: 'host',
              location: [48.6908333333, 9.14055555556],
            },
          },
          res,
        ),
      );
      expect(res.statusCode).toBe(400);
      expect(res.body.message).toBe('Choose a location for your offer.');
    });

    it('allows a location near but distinct from the map starting point', async () => {
      const { res } = await runHandler(res =>
        offersController.create(
          {
            user: owner,
            body: { type: 'host', location: [48.6908333333, 9.141] },
          },
          res,
        ),
      );
      expect(res.statusCode).toBe(200);
    });

    it('rejects an incomplete location', async () => {
      const { res } = await runHandler(res =>
        offersController.create(
          { user: owner, body: { type: 'host', location: [48.6908333333] } },
          res,
        ),
      );
      expect(res.statusCode).toBe(400);
    });

    it('creates a host offer', async () => {
      const { res } = await runHandler(res =>
        offersController.create(
          { user: owner, body: { type: 'host', location: [10, 20] } },
          res,
        ),
      );
      expect(res.statusCode).toBe(200);
      expect(res.body.message).toBe('Offer saved.');
      const created = required(await Offer.findById(res.body._id));
      expect(created.location).toEqual([10, 20]);
    });

    it('preserves numeric expiry input', async () => {
      const validUntil = Date.now() + 5 * 24 * 60 * 60 * 1000;
      const { res } = await runHandler(res =>
        offersController.create(
          {
            user: owner,
            body: { type: 'meet', location: [10, 20], validUntil },
          },
          res,
        ),
      );

      expect(res.statusCode).toBe(200);
      expect(res.body).toEqual({ message: 'Offer saved.' });
      const offer = required(await Offer.findOne({ user: owner._id }));
      expect(required(offer.validUntil).getTime()).toBe(validUntil);
    });

    it('defaults meet offer expiry when max validity config is absent', async () => {
      overrideProperty(config, 'limits', {});
      const controller = offersController;

      const { res } = await runHandler(res =>
        controller.create(
          {
            user: owner,
            body: { type: 'meet', location: [10, 20], validUntil: 'invalid' },
          },
          res,
        ),
      );
      expect(res.statusCode).toBe(200);
    });

    it('only treats the exact map starting point as unchosen', async () => {
      const [lat, lng] = [48.6908333333, 9.14055555556];
      const nearlyDefault: unknown[] = [
        [lat, lng, 5],
        [10, lng],
        { 0: lat, 1: lng },
        { 0: lat, 1: lng, length: 2 },
      ];
      for (const location of nearlyDefault) {
        const { res } = await runHandler(res =>
          offersController.create(
            { user: owner, body: { type: 'host', location } },
            res,
          ),
        );
        expect(res.body.message).not.toBe('Choose a location for your offer.');
      }
    });

    it('leaves the expiry off host offers whatever the request says', async () => {
      const validUntil = new Date(Date.now() + 5 * 24 * 60 * 60 * 1000);
      const { res } = await runHandler(res =>
        offersController.create(
          {
            user: owner,
            body: { type: 'host', location: [10, 20], validUntil },
          },
          res,
        ),
      );

      expect(res.statusCode).toBe(200);
      const offer = required(await Offer.findOne({ user: owner._id }));
      expect(offer.validUntil == null).toBe(true);
    });

    it('returns 400 when saving a new offer fails', async () => {
      const saveOffer = stubMethod(Offer.prototype, 'save') as unknown as Mock<
        (...args: [(error?: Error | null) => void]) => void
      >;
      saveOffer.mockImplementation(() =>
        Promise.reject(new Error('save failed')),
      );

      const { res } = await runHandler(res =>
        offersController.create(
          { user: owner, body: { type: 'host', location: [10, 20] } },
          res,
        ),
      );
      expect(res.statusCode).toBe(400);
      expect(res.body.message).toBe('Failed to save offer.');
    });
  });

  describe('update', () => {
    let offerReq: OfferDocument;

    beforeEach(async () => {
      await createOffer(owner._id, { type: 'meet' });
      offerReq = required(
        await Offer.findOne({ user: owner._id }).populate('user', '_id'),
      );
    });

    it('responds with 403 for a non-owner', async () => {
      const { res } = await runHandler(res =>
        offersController.update(
          { user: stranger, offer: offerReq, body: { location: [1, 2] } },
          res,
        ),
      );
      expect(res.statusCode).toBe(403);
    });

    it('rejects a missing location', async () => {
      const { res } = await runHandler(res =>
        offersController.update(
          { user: owner, offer: offerReq, body: {} },
          res,
        ),
      );
      expect(res.statusCode).toBe(400);
      expect(res.body.message).toBe('Missing offer location.');
    });

    it('rejects changing an offer to the map starting location', async () => {
      const { res } = await runHandler(res =>
        offersController.update(
          {
            user: owner,
            offer: offerReq,
            body: { location: [48.6908333333, 9.14055555556] },
          },
          res,
        ),
      );
      expect(res.statusCode).toBe(400);
      expect(res.body.message).toBe('Choose a location for your offer.');
    });

    it('rejects changing the offer type', async () => {
      const { res } = await runHandler(res =>
        offersController.update(
          {
            user: owner,
            offer: offerReq,
            body: { location: [1, 2], type: 'host' },
          },
          res,
        ),
      );
      expect(res.statusCode).toBe(400);
      expect(res.body.message).toBe('You cannot update offer type.');
    });

    it('updates an owned offer', async () => {
      const { res } = await runHandler(res =>
        offersController.update(
          {
            user: owner,
            offer: offerReq,
            body: { location: [1, 2], description: 'Updated' },
          },
          res,
        ),
      );
      expect(res.statusCode).toBe(200);
      expect(res.body.message).toBe('Offer updated.');
    });

    it('keeps the public hosting pin when the location is unchanged', async () => {
      offerReq.type = 'host';
      await offerReq.save();
      const location = [...offerReq.location];
      const fuzzy = [...required(offerReq.locationFuzzy)];
      const { res } = await runHandler(res =>
        offersController.update(
          {
            user: owner,
            offer: offerReq,
            body: { location, description: 'Updated' },
          },
          res,
        ),
      );

      expect(res.statusCode).toBe(200);
      const updated = required(await Offer.findById(offerReq._id));
      expect(required(updated.locationFuzzy)).toEqual(fuzzy);
      expect(required(updated.description)).toBe('Updated');
    });

    for (const location of [
      [11, 20],
      [10, 21],
    ]) {
      it(`moves the public host pin when the location changes to ${location.join(', ')}`, async () => {
        offerReq.type = 'host';
        const originalFuzzy = [...required(offerReq.locationFuzzy)];
        const { res } = await runHandler(res =>
          offersController.update(
            { user: owner, offer: offerReq, body: { location } },
            res,
          ),
        );
        expect(res.statusCode).toBe(200);
        const updated = required(await Offer.findById(offerReq._id));
        expect(updated.location).toEqual(location);
        expect(required(updated.locationFuzzy)).not.toEqual(originalFuzzy);
      });
    }

    it('regenerates the public pin for an unchanged meet offer location', async () => {
      const location = [...offerReq.location];
      offerReq.locationFuzzy = location;
      const { res } = await runHandler(res =>
        offersController.update(
          { user: owner, offer: offerReq, body: { location } },
          res,
        ),
      );
      expect(res.statusCode).toBe(200);
      const updated = required(await Offer.findById(offerReq._id));
      expect(required(updated.locationFuzzy)).not.toEqual(location);
    });

    it('repairs a missing legacy public host pin on the next update', async () => {
      offerReq.type = 'host';
      offerReq.locationFuzzy = undefined;
      const location = [...offerReq.location];
      const { res } = await runHandler(res =>
        offersController.update(
          { user: owner, offer: offerReq, body: { location } },
          res,
        ),
      );
      expect(res.statusCode).toBe(200);
      const updated = required(await Offer.findById(offerReq._id));
      expect(required(updated.locationFuzzy)).toHaveLength(2);
    });

    it('replaces a missing legacy precise host location', async () => {
      offerReq.type = 'host';
      offerReq.set('location', undefined);
      const location = [10, 20];
      const { res } = await runHandler(res =>
        offersController.update(
          { user: owner, offer: offerReq, body: { location } },
          res,
        ),
      );
      expect(res.statusCode).toBe(200);
      const updated = required(await Offer.findById(offerReq._id));
      expect(updated.location).toEqual(location);
    });

    it('validates malformed host locations before keeping the public pin', async () => {
      offerReq.type = 'host';
      for (const location of [[10, 20, 30], { 0: 10, 1: 20, length: 2 }]) {
        const { res } = await runHandler(res =>
          offersController.update(
            { user: owner, offer: offerReq, body: { location } },
            res,
          ),
        );
        expect(res.statusCode).toBe(400);
      }
    });

    it('rejects an incomplete update when the legacy host has no precise location', async () => {
      offerReq.type = 'host';
      offerReq.set('location', undefined);
      const { res } = await runHandler(res =>
        offersController.update(
          { user: owner, offer: offerReq, body: { location: [undefined, 20] } },
          res,
        ),
      );
      expect(res.statusCode).toBe(400);
    });

    it('updates the optional offer fields accepted by the endpoint', async () => {
      const validUntil = addDays(new Date(), 5).toISOString();
      const { res } = await runHandler(res =>
        offersController.update(
          {
            user: owner,
            offer: offerReq,
            body: {
              location: [1, 2],
              status: 'yes',
              description: 'A fictional offer.',
              noOfferDescription: 'A fictional note.',
              maxGuests: 3,
              validUntil,
              showOnlyInMyCircles: true,
            },
          },
          res,
        ),
      );

      expect(res.statusCode).toBe(200);
      const updated = required(await Offer.findById(offerReq._id));
      expect(required(updated.status)).toBe('yes');
      expect(required(updated.description)).toBe('A fictional offer.');
      expect(required(updated.noOfferDescription)).toBe('A fictional note.');
      expect(required(updated.maxGuests)).toBe(3);
      expect(required(updated.showOnlyInMyCircles)).toBe(true);
    });

    it('preserves model validation for an unsupported status value', async () => {
      const { res } = await runHandler(res =>
        offersController.update(
          {
            user: owner,
            offer: offerReq,
            body: { location: [1, 2], status: 'invalid' },
          },
          res,
        ),
      );

      expect(res.statusCode).toBe(400);
    });

    it('defaults validUntil when updating a meet offer with invalid input', async () => {
      const { res } = await runHandler(res =>
        offersController.update(
          {
            user: owner,
            offer: offerReq,
            body: { location: [1, 2], validUntil: 'not-a-date' },
          },
          res,
        ),
      );
      expect(res.statusCode).toBe(200);

      const reloaded = required(await Offer.findById(offerReq._id));
      expect(required(reloaded.validUntil)).toBeInstanceOf(Date);
    });
  });

  describe('update host offer', () => {
    it('strips validUntil when updating a host offer', async () => {
      const hostOffer = await createOffer(owner._id, { type: 'host' });
      const offerReq = populatedOffer(
        await Offer.findById(hostOffer._id).populate('user', '_id'),
      );
      const validUntil = addDays(new Date(), 10).toISOString();

      const { res } = await runHandler(res =>
        offersController.update(
          {
            user: owner,
            offer: offerReq,
            body: { location: [1, 2], validUntil },
          },
          res,
        ),
      );
      expect(res.statusCode).toBe(200);

      const reloaded = required(await Offer.findById(hostOffer._id));
      expect(
        reloaded.validUntil === undefined || reloaded.validUntil === null,
      ).toBe(true);
    });
  });

  describe('delete', () => {
    it('responds with 403 for a non-owner', async () => {
      const offer = await createOffer(owner._id);
      const offerReq = populatedOffer(
        await Offer.findById(offer._id).populate('user', '_id'),
      );
      const { res } = await runHandler(res =>
        offersController.delete({ user: stranger, offer: offerReq }, res),
      );
      expect(res.statusCode).toBe(403);
    });

    it('removes an owned offer', async () => {
      const offer = await createOffer(owner._id);
      const offerReq = populatedOffer(
        await Offer.findById(offer._id).populate('user', '_id'),
      );
      const { res } = await runHandler(res =>
        offersController.delete({ user: owner, offer: offerReq }, res),
      );
      expect(res.statusCode).toBe(200);
      expect(res.body.message).toBe('Offer removed.');
    });

    it('removes only the requested offer', async () => {
      const otherOffer = await createOffer(stranger._id);
      const offer = await createOffer(owner._id);
      const offerReq = populatedOffer(
        await Offer.findById(offer._id).populate('user', '_id'),
      );

      await runHandler(res =>
        offersController.delete({ user: owner, offer: offerReq }, res),
      );

      expect(await Offer.findById(offer._id)).toBeNull();
      expect(await Offer.findById(otherOffer._id)).not.toBeNull();
    });

    it('returns 400 when removing an offer fails', async () => {
      const offer = await createOffer(owner._id);
      const offerReq = populatedOffer(
        await Offer.findById(offer._id).populate('user', '_id'),
      );
      stubMethod(Offer, 'findOneAndDelete').mockRejectedValue(
        new Error('remove failed'),
      );

      const { res } = await runHandler(res =>
        offersController.delete({ user: owner, offer: offerReq }, res),
      );
      expect(res.statusCode).toBe(400);
    });
  });

  describe('list', () => {
    const validCoords = {
      southWestLat: '10',
      southWestLng: '20',
      northEastLat: '30',
      northEastLng: '40',
    };

    it('responds with 403 without a user', async () => {
      const { res } = await runHandler(res => list({ query: {} }, res));
      expect(res.statusCode).toBe(403);
    });

    it('rejects invalid coordinates', async () => {
      const { res } = await runHandler(res =>
        list({ user: owner, query: {} }, res),
      );
      expect(res.statusCode).toBe(400);
    });

    it('rejects unparseable filters', async () => {
      const { res } = await runHandler(res =>
        list(
          { user: owner, query: { ...validCoords, filters: '{bad json' } },
          res,
        ),
      );
      expect(res.statusCode).toBe(400);
      expect(res.body.message).toBe('Could not parse filters.');
    });

    it('rejects parseable filters that are not objects', async () => {
      const { res } = await runHandler(res =>
        list({ user: owner, query: { ...validCoords, filters: '123' } }, res),
      );

      expect(res.statusCode).toBe(400);
      expect(res.body.message).toBe('Could not parse filters.');
    });

    it('accepts a JSON array as an empty filter object', async () => {
      const { res } = await runHandler(res =>
        list({ user: owner, query: { ...validCoords, filters: '[]' } }, res),
      );

      expect(res.statusCode).toBe(200);
      expect(res.body).toEqual({ type: 'FeatureCollection', features: [] });
    });

    it('rejects invalid tribe ids in filters', async () => {
      const { res } = await runHandler(res =>
        list(
          {
            user: owner,
            query: {
              ...validCoords,
              filters: JSON.stringify({ tribes: ['not-an-id'] }),
            },
          },
          res,
        ),
      );
      expect(res.statusCode).toBe(400);
    });

    it('returns 400 when the map query fails', async () => {
      const ownerDoc = required(await User.findById(owner._id));
      const aggregate = stubMethod(Offer, 'aggregate');
      aggregate.mockReturnValue({
        exec: () => Promise.reject(new Error('aggregate failed')),
      } as unknown as ReturnType<typeof aggregate>);

      const { res } = await runHandler(res =>
        list(
          {
            user: ownerDoc,
            query: {
              ...validCoords,
              filters: JSON.stringify({ types: ['host'] }),
            },
          },
          res,
        ),
      );
      expect(res.statusCode).toBe(400);
    });

    it('returns a feature collection', async () => {
      const ownerDoc = required(await User.findById(owner._id));
      const { res } = await runHandler(res =>
        list(
          {
            user: ownerDoc,
            query: {
              ...validCoords,
              filters: JSON.stringify({
                types: ['host'],
                languages: ['eng'],
                seen: { days: 30 },
              }),
            },
          },
          res,
        ),
      );
      expect(res.statusCode).toBe(200);
      expect(res.body.type).toBe('FeatureCollection');
    });

    it('ignores invalid language filters', async () => {
      const ownerDoc = required(await User.findById(owner._id));
      const { res } = await runHandler(res =>
        list(
          {
            user: ownerDoc,
            query: {
              ...validCoords,
              filters: JSON.stringify({ languages: ['not-a-language'] }),
            },
          },
          res,
        ),
      );

      expect(res.statusCode).toBe(200);
      expect(res.body.type).toBe('FeatureCollection');
    });

    it('accepts coordinates with leading whitespace', async () => {
      const ownerDoc = required(await User.findById(owner._id));
      const { res } = await runHandler(res =>
        list(
          {
            user: ownerDoc,
            query: {
              southWestLat: ' 10',
              southWestLng: ' 20',
              northEastLat: ' 30',
              northEastLng: ' 40',
              filters: JSON.stringify({ types: ['host'] }),
            },
          },
          res,
        ),
      );
      expect(res.statusCode).toBe(200);
      expect(res.body.type).toBe('FeatureCollection');
    });

    it('limits offers to confirmed contacts with no blocks in either direction', async () => {
      const contact = await mongoose.model('Contact').create({
        userFrom: stranger._id,
        userTo: owner._id,
        confirmed: false,
      });
      await createOffer(owner._id, { location: [15, 25] });
      const host = await createOffer(stranger._id, {
        location: [16, 26],
        status: 'maybe',
      });
      const aggregate = vi.spyOn(Offer, 'aggregate');
      const search = async (blocked?: UserDocument['_id'][]) => {
        const { res } = await runHandler(res =>
          list(
            {
              user: { _id: owner._id, blocked },
              query: {
                ...validCoords,
                filters: JSON.stringify({ connectionsOnly: true }),
              },
            },
            res,
          ),
        );
        expect(res.statusCode).toBe(200);
        return res.body.features;
      };

      expect(await search()).toEqual([]);
      const firstPipeline = aggregate.mock.calls[0][0] as Array<{
        $match?: Record<string, unknown>;
      }>;
      const connectionMatch = firstPipeline.find(
        stage => stage.$match?.['user._id'],
      )?.$match;
      expect(connectionMatch?.['user._id']).toEqual({ $in: [], $nin: [] });
      contact.confirmed = true;
      await contact.save();
      expect(await search()).toMatchObject([
        { properties: { id: host._id.toString(), type: 'host' } },
      ]);
      expect(await search([stranger._id])).toEqual([]);
      await User.updateOne(
        { _id: stranger._id },
        { $set: { blocked: [owner._id] } },
      );
      expect(await search()).toEqual([]);
    });

    it('lists city hosts without a blocked list and ignores a non-text offset', async () => {
      const host = await createOffer(stranger._id, {
        location: [16, 26],
        status: 'yes',
      });
      const aggregate = vi.spyOn(Offer, 'aggregate');
      const search = async (blocked?: UserDocument['_id'][]) => {
        const { res } = await runHandler(res =>
          list(
            {
              user: { _id: owner._id, blocked },
              query: { ...validCoords, view: 'place-hosts', offset: 2 },
            },
            res,
          ),
        );
        expect(res.statusCode).toBe(200);
        return res.body.offers;
      };

      expect(await search()).toMatchObject([{ _id: host._id }]);
      const pipeline = aggregate.mock.calls[0][0] as Array<{
        $match?: Record<string, unknown>;
      }>;
      const blockedMatch = pipeline.find(
        stage => stage.$match?.['user.blocked'],
      )?.$match;
      expect(blockedMatch?.['user._id']).toEqual({ $nin: [] });
      expect(await search([stranger._id])).toEqual([]);
    });

    it('filters offers by a single tribe', async () => {
      const tribe = await mongoose
        .model('Tribe')
        .create({ label: 'Offer Tribe' });
      const ownerDoc = required(await User.findById(owner._id));
      ownerDoc.member = [{ tribe: tribe._id, since: new Date() }];
      await ownerDoc.save();
      await createOffer(owner._id, { type: 'host' });

      const { res } = await runHandler(res =>
        list(
          {
            user: ownerDoc,
            query: {
              ...validCoords,
              filters: JSON.stringify({ tribes: [tribe._id.toString()] }),
            },
          },
          res,
        ),
      );
      expect(res.statusCode).toBe(200);
      expect(res.body.type).toBe('FeatureCollection');
    });

    interface SearchFeature {
      type: string;
      properties: {
        id: string;
        status?: string;
        type?: string;
        offer?: string | null;
        contactsInCommon?: Array<{
          _id: string;
          username: string;
          displayName: string;
        }>;
      };
      geometry: { type: string; coordinates: number[] };
    }
    async function search(
      viewer: Parameters<typeof list>[0]['user'],
      filters?: unknown,
      coordinates: Record<string, string> = validCoords,
    ) {
      const query = {
        ...coordinates,
        ...(filters === undefined ? {} : { filters: JSON.stringify(filters) }),
      };
      const { res } = await runHandler(res =>
        list({ user: viewer, query }, res),
      );
      return {
        statusCode: res.statusCode,
        message: res.body.message,
        features: res.body.features as SearchFeature[],
      };
    }
    const ids = (features: SearchFeature[]) =>
      features.map(feature => feature.properties.id).sort();
    async function memberWith(update: Record<string, unknown> = {}) {
      const [member] = await utils.saveUsers(
        utils.generateUsers(1, { public: true }),
      );
      await User.updateOne({ _id: member._id }, update);
      return member;
    }

    describe('contacts of contacts', () => {
      const filters = { contactsOfContactsOnly: true };

      it('combines direct and shared-contact matches once on the map and in place results', async () => {
        const direct = await memberWith();
        const unrelated = await memberWith();
        const directOffer = await createOffer(direct._id, {
          location: [15, 25],
        });
        const sharedOffer = await createOffer(stranger._id, {
          location: [16, 26],
        });
        const unrelatedOffer = await createOffer(unrelated._id, {
          location: [17, 27],
        });
        await mongoose.model('Contact').insertMany([
          { userFrom: owner._id, userTo: direct._id, confirmed: true },
          { userFrom: direct._id, userTo: stranger._id, confirmed: true },
        ]);

        const { features } = await search(owner, { relationship: 'extended' });
        expect(ids(features)).toEqual(idsOf(directOffer, sharedOffer));
        const sharedFeature = required(
          features.find(
            feature => feature.properties.id === String(sharedOffer._id),
          ),
        );
        expect(
          required(sharedFeature.properties.contactsInCommon),
        ).toMatchObject([{ _id: String(direct._id) }]);
        expect(
          ids((await search(owner, { relationship: 'connections' })).features),
        ).toEqual(idsOf(directOffer));
        expect(
          ids(
            (await search(owner, { relationship: 'everyone', ...filters }))
              .features,
          ),
        ).toEqual(idsOf(directOffer, sharedOffer, unrelatedOffer));
        expect(
          ids(
            (
              await search(owner, {
                relationship: 'everyone',
                connectionsOnly: true,
              })
            ).features,
          ),
        ).toEqual(idsOf(directOffer, sharedOffer, unrelatedOffer));

        await mongoose.model('Experience').create({
          userFrom: owner._id,
          userTo: stranger._id,
          recommend: 'yes',
        });
        expect(
          ids((await search(owner, { relationship: 'extended' })).features),
        ).toEqual(idsOf(directOffer, sharedOffer));
        expect(ids((await search(owner, filters)).features)).toEqual(
          idsOf(sharedOffer),
        );

        const { res } = await runHandler(res =>
          list(
            {
              user: owner,
              query: {
                ...validCoords,
                view: 'place-hosts',
                filters: JSON.stringify({ relationship: 'extended' }),
              },
            },
            res,
          ),
        );
        expect(res.statusCode).toBe(200);
        const offers = res.body.offers as PlaceHostResult<
          typeof directOffer._id
        >[];
        expect(offers.map(offer => String(offer._id)).sort()).toEqual(
          idsOf(directOffer, sharedOffer),
        );
      });

      it('does not reintroduce a negatively recommended direct contact through a shared contact', async () => {
        const shared = await memberWith();
        const offer = await createOffer(stranger._id, { location: [15, 25] });
        await mongoose.model('Contact').insertMany([
          { userFrom: owner._id, userTo: stranger._id, confirmed: true },
          { userFrom: owner._id, userTo: shared._id, confirmed: true },
          { userFrom: shared._id, userTo: stranger._id, confirmed: true },
        ]);
        await mongoose.model('Experience').create({
          userFrom: owner._id,
          userTo: stranger._id,
          recommend: 'no',
        });

        expect(
          ids((await search(owner, { relationship: 'everyone' })).features),
        ).toEqual(idsOf(offer));
        for (const relationship of ['connections', 'extended']) {
          expect(ids((await search(owner, { relationship })).features)).toEqual(
            [],
          );
        }
      });

      it('retains recommendation-based connections when there are no shared-contact paths', async () => {
        const host = await createOffer(stranger._id, { location: [15, 25] });
        await mongoose.model('Experience').create({
          userFrom: owner._id,
          userTo: stranger._id,
          recommend: 'yes',
        });

        const filters = { relationship: 'extended' };
        expect(ids((await search(owner, filters)).features)).toEqual(
          idsOf(host),
        );
        expect(
          ids(
            (await search({ _id: owner._id, blocked: [stranger._id] }, filters))
              .features,
          ),
        ).toEqual([]);
      });

      it('skips shared-contact lookups when all confirmed contacts are blocked', async () => {
        const shared = await memberWith();
        await createOffer(stranger._id, { location: [15, 25] });
        await mongoose.model('Contact').insertMany([
          { userFrom: owner._id, userTo: shared._id, confirmed: true },
          { userFrom: shared._id, userTo: stranger._id, confirmed: true },
        ]);
        const aggregate = vi.spyOn(Offer, 'aggregate');

        const result = await search(
          { _id: owner._id, blocked: [shared._id] },
          filters,
        );

        expect(result.statusCode).toBe(200);
        expect(result.features).toEqual([]);
        const pipeline = required(aggregate.mock.calls[0][0]);
        expect(
          pipeline.filter(
            stage => '$match' in stage && 'user._id' in stage.$match,
          ),
        ).toEqual([
          {
            $match: {
              'user._id': { $in: [], $nin: [owner._id, shared._id] },
              'user.blocked': { $ne: owner._id },
            },
          },
        ]);
        expect(
          pipeline.some(
            stage => '$lookup' in stage && stage.$lookup.from === 'contacts',
          ),
        ).toBe(false);
      });

      it('finds shared contacts when older profiles have no roles or blocked list', async () => {
        const shared = await memberWith();
        const host = await createOffer(stranger._id, { location: [15, 25] });
        await mongoose.model('Contact').insertMany([
          { userFrom: owner._id, userTo: shared._id, confirmed: true },
          { userFrom: shared._id, userTo: stranger._id, confirmed: true },
        ]);
        await User.updateOne(
          { _id: shared._id },
          { $unset: { roles: '', blocked: '' } },
        );
        await User.updateOne(
          { _id: stranger._id },
          { $unset: { blocked: '' } },
        );

        const result = await search({ _id: owner._id }, filters);

        expect(result.statusCode).toBe(200);
        expect(ids(result.features)).toEqual(idsOf(host));
        expect(
          required(result.features[0].properties.contactsInCommon),
        ).toEqual([
          {
            _id: shared._id.toString(),
            displayName: shared.displayName,
            username: shared.username,
          },
        ]);
      });

      it('finds two confirmed links regardless of direction and returns each eligible contact once', async () => {
        const shared = await memberWith();
        const secondShared = await memberWith();
        const pending = await memberWith();
        const pendingBridge = await memberWith();
        const host = await createOffer(stranger._id, { location: [15, 25] });
        const directOffer = await createOffer(shared._id, {
          location: [16, 26],
        });
        const ownOffer = await createOffer(owner._id, { location: [17, 27] });
        const pendingOffer = await createOffer(pending._id, {
          location: [18, 28],
        });
        const addLink = (
          from: UserDocument,
          to: UserDocument,
          confirmed = true,
        ) =>
          mongoose.model('Contact').create({
            userFrom: from._id,
            userTo: to._id,
            confirmed,
          });

        expect((await search({ _id: owner._id }, filters)).features).toEqual(
          [],
        );
        await addLink(shared, owner);
        await addLink(owner, secondShared);
        await addLink(shared, stranger);
        await addLink(stranger, shared);
        await addLink(stranger, secondShared);
        await addLink(shared, secondShared);
        await addLink(shared, pending, false);
        await addLink(owner, pendingBridge, false);
        await addLink(pendingBridge, pending);
        await addLink(secondShared, owner);

        const { features } = await search(owner, {
          ...filters,
          connectionsOnly: true,
        });
        expect(ids(features)).toEqual([host._id.toString()]);
        expect(
          required(features[0].properties.contactsInCommon).sort((a, b) =>
            a._id.localeCompare(b._id),
          ),
        ).toEqual(
          [shared, secondShared]
            .map(({ _id, displayName, username }) => ({
              _id: _id.toString(),
              displayName,
              username,
            }))
            .sort((a, b) => a._id.localeCompare(b._id)),
        );
        const { res: city } = await runHandler(res =>
          list(
            {
              user: owner,
              query: {
                ...validCoords,
                view: 'place-hosts',
                filters: JSON.stringify(filters),
              },
            },
            res,
          ),
        );
        expect(city.statusCode).toBe(200);
        const cityOffers = city.body.offers as PlaceHostResult<
          typeof host._id
        >[];
        expect(cityOffers.map(offer => offer._id)).toEqual([host._id]);
        expect(
          required(cityOffers[0].contactsInCommon).sort((a, b) =>
            a._id.localeCompare(b._id),
          ),
        ).toEqual(features[0].properties.contactsInCommon);
        expect(features[0].geometry.coordinates).toEqual(
          [...required(host.locationFuzzy)].reverse(),
        );
        const unfiltered = (await search(owner)).features;
        expect(ids(unfiltered)).toEqual(
          idsOf(host, directOffer, ownOffer, pendingOffer),
        );
        expect(
          unfiltered.every(
            feature => !Object.hasOwn(feature.properties, 'contactsInCommon'),
          ),
        ).toBe(true);
      });

      it('discards paths through hidden members and in either direction of each block', async () => {
        const shared = await memberWith();
        const host = await createOffer(stranger._id, { location: [15, 25] });
        await mongoose.model('Contact').insertMany([
          { userFrom: owner._id, userTo: shared._id, confirmed: true },
          { userFrom: shared._id, userTo: stranger._id, confirmed: true },
        ]);

        for (const [blocker, blocked] of [
          [owner, shared],
          [shared, owner],
          [owner, stranger],
          [stranger, owner],
          [shared, stranger],
          [stranger, shared],
        ]) {
          blocker.blocked = [blocked._id];
          await blocker.save();
          expect((await search(owner, filters)).features).toEqual([]);
          blocker.blocked = [];
          await blocker.save();
        }

        for (const member of [shared, stranger]) {
          for (const change of [
            { public: false },
            { roles: ['suspended'] },
            { roles: ['shadowban'] },
          ]) {
            await User.updateOne({ _id: member._id }, { $set: change });
            expect((await search(owner, filters)).features).toEqual([]);
            await User.updateOne(
              { _id: member._id },
              { $set: { public: true, roles: ['user'] } },
            );
          }
        }
        expect(ids((await search(owner, filters)).features)).toEqual([
          host._id.toString(),
        ]);
      });
    });

    it('names the required coordinates when one is invalid', async () => {
      const { statusCode, message } = await search(owner, undefined, {});

      expect(statusCode).toBe(400);
      expect(message).toBe(
        'Invalid or missing coordinate. Required coordinates: southWestLat, southWestLng, northEastLat, northEastLng.',
      );
    });

    it('accepts decimal and exponent notation for coordinates', async () => {
      for (const southWestLat of ['5e0', '1E+0', '5e-10', '+5.5', '.5']) {
        const { statusCode } = await search(owner, undefined, {
          ...validCoords,
          southWestLat,
        });
        expect(statusCode, southWestLat).toBe(200);
      }
    });

    it('rejects coordinates that are not plain numbers', async () => {
      for (const southWestLat of [
        '12,2',
        '1 2',
        '1x5',
        '1ee5',
        '1e+x',
        '1e999',
        '14.',
        '12foo',
        '3.33.33',
      ]) {
        const { statusCode, message } = await search(owner, undefined, {
          ...validCoords,
          southWestLat,
        });
        expect(statusCode, southWestLat).toBe(400);
        expect(
          message.startsWith('Invalid or missing coordinate.'),
          southWestLat,
        ).toBe(true);
      }
    });

    it('returns each offer as a GeoJSON point at its fuzzy location', async () => {
      const offer = await createOffer(owner._id, {
        type: 'host',
        status: 'maybe',
        location: [15, 25],
      });
      const stored = required(await Offer.findById(offer._id));
      const [lat, lng] = Array.from(required(stored.locationFuzzy));

      const { features } = await search(owner);

      expect(features).toEqual([
        {
          type: 'Feature',
          properties: {
            id: offer._id.toString(),
            status: 'maybe',
            type: 'host',
            offer: 'host-maybe',
          },
          geometry: { type: 'Point', coordinates: [lng, lat] },
        },
      ]);
    });

    it('lists offers that are available, maybe available or without a status', async () => {
      const yes = await createOffer(owner._id, {
        status: 'yes',
        location: [15, 25],
      });
      const maybe = await createOffer(owner._id, {
        status: 'maybe',
        location: [15.1, 25.1],
      });
      await createOffer(owner._id, { status: 'no', location: [15.2, 25.2] });
      const withoutStatus = await createOffer(owner._id, {
        location: [15.3, 25.3],
      });
      await Offer.updateOne(
        { _id: withoutStatus._id },
        { $unset: { status: 1 } },
      );

      const { features } = await search(owner);

      expect(ids(features)).toEqual(idsOf(yes, maybe, withoutStatus));
    });

    it('hides offers of suspended, shadowbanned and non-public members', async () => {
      const visible = await createOffer(stranger._id, { location: [15, 25] });
      for (const [index, update] of [
        { roles: ['user', 'suspended'] },
        { roles: ['user', 'shadowban'] },
        { public: false },
      ].entries()) {
        const hidden = await memberWith(update);
        await createOffer(hidden._id, { location: [16 + index, 26] });
      }

      const { features } = await search(owner);

      expect(ids(features)).toEqual(idsOf(visible));
    });

    it('works for a viewer without circle memberships', async () => {
      const offer = await createOffer(stranger._id, { location: [15, 25] });
      const viewer = {
        _id: owner._id,
        public: true,
      } as unknown as UserDocument;

      const { statusCode, features } = await search(viewer);

      expect(statusCode).toBe(200);
      expect(ids(features)).toEqual(idsOf(offer));
    });

    it('ignores empty or malformed filter values', async () => {
      const hostOffer = await createOffer(owner._id, {
        type: 'host',
        location: [15, 25],
      });
      const meetOffer = await createOffer(owner._id, {
        type: 'meet',
        location: [15.1, 25.1],
      });
      const everything = idsOf(hostOffer, meetOffer);

      for (const filters of [
        { tribes: [] },
        { tribes: { a: 1 } },
        { types: [] },
        { types: { 0: 'host', length: 1 } },
        { types: ['unknown'] },
        { languages: [] },
        { languages: { 0: 'fin', length: 1 } },
        { languages: ['not-a-language', 5] },
        { seen: {} },
        { seen: 'abc' },
        { seen: null },
      ]) {
        await User.updateOne(
          { _id: owner._id },
          { seen: new Date(Date.now() - 60 * 60 * 1000) },
        );
        const { statusCode, features } = await search(owner, filters);
        expect(statusCode, JSON.stringify(filters)).toBe(200);
        expect(ids(features), JSON.stringify(filters)).toEqual(everything);
      }
    });

    it('rejects tribe ids that are not strings with the invalid id message', async () => {
      const { statusCode, message } = await search(owner, { tribes: [12] });

      expect(statusCode).toBe(400);
      expect(message).toBe('Cannot interpret id.');
    });

    it('filters by language codes, ignoring unknown ones', async () => {
      const first = await memberWith({ languages: ['iso_639_3-aaa'] });
      const second = await memberWith({ languages: ['iso_639_3-aab'] });
      const other = await memberWith({ languages: ['fin'] });
      const firstOffer = await createOffer(first._id, { location: [15, 25] });
      const secondOffer = await createOffer(second._id, {
        location: [15.1, 25.1],
      });
      await createOffer(other._id, { location: [15.2, 25.2] });

      const { features } = await search(owner, {
        languages: ['iso_639_3-aaa', 'iso_639_3-aab', 'not-a-language'],
      });

      expect(ids(features)).toEqual(idsOf(firstOffer, secondOffer));
    });

    it('filters by last seen', async () => {
      const recent = await memberWith({ seen: new Date() });
      const old = await memberWith({
        seen: new Date(Date.now() - 90 * 24 * 60 * 60 * 1000),
      });
      const recentOffer = await createOffer(recent._id, { location: [15, 25] });
      await createOffer(old._id, { location: [15.1, 25.1] });

      const { features } = await search(owner, { seen: { days: 30 } });

      expect(ids(features)).toEqual(idsOf(recentOffer));
    });

    it('logs the failure when the map query fails', async () => {
      const log = stubMethod(winston, 'log');
      stubMethod(Offer, 'aggregate').mockReturnValue({
        exec: () => Promise.reject(new Error('aggregate failed')),
      } as unknown as ReturnType<typeof Offer.aggregate>);

      const { statusCode } = await search(owner);

      expect(statusCode).toBe(400);
      expect(log.mock.calls.map(args => args.slice(0, 2))).toContainEqual([
        'error',
        'Querying for offers caused an error. #g28fb1',
      ]);
      expect((log.mock.calls[0] as unknown[])[2]).toHaveProperty('error');
    });

    it('respects showOnlyInMyCircles on offers', async () => {
      const tribe = await mongoose
        .model('Tribe')
        .create({ label: 'Circle Tribe' });
      const [member, outsider] = await utils.saveUsers(
        utils.generateUsers(2, { public: true }),
      );
      const memberDoc = required(await User.findById(member._id));
      memberDoc.member = [{ tribe: tribe._id, since: new Date() }];
      await memberDoc.save();
      const viewerDoc = await User.findById(outsider._id);

      await createOffer(member._id, {
        type: 'host',
        showOnlyInMyCircles: true,
      });
      await createOffer(member._id, {
        type: 'host',
        showOnlyInMyCircles: false,
        location: [11, 21],
      });

      const { res } = await runHandler(res =>
        list(
          {
            user: viewerDoc,
            query: {
              ...validCoords,
              filters: JSON.stringify({ types: ['host'] }),
            },
          },
          res,
        ),
      );
      expect(res.statusCode).toBe(200);
      expect(res.body.features.length).toBe(1);
    });
  });

  describe('getOffer', () => {
    it('responds with 404 without an offer', async () => {
      const { res } = await runHandler(res =>
        offersController.getOffer({ user: owner }, res),
      );
      expect(res.statusCode).toBe(404);
    });

    it('responds with 404 when the offer is missing a location', async () => {
      const { res } = await runHandler(res =>
        offersController.getOffer(
          { user: owner, offer: { user: owner, location: null } },
          res,
        ),
      );

      expect(res.statusCode).toBe(404);
    });

    it('returns a sanitized offer', async () => {
      const offer = await createOffer(owner._id, {
        description: '<p>Hosting <script>alert()</script></p>',
        noOfferDescription: '<p>Unavailable <script>alert()</script></p>',
      });
      const offerReq = populatedOffer(
        await Offer.findById(offer._id).populate(
          'user',
          userProfile.userListingProfileFields,
        ),
      );
      const { res } = await runHandler(res =>
        offersController.getOffer({ user: owner, offer: offerReq }, res),
      );
      expect(res.statusCode).toBe(200);
      expect(res.body.type).toBe('host');
      expect(res.body.description).not.toContain('script');
      expect(res.body.noOfferDescription).not.toContain('script');
    });

    it('hides contact details from shadowbanned viewers', async () => {
      const offer = await createOffer(owner._id, {
        description:
          '<p>Write to member@example.org or visit https://example.org/offer.</p>',
        noOfferDescription: '<p>Call (555) 666-7777 instead.</p>',
      });
      const offerReq = populatedOffer(
        await Offer.findById(offer._id).populate(
          'user',
          userProfile.userListingProfileFields,
        ),
      );
      stranger.roles = ['user', 'shadowban'];

      const { res } = await runHandler(res =>
        offersController.getOffer({ user: stranger, offer: offerReq }, res),
      );

      expect(res.statusCode).toBe(200);
      expect(res.body.description).toBe('Write to  or visit .');
      expect(res.body.noOfferDescription).toBe('Call  instead.');
    });

    it('keeps contact details for offer owners and administrative viewers', async () => {
      const offer = await createOffer(owner._id, {
        description: '<p>Visit https://example.org/offer.</p>',
      });
      const offerReq = populatedOffer(
        await Offer.findById(offer._id).populate(
          'user',
          userProfile.userListingProfileFields,
        ),
      );
      stranger.roles = ['user', 'admin', 'shadowban'];

      const ownerResult = await runHandler(res =>
        offersController.getOffer({ user: owner, offer: offerReq }, res),
      );
      const adminResult = await runHandler(res =>
        offersController.getOffer({ user: stranger, offer: offerReq }, res),
      );

      expect(ownerResult.res.body.description).toContain(
        'https://example.org/offer',
      );
      expect(adminResult.res.body.description).toContain(
        'https://example.org/offer',
      );
    });

    it('returns precise location when the offer user is an owner id', async () => {
      const offer = {
        _id: new mongoose.Types.ObjectId(),
        type: 'host',
        status: 'yes',
        user: owner._id.toString(),
        location: [12, 22],
        locationFuzzy: [10, 20],
        toObject() {
          return {
            _id: this._id,
            type: this.type,
            status: this.status,
            user: this.user,
            location: this.location,
            locationFuzzy: this.locationFuzzy,
          };
        },
      };

      const { res } = await runHandler(res =>
        offersController.getOffer({ user: owner, offer }, res),
      );

      expect(res.statusCode).toBe(200);
      expect(res.body.location).toEqual([12, 22]);
    });

    it('returns fuzzy location to non-owners', async () => {
      const offer = await createOffer(owner._id, {
        location: [12, 22],
        locationFuzzy: [10, 20],
      });
      const offerReq = populatedOffer(
        await Offer.findById(offer._id).populate(
          'user',
          userProfile.userListingProfileFields,
        ),
      );

      const { res } = await runHandler(res =>
        offersController.getOffer({ user: stranger, offer: offerReq }, res),
      );

      expect(res.statusCode).toBe(200);
      expect(res.body.location).toEqual([10, 20]);
    });

    it('returns fuzzy location without an authenticated viewer', async () => {
      const offer = await createOffer(owner._id);
      const offerReq = populatedOffer(
        await Offer.findById(offer._id).populate(
          'user',
          userProfile.userListingProfileFields,
        ),
      );

      const { res } = await runHandler(res =>
        offersController.getOffer({ offer: offerReq }, res),
      );

      expect(res.statusCode).toBe(200);
      expect(res.body.location).toEqual(
        Array.from(required(offerReq.locationFuzzy)),
      );
    });

    it('returns 400 when populating tribe memberships fails', async () => {
      const offer = await createOffer(owner._id);
      const offerReq = populatedOffer(
        await Offer.findById(offer._id).populate(
          'user',
          userProfile.userListingProfileFields,
        ),
      );
      offerReq.user.member = [{ tribe: new mongoose.Types.ObjectId() }];

      const populate = stubMethod(User, 'populate');
      populate.mockRejectedValue(new Error('populate failed'));

      const { res } = await runHandler(res =>
        offersController.getOffer({ user: owner, offer: offerReq }, res),
      );
      expect(res.statusCode).toBe(400);
    });

    it('returns an offer when the owner has no tribe memberships', async () => {
      const offer = await createOffer(owner._id);
      const offerReq = populatedOffer(
        await Offer.findById(offer._id).populate(
          'user',
          userProfile.userListingProfileFields,
        ),
      );
      offerReq.user.member = [];

      const { res } = await runHandler(res =>
        offersController.getOffer({ user: owner, offer: offerReq }, res),
      );
      expect(res.statusCode).toBe(200);
      expect(res.body.type).toBe('host');
    });

    it('leaves out descriptions the offer does not have', async () => {
      const offer = {
        _id: new mongoose.Types.ObjectId(),
        type: 'host',
        user: { _id: owner._id },
        location: [12, 22],
        toObject() {
          return {
            _id: this._id,
            type: this.type,
            user: this.user,
            location: this.location,
          };
        },
      };

      const { res } = await runHandler(res =>
        offersController.getOffer({ user: owner, offer }, res),
      );

      expect(res.statusCode).toBe(200);
      expect(res.body).not.toHaveProperty('description');
      expect(res.body).not.toHaveProperty('noOfferDescription');
    });

    it('does not look up tribes for an owner without memberships', async () => {
      const populate = stubMethod(User, 'populate');
      populate.mockRejectedValue(new Error('populate failed'));
      const offerOf = (user: Record<string, unknown>) => ({
        _id: new mongoose.Types.ObjectId(),
        type: 'host',
        user,
        location: [12, 22],
        toObject() {
          return {
            _id: this._id,
            type: this.type,
            user: this.user,
            location: this.location,
          };
        },
      });

      for (const user of [{ _id: owner._id }, { _id: owner._id, member: [] }]) {
        const { res } = await runHandler(res =>
          offersController.getOffer({ user: owner, offer: offerOf(user) }, res),
        );
        expect(res.statusCode).toBe(200);
      }
      expect(populate).not.toHaveBeenCalled();
    });

    it('logs and answers with the default message when the tribe lookup fails', async () => {
      const log = stubMethod(winston, 'log');
      stubMethod(User, 'populate').mockRejectedValue(
        new Error('populate failed'),
      );
      const offer = await createOffer(owner._id);
      const offerReq = populatedOffer(
        await Offer.findById(offer._id).populate(
          'user',
          userProfile.userListingProfileFields,
        ),
      );
      offerReq.user.member = [{ tribe: new mongoose.Types.ObjectId() }];

      const { res } = await runHandler(res =>
        offersController.getOffer({ user: owner, offer: offerReq }, res),
      );

      expect(res.statusCode).toBe(400);
      expect(res.body.message).toBe(
        'Snap! Something went wrong. If this keeps happening, please contact us.',
      );
      expect(log.mock.calls.map(args => args.slice(0, 2))).toContainEqual([
        'error',
        'Failed to load offer. #g34gss',
      ]);
      expect((log.mock.calls[0] as unknown[])[2]).toHaveProperty('error');
    });

    it('returns an offer when tribe memberships are undefined', async () => {
      const offer = await createOffer(owner._id);
      const offerReq = populatedOffer(
        await Offer.findById(offer._id).populate(
          'user',
          userProfile.userListingProfileFields,
        ),
      );
      delete offerReq.user.member;

      const { res } = await runHandler(res =>
        offersController.getOffer({ user: owner, offer: offerReq }, res),
      );
      expect(res.statusCode).toBe(200);
      expect(res.body.type).toBe('host');
    });
  });

  describe('listOffersByUser', () => {
    it('returns the offers attached to the request', async () => {
      const attachedOffer: OfferPayload<
        import('mongoose').Types.ObjectId,
        Date
      > = {
        _id: new mongoose.Types.ObjectId(),
        type: 'host',
        user: owner._id,
        location: [1, 2],
      };
      const { res } = await runHandler(res =>
        offersController.listOffersByUser({ offers: [attachedOffer] }, res),
      );
      expect(res.body).toEqual([attachedOffer]);
    });

    it('returns an empty list when no offers are attached to the request', async () => {
      const { res } = await runHandler(res =>
        offersController.listOffersByUser({}, res),
      );

      expect(res.body).toEqual([]);
    });
  });

  describe('offersByUserId', () => {
    it('responds with 403 without a user', async () => {
      const { res } = await runHandler((res, next) =>
        offersController.offersByUserId({}, res, next, owner._id.toString()),
      );
      expect(res.statusCode).toBe(403);
    });

    it('responds with 400 for an invalid id', async () => {
      const { res } = await runHandler((res, next) =>
        offersController.offersByUserId({ user: owner }, res, next, 'bad-id'),
      );
      expect(res.statusCode).toBe(400);
    });

    it('responds with 404 when there are no offers', async () => {
      const { res } = await runHandler((res, next) =>
        offersController.offersByUserId(
          { user: owner, query: {} },
          res,
          next,
          new mongoose.Types.ObjectId().toString(),
        ),
      );
      expect(res.statusCode).toBe(404);
    });

    it('calls next and attaches offers filtered by type', async () => {
      await createOffer(owner._id, { type: 'host' });
      const ownerDoc = required(await User.findById(owner._id));
      const { nextCalled } = await runHandler((res, next) =>
        offersController.offersByUserId(
          { user: ownerDoc, query: { types: 'host' } },
          res,
          next,
          owner._id.toString(),
        ),
      );
      expect(nextCalled).toBe(true);
    });

    it('lists only the unexpired offers of the user', async () => {
      const current = await createOffer(owner._id, { type: 'host' });
      const expiring = await createOffer(owner._id, {
        type: 'meet',
        validUntil: new Date(Date.now() + 24 * 60 * 60 * 1000),
      });
      const expired = await createOffer(owner._id, { type: 'meet' });
      await Offer.updateOne(
        { _id: expired._id },
        { validUntil: new Date(Date.now() - 24 * 60 * 60 * 1000) },
      );
      await createOffer(stranger._id, { type: 'host' });
      const req = {
        user: required(await User.findById(owner._id)),
        query: {},
      } as ByUserRequest;

      const { nextCalled } = await runHandler((res, next) =>
        offersController.offersByUserId(req, res, next, owner._id.toString()),
      );

      expect(nextCalled).toBe(true);
      expect(
        required(req.offers)
          .map(offer => String(offer._id))
          .sort(),
      ).toEqual(idsOf(current, expiring));
    });

    it('narrows the offers to the requested valid types', async () => {
      const host = await createOffer(owner._id, { type: 'host' });
      const meet = await createOffer(owner._id, { type: 'meet' });
      const cases: Array<[string, OfferDocument[]]> = [
        ['host', [host]],
        ['meet,host', [host, meet]],
        ['host,bogus', [host]],
        ['host,host,meet', [host, host]],
        ['bogus,,', [host, meet]],
        ['', [host, meet]],
      ];

      for (const [types, expected] of cases) {
        const req = {
          user: required(await User.findById(owner._id)),
          query: { types },
        } as ByUserRequest;
        await runHandler((res, next) =>
          offersController.offersByUserId(req, res, next, owner._id.toString()),
        );
        expect(
          required(req.offers)
            .map(offer => String(offer._id))
            .sort(),
          String(types),
        ).toEqual(
          [...new Set(expected.map(offer => offer._id.toString()))].sort(),
        );
      }
    });

    it('ignores requested types when schema enum values are unavailable', async () => {
      await createOffer(owner._id, { type: 'host' });
      const ownerDoc = required(await User.findById(owner._id));
      const typePath = Offer.schema.path(
        'type',
      ) as import('mongoose').SchemaType & { enumValues?: string[] };
      const enumValues = typePath.enumValues;
      typePath.enumValues = undefined;

      try {
        const { nextCalled } = await runHandler((res, next) =>
          offersController.offersByUserId(
            { user: ownerDoc, query: { types: 'host' } },
            res,
            next,
            owner._id.toString(),
          ),
        );
        expect(nextCalled).toBe(true);
      } finally {
        typePath.enumValues = enumValues;
      }
    });

    it('ignores invalid requested types', async () => {
      await createOffer(owner._id, { type: 'host' });
      const ownerDoc = required(await User.findById(owner._id));

      const { nextCalled } = await runHandler((res, next) =>
        offersController.offersByUserId(
          { user: ownerDoc, query: { types: 'invalid' } },
          res,
          next,
          owner._id.toString(),
        ),
      );

      expect(nextCalled).toBe(true);
    });

    it('passes lookup errors to next', async () => {
      const findOffers = stubMethod(Offer, 'find') as unknown as Mock<
        (
          ...args: [
            import('mongoose').QueryFilter<OfferRecord>,
            (error: Error | null, offers?: OfferDocument[]) => void,
          ]
        ) => void
      >;
      findOffers.mockImplementation(() =>
        Promise.reject(new Error('lookup failed')),
      );

      const { nextArg } = await runHandler((res, next) =>
        offersController.offersByUserId(
          { user: owner, query: {} },
          res,
          next,
          owner._id.toString(),
        ),
      );
      if (!(nextArg instanceof Error)) throw new Error('Expected lookup error');
      expect(nextArg.message).toBe('lookup failed');
    });
  });

  describe('offerById', () => {
    it('responds with 403 without a user', async () => {
      const { res } = await runHandler((res, next) =>
        offersController.offerById(
          {},
          res,
          next,
          new mongoose.Types.ObjectId().toString(),
        ),
      );
      expect(res.statusCode).toBe(403);
    });

    it('responds with 400 for an invalid id', async () => {
      const { res } = await runHandler((res, next) =>
        offersController.offerById({ user: owner }, res, next, 'bad-id'),
      );
      expect(res.statusCode).toBe(400);
    });

    it('responds with 404 for a missing offer', async () => {
      const { res } = await runHandler((res, next) =>
        offersController.offerById(
          { user: owner },
          res,
          next,
          new mongoose.Types.ObjectId().toString(),
        ),
      );
      expect(res.statusCode).toBe(404);
    });

    it('responds with 404 when loading an offer errors', async () => {
      const findOfferById = stubMethod(Offer, 'findById') as unknown as Mock<
        (...args: [string]) => {
          populate(): {
            exec(
              callback: (
                error: Error | null,
                offer?: OfferDocument | null,
              ) => void,
            ): void;
          };
        }
      >;
      findOfferById.mockReturnValue({
        populate: () => ({
          exec: () => Promise.reject(new Error('lookup failed')),
        }),
      });

      const { res } = await runHandler((res, next) =>
        offersController.offerById(
          { user: owner },
          res,
          next,
          new mongoose.Types.ObjectId().toString(),
        ),
      );

      expect(res.statusCode).toBe(404);
    });

    it('logs the failure when loading an offer errors', async () => {
      const log = stubMethod(winston, 'log');
      stubMethod(Offer, 'findById').mockReturnValue({
        populate: () => ({
          exec: () => Promise.reject(new Error('lookup failed')),
        }),
      } as unknown as ReturnType<typeof Offer.findById>);

      await runHandler((res, next) =>
        offersController.offerById(
          { user: owner },
          res,
          next,
          new mongoose.Types.ObjectId().toString(),
        ),
      );

      expect(log.mock.calls.map(args => args.slice(0, 2))).toContainEqual([
        'error',
        'Getting offer by id caused an error. #2kg3g3',
      ]);
      expect((log.mock.calls[0] as unknown[])[2]).toHaveProperty('error');
    });

    it('calls next and attaches the offer', async () => {
      const offer = await createOffer(owner._id);
      const { nextCalled } = await runHandler((res, next) =>
        offersController.offerById(
          { user: owner },
          res,
          next,
          offer._id.toString(),
        ),
      );
      expect(nextCalled).toBe(true);
    });
  });

  describe('removeAllByUserId', () => {
    it('removes offers without error', done => {
      offersController.removeAllByUserId(
        new mongoose.Types.ObjectId(),
        (err?: Error | null) => {
          expect(err === null || err === undefined).toBe(true);
          done();
        },
      );
    });

    it('removes only the offers of that user', async () => {
      await createOffer(owner._id);
      const kept = await createOffer(stranger._id);

      await new Promise<void>((resolve, reject) =>
        offersController.removeAllByUserId(owner._id, err =>
          err ? reject(err) : resolve(),
        ),
      );

      expect(await Offer.findOne({ user: owner._id })).toBeNull();
      expect(await Offer.findById(kept._id)).not.toBeNull();
    });

    it('passes a failed removal to the callback', async () => {
      stubMethod(Offer, 'deleteMany').mockRejectedValue(
        new Error('remove failed'),
      );

      const error = await new Promise<Error | null | undefined>(resolve =>
        offersController.removeAllByUserId(owner._id, resolve),
      );

      expect(required(error).message).toBe('remove failed');
    });

    it('does not raise when a failed removal has no callback', async () => {
      stubMethod(Offer, 'deleteMany').mockRejectedValue(
        new Error('remove failed'),
      );
      const unhandled: unknown[] = [];
      const onUnhandled = (reason: unknown) => unhandled.push(reason);
      process.on('unhandledRejection', onUnhandled);

      try {
        offersController.removeAllByUserId(owner._id);
        await new Promise(resolve => setTimeout(resolve, 50));
      } finally {
        process.off('unhandledRejection', onUnhandled);
      }

      expect(unhandled).toEqual([]);
    });

    it('does not require a callback', done => {
      const deleteOffers = stubMethod(Offer, 'deleteMany').mockResolvedValue({
        acknowledged: true,
        deletedCount: 0,
      });
      offersController.removeAllByUserId(new mongoose.Types.ObjectId());
      expect(deleteOffers).toHaveBeenCalledTimes(1);
      done();
    });
  });
});
