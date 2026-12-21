import { expect, vi } from 'vitest';
import {
  stubMethod,
  restoreMocks,
} from '../../../../testutils/server/mocks.mts';
import { findDiscoveryOfferLocations } from '../../../offers/server/services/discovery-offers.server.service.mts';
import assert from 'node:assert/strict';
import type {
  ContactModel,
  ContactRecord,
  TribeModel,
  TribeRecord,
} from '../../../../testutils/server/model-contracts.mts';
/**
 * Unit tests for tribes controller list and middleware branches.
 */
import express from 'express';
import mongoose, { type Types } from 'mongoose';

import tribesController from './../../server/controllers/tribes.server.controller.mts';
import {
  memberCircles,
  updateCount,
} from '../../server/services/member-circles.server.service.mts';
import * as utils from '../../../../testutils/server/data.server.testutil.mts';

const Tribe = mongoose.model<TribeRecord, TribeModel>('Tribe');
const Contact = mongoose.model<ContactRecord, ContactModel>('Contact');

interface TestTribeView {
  _id: Types.ObjectId;
  slug: string;
  label?: string;
  count?: number;
}

interface DeferredResponse<Body> {
  statusCode: number;
  body: Body;
  headers: Record<string, string>;
  locals: { url: string; paginate: { href(query: { page?: number }): string } };
  status(code: number): this;
  send(body: unknown): this;
  json(body: unknown): this;
  set(key: string, value: string): this;
  links(links: Record<string, string>): this;
  waitForResponse(): Promise<this>;
}

function deferredResponse<
  Body = Record<string, unknown>,
>(): DeferredResponse<Body> {
  let resolveResponse: (response: DeferredResponse<Body>) => void = () => {};
  const promise = new Promise<DeferredResponse<Body>>(resolve => {
    resolveResponse = resolve;
  });
  const res: DeferredResponse<Body> = {
    statusCode: 200,
    body: {} as Body,
    headers: {} as Record<string, string>,
    locals: {
      url: '/api/tribes/',
      paginate: { href: (query: { page?: number }) => `?page=${query.page}` },
    },
    status(code: number) {
      res.statusCode = code;
      return res;
    },
    send(body: unknown) {
      res.body = body as Body;
      resolveResponse(res);
      return res;
    },
    json(body: unknown) {
      res.body = body as Body;
      resolveResponse(res);
      return res;
    },
    set(key: string, value: string) {
      res.headers[key] = value;
      return res;
    },
    links(links: Record<string, string>) {
      res.headers.Link = Object.entries(links)
        .map(([rel, href]) => `<${href}>; rel="${rel}"`)
        .join(', ');
      return res;
    },
    waitForResponse() {
      return promise;
    },
  };
  return res;
}

describe('Tribes controller unit tests', () => {
  afterEach(() => {
    restoreMocks();
    return utils.clearDatabase();
  });

  it('registers the circle discovery and detail paths', async () => {
    const { register } =
      await import('../../server/routes/tribes.server.routes.mts');
    const app = express();
    const route = vi.spyOn(app, 'route');
    const param = vi.spyOn(app, 'param');
    register(app, findDiscoveryOfferLocations);

    expect(route).toHaveBeenCalledWith('/api/tribes/discovery/connections');
    expect(route).toHaveBeenCalledWith('/api/tribes/:tribe/members');
    expect(route).toHaveBeenCalledWith('/api/tribes/:tribe');
    expect(param).toHaveBeenCalledExactlyOnceWith(
      'tribe',
      tribesController.tribeBySlug,
    );
  });

  describe('listTribes', () => {
    it('returns public tribes sorted by count', async () => {
      await new Tribe({
        label: 'Alpha',
        slug: 'alpha',
        public: true,
        count: 1,
      }).save();
      await new Tribe({
        label: 'Beta',
        slug: 'beta',
        public: true,
        count: 5,
      }).save();

      const res = deferredResponse<TestTribeView[]>();
      tribesController.listTribes(
        { query: {}, protocol: 'https', originalUrl: '/api/tribes' },
        res,
      );
      await res.waitForResponse();
      expect(res.body).toBeInstanceOf(Array);
      expect(res.body).toHaveLength(2);
      expect(res.body[0].slug).toBe('beta');
    });

    it('omits member-only tribes from anonymous catalogue responses', async () => {
      await new Tribe({
        label: 'Naturists',
        slug: 'naturists',
        public: true,
      }).save();
      await new Tribe({
        label: 'Visible',
        slug: 'visible',
        public: true,
      }).save();

      const res = deferredResponse<TestTribeView[]>();
      tribesController.listTribes(
        { query: {}, protocol: 'https', originalUrl: '/api/tribes' },
        res,
      );
      await res.waitForResponse();
      expect(res.body.map(tribe => tribe.slug)).toEqual(['visible']);
    });

    it('sorts tribes alphabetically when requested', async () => {
      await new Tribe({
        label: 'Zulu',
        slug: 'zulu',
        public: true,
        count: 1,
      }).save();
      await new Tribe({
        label: 'Alpha',
        slug: 'alpha-sort',
        public: true,
        count: 5,
      }).save();

      const res = deferredResponse<TestTribeView[]>();
      tribesController.listTribes(
        {
          query: { sortBy: 'alphabetically' },
          protocol: 'https',
          originalUrl: '/api/tribes',
        },
        res,
      );
      await res.waitForResponse();
      expect(res.body[0].slug).toBe('zulu');
    });

    it('includes member-only tribes for signed-in viewers', async () => {
      await new Tribe({
        label: 'Naturists',
        slug: 'naturists',
        public: true,
      }).save();

      const res = deferredResponse<TestTribeView[]>();
      tribesController.listTribes(
        {
          query: {},
          protocol: 'https',
          originalUrl: '/api/tribes',
          user: { roles: ['user'] },
        },
        res,
      );
      await res.waitForResponse();
      expect(res.body.map(tribe => tribe.slug)).toEqual(['naturists']);
    });

    describe('paging', () => {
      const saveTribes = (count: number) =>
        Promise.all(
          Array.from({ length: count }, (_, index) =>
            new Tribe({
              label: `Paged ${index}`,
              slug: `paged-${index}`,
              public: true,
              count: index,
            }).save(),
          ),
        );

      it('takes a multi-digit limit from the request URL', async () => {
        await saveTribes(13);
        const res = deferredResponse<TestTribeView[]>();
        tribesController.listTribes(
          {
            query: { limit: '1' },
            protocol: 'https',
            originalUrl: '/api/tribes?limit=12',
          },
          res,
        );
        await res.waitForResponse();
        expect(res.body).toHaveLength(12);
      });

      it('falls back to the parsed query limit without a URL limit', async () => {
        await saveTribes(3);
        const res = deferredResponse<TestTribeView[]>();
        tribesController.listTribes(
          {
            query: { limit: '2' },
            protocol: 'https',
            originalUrl: '/api/tribes',
          },
          res,
        );
        await res.waitForResponse();
        expect(res.body).toHaveLength(2);
      });

      it('falls back to the query limit when the request has no URL', async () => {
        await saveTribes(3);
        const res = deferredResponse<TestTribeView[]>();
        tribesController.listTribes(
          { query: { limit: '2' }, protocol: 'https' },
          res,
        );
        await res.waitForResponse();
        expect(res.body).toHaveLength(2);
      });

      it('links to the next page, relative to the site, while pages remain', async () => {
        await saveTribes(3);
        const res = deferredResponse<TestTribeView[]>();
        tribesController.listTribes(
          {
            query: { limit: '2', page: 1 },
            protocol: 'https',
            originalUrl: '/api/tribes?limit=2',
          },
          res,
        );
        await res.waitForResponse();
        expect(res.headers.Link).toBe('<?page=2>; rel="next"');
      });

      it('sets no next link on the last page', async () => {
        await saveTribes(3);
        const res = deferredResponse<TestTribeView[]>();
        tribesController.listTribes(
          {
            query: { limit: '2', page: 2 },
            protocol: 'https',
            originalUrl: '/api/tribes?limit=2&page=2',
          },
          res,
        );
        await res.waitForResponse();
        expect(res.body).toHaveLength(1);
        expect(res.headers).not.toHaveProperty('Link');
      });
    });

    it('returns 400 when tribe lookup fails', async () => {
      stubMethod(Tribe, 'find').mockReturnValue({
        select: () => ({
          sort: () => ({
            limit: () => ({
              skip: () => ({
                exec: () => Promise.reject(new Error('find failed')),
              }),
            }),
          }),
        }),
      } as unknown as ReturnType<typeof Tribe.find>);

      const res = deferredResponse<Record<string, unknown>>();
      tribesController.listTribes(
        { query: {}, protocol: 'https', originalUrl: '/api/tribes' },
        res,
      );
      await res.waitForResponse();
      expect(res.statusCode).toBe(400);
    });
  });

  describe('getTribe', () => {
    it('returns an empty object when no tribe is attached', async () => {
      const res = deferredResponse<Record<string, unknown>>();
      await tribesController.getTribe({}, res, () => {});
      await res.waitForResponse();
      expect(res.body).toEqual({});
    });

    it('returns the tribe attached to the request', async () => {
      const tribe = await new Tribe({ label: 'Shown', slug: 'shown' }).save();
      const res = deferredResponse<TestTribeView>();
      await tribesController.getTribe({ tribe }, res, () => {});
      await res.waitForResponse();
      expect(res.body.slug).toBe('shown');
    });

    it('preserves detail when an organiser assignment lookup finds no circle', async () => {
      const tribe = { _id: new mongoose.Types.ObjectId(), slug: 'sample' };
      const res = deferredResponse();
      await tribesController.getTribe(
        { tribe, user: { _id: new mongoose.Types.ObjectId(), public: true } },
        res,
        error => {
          throw error;
        },
      );
      expect(res.body).toEqual(tribe);
    });

    it('returns an empty organiser list when no assigned accounts are visible', async () => {
      const _id = new mongoose.Types.ObjectId();
      const organiserId = new mongoose.Types.ObjectId();
      await Tribe.create({
        _id,
        label: 'Sample circle',
        organiserIds: [organiserId],
      });
      const memberQuery = mongoose.model('User').find();
      const select = vi.spyOn(memberQuery, 'select');
      const find = stubMethod(mongoose.model('User'), 'find').mockReturnValue(
        memberQuery,
      );
      stubMethod(memberQuery, 'exec').mockResolvedValue([]);
      const res = deferredResponse();
      await tribesController.getTribe(
        {
          tribe: { _id },
          user: { _id: new mongoose.Types.ObjectId(), public: true },
        },
        res,
        error => {
          throw error;
        },
      );
      expect(res.body).toHaveProperty('organisers', []);
      expect(find.mock.calls.map(args => args.slice(0, 1))).toContainEqual([
        expect.objectContaining({ _id: { $in: [organiserId], $nin: [] } }),
      ]);
      expect(select).toHaveBeenCalledExactlyOnceWith('username displayName');
    });

    it('forwards an organiser lookup failure to the route error handler', async () => {
      const error = new Error('Assignments unavailable');
      stubMethod(Tribe, 'findById').mockThrow(error);
      const next = vi.fn();
      await tribesController.getTribe(
        {
          tribe: { _id: new mongoose.Types.ObjectId() },
          user: { _id: new mongoose.Types.ObjectId(), public: true },
        },
        deferredResponse(),
        next,
      );
      expect(next).toHaveBeenCalledExactlyOnceWith(error);
    });
  });

  it('checks organiser eligibility before attempting a circle edit', async () => {
    const write = vi.spyOn(Tribe, 'findOneAndUpdate');
    const tribe = { _id: new mongoose.Types.ObjectId() };
    const body = { label: 'Example walkers' };
    const next = vi.fn();

    for (const user of [
      undefined,
      { _id: new mongoose.Types.ObjectId(), roles: ['support-team'] },
    ]) {
      const res = deferredResponse();
      await tribesController.editTribe({ tribe, user, body }, res, next);
      assert.equal(res.statusCode, 403);
    }
    expect(write).not.toHaveBeenCalled();
    expect(next).not.toHaveBeenCalled();
  });

  it('refuses a circle edit if the circle was hidden after its slug was resolved', async () => {
    const memberId = new mongoose.Types.ObjectId();
    const tribe = await Tribe.create({
      label: 'Example walkers',
      organiserIds: [memberId],
    });
    await Tribe.updateOne({ _id: tribe._id }, { public: false });

    const res = deferredResponse();
    const next = vi.fn();
    await tribesController.editTribe(
      {
        tribe,
        user: { _id: memberId, roles: ['user'] },
        body: { label: 'Different walkers' },
      },
      res,
      next,
    );
    assert.equal(res.statusCode, 403);
    assert.equal(
      (await Tribe.findById(tribe._id).orFail().exec()).label,
      tribe.label,
    );
    expect(next).not.toHaveBeenCalled();
  });

  it('passes unexpected circle edit failures to the error handler', async () => {
    const error = new Error('Write unavailable');
    stubMethod(Tribe, 'findOneAndUpdate').mockThrow(error);
    const next = vi.fn();
    await tribesController.editTribe(
      {
        tribe: { _id: new mongoose.Types.ObjectId() },
        user: { _id: new mongoose.Types.ObjectId(), roles: ['user'] },
        body: { label: 'Example walkers' },
      },
      deferredResponse(),
      next,
    );
    expect(next).toHaveBeenCalledExactlyOnceWith(error);
  });

  describe('member circles', () => {
    it('updates the cached member count and returns the updated circle', async () => {
      const tribe = await new Tribe({
        label: 'Counted circle',
        count: 1,
      }).save();

      const updated = await updateCount(tribe._id.toString(), 2, true);
      expect(updated?.count).toBe(3);
      expect((await updateCount(tribe._id, -1))?.count).toBe(3);
      expect((await Tribe.findById(tribe._id))?.count).toBe(2);
    });

    it('waits for pending decrements before reporting a failure', async () => {
      const error = new Error('Circle update failed');
      let completed = false;
      const update = stubMethod(Tribe, 'findByIdAndUpdate');
      update.mockReturnValueOnce({
        exec: () => Promise.reject(error),
      });
      update.mockReturnValueOnce({
        exec: async () => {
          await new Promise<void>(resolve => setImmediate(resolve));
          completed = true;
        },
      });

      await assert.rejects(
        memberCircles.removal.remove({
          _id: new mongoose.Types.ObjectId(),
          member: [
            { tribe: new mongoose.Types.ObjectId() },
            { tribe: new mongoose.Types.ObjectId() },
          ],
        }),
        error,
      );
      assert.equal(completed, true);
    });

    it('leaves every circle of a removed member', async () => {
      const circles = await Tribe.create([
        { label: 'First circle', count: 2 },
        { label: 'Second circle', count: 1 },
      ]);

      await memberCircles.removal.remove({
        _id: new mongoose.Types.ObjectId(),
        member: circles.map(({ _id }) => ({ tribe: _id })),
      });

      const remaining = await Tribe.find().sort('label');
      expect(remaining.map(({ count }) => count)).toEqual([1, 0]);
    });
  });

  describe('tribeBySlug', () => {
    it('refuses member-only circle details to anonymous visitors', async () => {
      const res = deferredResponse();
      let nextCalled = false;

      tribesController.tribeBySlug(
        {},
        res,
        () => {
          nextCalled = true;
        },
        'naturists',
      );
      await res.waitForResponse();
      expect(res.statusCode).toBe(403);
      expect(nextCalled).toBe(false);
    });

    it('attaches a member-only circle for an authenticated member', async () => {
      const tribe = await new Tribe({
        label: 'Naturists',
        slug: 'naturists',
        public: true,
      }).save();
      const res = deferredResponse();
      let nextCalled = false;
      const req: { user: { roles: string[] }; tribe?: TestTribeView } = {
        user: { roles: ['user'] },
      };

      await new Promise<void>(resolve => {
        tribesController.tribeBySlug(
          req,
          res,
          () => {
            nextCalled = true;
            resolve();
          },
          'naturists',
        );
      });
      expect(nextCalled).toBe(true);
      expect(req.tribe?._id?.toString()).toBe(tribe._id.toString());
    });

    it('returns 400 when tribe lookup fails', async () => {
      stubMethod(Tribe, 'findOne').mockReturnValue({
        exec: () => Promise.reject(new Error('find failed')),
      } as unknown as ReturnType<typeof Tribe.findOne>);
      const res = deferredResponse();

      tribesController.tribeBySlug({}, res, () => {}, 'missing-slug');
      const response = await res.waitForResponse();
      expect(response.statusCode).toBe(400);
    });
  });

  describe('listMembers', () => {
    it('supports legacy viewers without a blocked list', async () => {
      const circleId = new mongoose.Types.ObjectId();
      const res = deferredResponse<{
        contacts: unknown[];
        recommenders: unknown[];
        active: unknown[];
      }>();

      await tribesController.listMembers(
        findDiscoveryOfferLocations,
        {
          user: {
            _id: new mongoose.Types.ObjectId(),
            member: [{ tribe: circleId }],
          },
          tribe: { _id: circleId },
        },
        res,
        vi.fn(),
      );

      expect(res.body).toEqual({ contacts: [], recommenders: [], active: [] });
    });

    it('refuses viewers without any circle memberships', async () => {
      const res = deferredResponse();
      let status = 0;
      res.status = (code: number) => {
        status = code;
        res.statusCode = code;
        return res;
      };
      const next = vi.fn();

      await tribesController.listMembers(
        findDiscoveryOfferLocations,
        {
          user: { _id: new mongoose.Types.ObjectId() },
          tribe: { _id: new mongoose.Types.ObjectId() },
        },
        res,
        next,
      );

      expect(status).toBe(403);
      expect(next).not.toHaveBeenCalled();
    });

    it('bounds discovery queries and projects active members in recent order', async () => {
      const circleId = new mongoose.Types.ObjectId();
      const users = vi.spyOn(mongoose.model('User'), 'find');
      const options: unknown[] = [];
      const originalOption = mongoose.Aggregate.prototype.option;
      stubMethod(mongoose.Aggregate.prototype, 'option').mockImplementation(
        function (this: unknown, value: unknown) {
          options.push(value);
          return originalOption.call(this, value as never);
        },
      );
      const res = deferredResponse();

      await tribesController.listMembers(
        findDiscoveryOfferLocations,
        {
          user: {
            _id: new mongoose.Types.ObjectId(),
            member: [{ tribe: circleId }],
          },
          tribe: { _id: circleId },
        },
        res,
        vi.fn(),
      );

      expect(options).toEqual([{ maxTimeMS: 1000 }, { maxTimeMS: 1000 }]);
      const active = users.mock.results[0].value;
      expect(active.projection()!).toMatchObject({ seen: 1, displayName: 1 });
      expect(active.getOptions().sort).toEqual({ seen: -1, _id: 1 });
    });

    it('passes discovery query failures to the error handler', async () => {
      const userId = new mongoose.Types.ObjectId();
      const tribeId = new mongoose.Types.ObjectId();
      const error = new Error('discovery failed');
      stubMethod(Contact, 'aggregate').mockReturnValue({
        option: () => ({
          exec: () => Promise.reject(error),
        }),
      } as unknown as ReturnType<typeof Contact.aggregate>);
      const next = vi.fn();
      const res = deferredResponse();

      await tribesController.listMembers(
        findDiscoveryOfferLocations,
        {
          user: { _id: userId, member: [{ tribe: tribeId }], blocked: [] },
          tribe: { _id: tribeId },
        },
        res,
        next,
      );

      expect(next).toHaveBeenCalledExactlyOnceWith(error);
    });
  });

  it('uses viewer-scoped connection queries and classifies exact activity boundaries', async () => {
    const User = mongoose.model('User');
    const Experience = mongoose.model('Experience');
    const day = 86_400_000;
    const now = new Date('2026-01-31T12:00:00Z');
    vi.useFakeTimers({ now, toFake: ['Date'] });
    const self = new mongoose.Types.ObjectId();
    const ids = Array.from({ length: 4 }, () => new mongoose.Types.ObjectId());
    const contacts = vi.spyOn(Contact, 'distinct');
    const references = vi.spyOn(Experience, 'distinct');
    const users = vi.spyOn(User, 'find');
    const exec = stubMethod(mongoose.Query.prototype, 'exec');
    exec.mockResolvedValueOnce([ids[0]]);
    exec.mockResolvedValueOnce([ids[1]]);
    exec.mockResolvedValueOnce(ids.slice(2));
    exec.mockResolvedValueOnce(
      ids.map((_id, index) => ({
        _id,
        seen: new Date(now.getTime() - [1, 7, 30, 31][index] * day),
      })),
    );
    exec.mockResolvedValueOnce([
      { _id: ids[0], username: 'host', displayName: 'Host' },
    ]);
    exec.mockResolvedValueOnce([]);
    const response = deferredResponse<{
      recent: { activity: string }[];
      hosts: unknown[];
    }>();
    const next = vi.fn();
    await tribesController.listConnections(
      findDiscoveryOfferLocations,
      { user: { _id: self } },
      response,
      next,
    );
    assert.equal(next.mock.calls.length, 0);
    assert.deepEqual(contacts.mock.calls[0], [
      'userTo',
      { userFrom: self, confirmed: true },
    ]);
    assert.deepEqual(contacts.mock.calls[1], [
      'userFrom',
      { userTo: self, confirmed: true },
    ]);
    assert.deepEqual(references.mock.calls[0], [
      'userFrom',
      { userTo: self, public: true, recommend: 'yes' },
    ]);
    const recent = users.mock.results[0].value;
    assert.deepEqual(recent.getFilter().$and?.[1], { _id: { $in: ids } });
    assert.deepEqual(recent.getFilter().seen, {
      $gte: new Date(now.getTime() - 30 * day),
    });
    assert.deepEqual(recent.getOptions().sort, { seen: -1, _id: 1 });
    assert.equal(recent.projection()?.seen, 1);
    assert.deepEqual(users.mock.results[1].value.projection(), {
      username: 1,
      displayName: 1,
      'member.tribe': 1,
    });
    assert.deepEqual(
      response.body.recent.map(row => row.activity),
      ['week', 'month', 'month', 'older'],
    );
    assert.deepEqual(response.body.hosts, []);
  });

  it('passes connection discovery failures to the error handler', async () => {
    const error = new Error('connection discovery failed');
    stubMethod(Contact, 'distinct').mockThrow(error);
    const next = vi.fn();
    await tribesController.listConnections(
      findDiscoveryOfferLocations,
      { user: { _id: new mongoose.Types.ObjectId() } },
      deferredResponse(),
      next,
    );
    expect(next).toHaveBeenCalledExactlyOnceWith(error);
  });
});
