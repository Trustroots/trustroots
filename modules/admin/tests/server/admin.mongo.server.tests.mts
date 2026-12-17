import { expect, vi } from 'vitest';
import {
  stubMethod,
  restoreMocks,
  overrideProperty,
  whenCalledWith,
} from '../../../../testutils/server/mocks.mts';
import mongoose from 'mongoose';
import assert from 'node:assert/strict';
import { captureAgendaInventory } from '../../server/services/agenda-inventory.server.service.mts';
import { BSON } from 'mongodb';
import {
  captureAgendaStorage,
  readAgendaStorageHistory,
} from '../../server/services/agenda-storage.server.service.mts';
import * as adminMongo from '../../server/controllers/admin.mongo.server.controller.mts';
import { readMongoIndexInventory } from '../../server/services/mongo-index-inventory.server.service.mts';

type MongoBody =
  import('../../shared/mongo-diagnostics.mts').MongoDiagnosticsSnapshot;

type Response = {
  statusCode: number;
  headers: Record<string, string>;
  body?: unknown;
  set(name: string, value: string): Response;
  status(code: number): Response;
  json(body: unknown): Response;
};

function mockResponse(): Response {
  const response: Response = {
    statusCode: 200,
    headers: {},
    set(name, value) {
      response.headers[name] = value;
      return response;
    },
    status(code) {
      response.statusCode = code;
      return response;
    },
    json(body) {
      response.body = body;
      return response;
    },
  };
  return response;
}

function mongoBody(response: Response): MongoBody {
  return response.body as MongoBody;
}

describe('Admin Mongo diagnostics', () => {
  const db = mongoose.connection.db!;
  const agenda = db.collection('agendaJobs');
  const archived = db.collection('agendaJobsArchived');
  const inventory = db.collection('agendaInventory');
  const history = db.collection<{ _id: string }>('agendaStorageSnapshots');

  afterEach(async () => {
    restoreMocks();
    await agenda.deleteMany({});
    await archived.deleteMany({});
    await history.deleteMany({});
    await inventory.deleteMany({});
  });

  it('lists collection indexes and verifies the required definitions', async () => {
    const textIndex = {
      name: 'sample_text',
      key: { category: 1, _fts: 'text', _ftsx: 1, created: -1 },
      weights: { title: 2 },
    };
    const list = stubMethod(db, 'listCollections').mockReturnValue({
      toArray: async () => [
        { name: 'users' },
        { name: 'system.profile' },
        { name: 'experiences' },
      ],
    } as never);
    const collection = stubMethod(db, 'collection');
    whenCalledWith(collection, 'users').mockReturnValue({
      listIndexes: () => ({
        toArray: async () => [
          textIndex,
          { name: '_ftsx_1', key: { _ftsx: 1 } },
          {
            name: 'circle_discovery_member_seen',
            key: { 'member.tribe': 1, seen: -1, _id: 1 },
          },
        ],
      }),
    } as never);
    whenCalledWith(collection, 'experiences').mockReturnValue({
      listIndexes: () => ({
        toArray: async () => [
          {
            name: 'circle_discovery_recommenders',
            key: { userTo: 1, public: 1, recommend: 1, created: -1 },
            partialFilterExpression: { recommend: 'yes' },
          },
        ],
      }),
    } as never);

    const result = await readMongoIndexInventory(db);
    assert.deepEqual(result.circleDiscovery, [
      {
        collection: 'users',
        name: 'circle_discovery_member_seen',
        status: 'matches',
      },
      {
        collection: 'experiences',
        name: 'circle_discovery_recommenders',
        status: 'different',
      },
    ]);
    assert.deepEqual(
      result.collections?.map(item => item.name),
      ['experiences', 'users'],
    );
    assert.deepEqual(result.collections?.[1]?.indexes, [
      {
        name: 'sample_text',
        fields: ['category (1)', 'title (text)', 'created (-1)'],
      },
      { name: '_ftsx_1', fields: ['_ftsx (1)'] },
      {
        name: 'circle_discovery_member_seen',
        fields: ['member.tribe (1)', 'seen (-1)', '_id (1)'],
      },
    ]);
    expect(list).toHaveBeenCalledExactlyOnceWith(
      { type: { $in: ['collection', 'timeseries'] } },
      { nameOnly: true, timeoutMS: 5_000 },
    );
  });

  it('reports changed key order and index options as definition differences', async () => {
    stubMethod(db, 'listCollections').mockReturnValue({
      toArray: async () => [{ name: 'users' }],
    } as never);
    const users = db.collection('users');
    whenCalledWith(stubMethod(db, 'collection'), 'users').mockReturnValue(
      users,
    );
    const listIndexes = stubMethod(users, 'listIndexes');
    const differences = {
      'key order': { key: { seen: -1, 'member.tribe': 1, _id: 1 } },
      uniqueness: { unique: true },
      sparse: { sparse: true },
      hidden: { hidden: true },
      collation: { collation: { locale: 'en' } },
      expiry: { expireAfterSeconds: 0 },
    };

    for (const [description, difference] of Object.entries(differences)) {
      listIndexes.mockReturnValue({
        toArray: async () => [
          {
            name: 'circle_discovery_member_seen',
            key: { 'member.tribe': 1, seen: -1, _id: 1 },
            ...difference,
          },
        ],
      } as never);
      const result = await readMongoIndexInventory(db);
      assert.equal(result.circleDiscovery[0]?.status, 'different', description);
    }
  });

  it('distinguishes unreadable indexes from missing indexes', async () => {
    stubMethod(db, 'listCollections').mockReturnValue({
      toArray: async () => [{ name: 'users' }],
    } as never);
    const users = db.collection('users');
    whenCalledWith(stubMethod(db, 'collection'), 'users').mockReturnValue(
      users,
    );
    const listIndexes = stubMethod(users, 'listIndexes').mockThrow(new Error());

    const result = await readMongoIndexInventory(db);
    assert.deepEqual(result.collections, [{ name: 'users', indexes: null }]);
    assert.deepEqual(
      result.circleDiscovery.map(index => index.status),
      ['unavailable', 'missing'],
    );
    expect(listIndexes).toHaveBeenCalledExactlyOnceWith({ timeoutMS: 5_000 });
  });

  it('reports live Mongo metadata, storage statistics and grouped Agenda states', async () => {
    const earlier = new Date('2026-11-12T11:00:00Z');
    const later = new Date('2026-11-12T12:00:00Z');
    await agenda.insertMany([
      { name: 'sample', nextRunAt: later },
      { name: 'sample', disabled: true },
      { name: 'sample', lockedAt: earlier, nextRunAt: later },
      { name: 'sample', failedAt: later, lastFinishedAt: earlier },
      { name: 'sample', failedAt: earlier },
      { name: 'sample', failedAt: earlier, lastFinishedAt: later },
      { name: 'sample' },
      { name: 'sample', failedAt: null, lastFinishedAt: null },
      { lastFinishedAt: earlier },
      { name: 'larger fixture', data: { text: 'x'.repeat(2048) } },
    ]);
    await archived.insertOne({ name: 'archived' });

    const response = mockResponse();
    await adminMongo.diagnostics({} as never, response as never);

    const body = mongoBody(response);
    expect(body.server.version!).toBeTypeOf('string');
    expect(body.server.topology!).toBeOneOf([
      'standalone',
      'replicaSet',
      'sharded',
    ]);
    expect(body.server.fcv!.version).toBeTypeOf('string');
    expect(body.collections.map(collection => collection.status)).toEqual([
      'available',
      'available',
    ]);
    const jobs = body.jobs!;
    const sample = jobs.find(job => job.name === 'sample');
    const largerFixture = jobs.find(job => job.name === 'larger fixture');
    assert.ok(sample);
    assert.ok(largerFixture);
    assert.ok(largerFixture.bsonBytes > sample.bsonBytes);
    assert.ok(jobs.indexOf(largerFixture) < jobs.indexOf(sample));
    assert.equal(sample.total, 8);
    assert.equal(sample.oldestCompletedAt, later.toISOString());
    assert.equal(
      sample.bsonBytes,
      (await agenda.find({ name: 'sample' }).toArray()).reduce(
        (bytes, job) => bytes + BSON.calculateObjectSize(job),
        0,
      ),
    );
    assert.deepEqual(body.history, []);
    expect(sample.counts).toEqual({
      queued: 1,
      disabled: 1,
      locked: 1,
      failed: 2,
      completed: 1,
      unscheduled: 2,
    });
    expect(jobs.find(job => job.name === '(Unnamed job)')!.counts).toEqual({
      completed: 1,
    });
    expect(response.headers['Cache-Control']).toBe('no-store');
  });

  it('serves a dated worker inventory and falls back to it when a fresh query fails', async () => {
    const name = 'inventory fixture';
    await agenda.insertOne({ name });
    await captureAgendaInventory(db);
    await agenda.insertOne({ name });

    const saved = mockResponse();
    await adminMongo.diagnostics({} as never, saved as never);
    assert.equal(
      mongoBody(saved).jobs?.find(job => job.name === name)?.total,
      1,
    );
    assert.match(mongoBody(saved).jobsCapturedAt!, /^\d{4}-\d{2}-\d{2}T/);

    const liveRequest = { query: { liveJobs: 'true' } };
    const live = mockResponse();
    await adminMongo.diagnostics(liveRequest as never, live as never);
    assert.equal(
      mongoBody(live).jobs?.find(job => job.name === name)?.total,
      2,
    );
    assert.equal(mongoBody(live).jobsCapturedAt, null);

    const collection = db.collection.bind(db);
    const aggregate = agenda.aggregate.bind(agenda);
    stubMethod(agenda, 'aggregate').mockImplementation((pipeline, options) => {
      if (pipeline?.[0]?.$group) throw new Error('query timed out');
      return aggregate(pipeline, options);
    });
    stubMethod(db, 'collection').mockImplementation((name: string) =>
      name === 'agendaJobs' ? agenda : collection(name),
    );

    const fallback = mockResponse();
    await adminMongo.diagnostics(liveRequest as never, fallback as never);
    assert.deepEqual(mongoBody(fallback).jobs, mongoBody(saved).jobs);
    assert.equal(
      mongoBody(fallback).jobsCapturedAt,
      mongoBody(saved).jobsCapturedAt,
    );
  });

  it('uses live job counts when the saved inventory cannot be read', async () => {
    const name = 'live inventory fallback fixture';
    await agenda.insertOne({ name });
    const findOne = stubMethod(inventory, 'findOne').mockRejectedValue(
      new Error('inventory unavailable'),
    );
    const collection = db.collection.bind(db);
    stubMethod(db, 'collection').mockImplementation((collectionName: string) =>
      collectionName === 'agendaInventory'
        ? inventory
        : collection(collectionName),
    );

    const response = mockResponse();
    await adminMongo.diagnostics({} as never, response as never);

    expect(findOne).toHaveBeenCalledTimes(1);
    assert.equal(
      mongoBody(response).jobs?.find(job => job.name === name)?.total,
      1,
    );
    assert.equal(mongoBody(response).jobsCapturedAt, null);
  });

  it('keeps the first capture on each UTC date and prunes expired readings', async () => {
    const now = new Date('2025-02-01T03:00:00Z');
    const oldest = new Date('2025-01-03T03:00:00Z');
    await captureAgendaStorage(db, new Date('2025-01-02T03:00:00Z'));
    await captureAgendaStorage(db, oldest);
    await agenda.insertOne({
      name: 'diagnostics fixture',
      data: { text: 'Private fixture body' },
    });
    await captureAgendaStorage(db, now);
    await agenda.insertOne({ name: 'later job' });
    await captureAgendaStorage(db, new Date('2025-02-01T23:59:00Z'));

    const readings = await readAgendaStorageHistory(db, now);
    assert.deepEqual(
      readings.map(reading => reading.capturedAt),
      [now.toISOString(), oldest.toISOString()],
    );
    const live = readings[0]!.collections[0]!;
    assert.equal(live.status === 'available' && live.count, 1);
    assert.doesNotMatch(JSON.stringify(readings), /Private fixture body/);
    assert.equal(await history.countDocuments({ _id: '2025-01-02' }), 0);

    const nextDay = new Date('2025-02-02T00:00:00Z');
    await captureAgendaStorage(db, nextDay);
    assert.equal(await history.countDocuments({ _id: '2025-01-03' }), 0);
    assert.equal((await readAgendaStorageHistory(db, now)).length, 1);
    assert.equal((await readAgendaStorageHistory(db, nextDay)).length, 2);
  });

  it('does not persist a capture when storage statistics are unavailable', async () => {
    stubMethod(agenda, 'aggregate').mockThrow(new Error('unavailable'));
    const collection = stubMethod(db, 'collection');
    whenCalledWith(collection, 'agendaJobs').mockReturnValue(agenda);
    whenCalledWith(collection, 'agendaJobsArchived').mockReturnValue(archived);
    whenCalledWith(collection, 'agendaStorageSnapshots').mockReturnValue(
      history as never,
    );
    stubMethod(db, 'listCollections').mockReturnValue({
      toArray: async () => [{ name: 'agendaJobs' }],
    } as never);

    await assert.rejects(
      captureAgendaStorage(db),
      /statistics are unavailable/,
    );
    assert.equal(await history.countDocuments({}), 0);
  });

  it('recognises a sharded topology and FCV target-version transition', async () => {
    const admin = db.admin();
    stubMethod(db, 'admin').mockReturnValue(admin);
    const command = stubMethod(admin, 'command');
    whenCalledWith(command, { buildInfo: 1 }).mockResolvedValue({
      version: '7.0.1',
    });
    whenCalledWith(command, { hello: 1 }).mockResolvedValue({
      msg: 'isdbgrid',
    });
    whenCalledWith(command, {
      getParameter: 1,
      featureCompatibilityVersion: 1,
    }).mockResolvedValue({
      featureCompatibilityVersion: {
        version: '6.0',
        targetVersion: '7.0',
      },
    });

    const response = mockResponse();
    await adminMongo.diagnostics({} as never, response as never);
    expect(mongoBody(response).server).toEqual({
      version: '7.0.1',
      topology: 'sharded',
      fcv: { version: '6.0', targetVersion: '7.0', transitioning: true },
    });
  });

  it('recognises replica sets and FCV previous-version transitions', async () => {
    const admin = db.admin();
    stubMethod(db, 'admin').mockReturnValue(admin);
    const command = stubMethod(admin, 'command');
    whenCalledWith(command, { buildInfo: 1 }).mockResolvedValue({
      version: '7.0.1',
    });
    whenCalledWith(command, { hello: 1 }).mockResolvedValue({
      setName: 'replica-set',
    });
    whenCalledWith(command, {
      getParameter: 1,
      featureCompatibilityVersion: 1,
    }).mockResolvedValue({
      featureCompatibilityVersion: {
        version: '7.0',
        previousVersion: '6.0',
      },
    });

    const response = mockResponse();
    await adminMongo.diagnostics({} as never, response as never);
    expect(mongoBody(response).server).toEqual({
      version: '7.0.1',
      topology: 'replicaSet',
      fcv: { version: '7.0', targetVersion: null, transitioning: true },
    });
  });

  it('uses isMaster on older servers and reports unavailable metadata independently', async () => {
    stubMethod(db, 'listCollections').mockReturnValue({
      toArray: async () => [],
    } as never);
    const admin = db.admin();
    stubMethod(db, 'admin').mockReturnValue(admin);
    const command = stubMethod(admin, 'command');
    whenCalledWith(command, { buildInfo: 1 }).mockRejectedValue(
      new Error('unavailable'),
    );
    whenCalledWith(command, { hello: 1 }).mockRejectedValue(
      new Error('unknown command'),
    );
    whenCalledWith(command, { isMaster: 1 }).mockResolvedValue({});
    whenCalledWith(command, {
      getParameter: 1,
      featureCompatibilityVersion: 1,
    }).mockRejectedValue(new Error('unavailable'));

    const response = mockResponse();
    await adminMongo.diagnostics({} as never, response as never);
    expect(mongoBody(response).server).toEqual({
      version: null,
      topology: 'standalone',
      fcv: null,
    });
    expect(mongoBody(response).collections[0]!.status).toBe('missing');
    assert.deepEqual(mongoBody(response).jobs, []);
  });

  it('reports unavailable topology when both hello commands fail', async () => {
    const admin = db.admin();
    stubMethod(db, 'admin').mockReturnValue(admin);
    const command = stubMethod(admin, 'command').mockRejectedValue(
      new Error('Unavailable'),
    );
    whenCalledWith(command, { buildInfo: 1 }).mockResolvedValue({
      version: '7.0.1',
    });

    const response = mockResponse();
    await adminMongo.diagnostics({} as never, response as never);
    assert.deepEqual(mongoBody(response).server, {
      version: '7.0.1',
      topology: null,
      fcv: null,
    });
  });

  it('sums shard storage and reads reusable space from older WiredTiger stats', async () => {
    const list = stubMethod(db, 'listCollections').mockReturnValue({
      toArray: async () => [
        { name: 'agendaJobs' },
        { name: 'agendaJobsArchived' },
      ],
    } as never);
    const aggregate = vi.fn();
    const collection = stubMethod(db, 'collection').mockImplementation(
      (name: string) => {
        const rows =
          name === 'agendaJobs'
            ? [
                {
                  storageStats: {
                    count: 2,
                    storageSize: 20,
                    totalIndexSize: 4,
                    wiredTiger: {
                      'block-manager': { 'file bytes available for reuse': 3 },
                    },
                  },
                },
                {
                  storageStats: {
                    count: 5,
                    storageSize: 50,
                    totalIndexSize: 10,
                    wiredTiger: {
                      'block-manager': { 'file bytes available for reuse': 7 },
                    },
                  },
                },
              ]
            : [
                {
                  storageStats: {
                    count: 0,
                    storageSize: 0,
                    totalIndexSize: 0,
                  },
                },
                {
                  storageStats: {
                    count: 1,
                    storageSize: 10,
                    totalIndexSize: 2,
                    wiredTiger: {},
                  },
                },
                {
                  storageStats: {
                    count: 2,
                    storageSize: 20,
                    totalIndexSize: 4,
                    freeStorageSize: 5,
                  },
                },
              ];
        return {
          aggregate: (pipeline: unknown[], options: unknown) => {
            aggregate(name, pipeline, options);
            return { toArray: async () => rows };
          },
        } as never;
      },
    );
    const admin = db.admin();
    stubMethod(db, 'admin').mockReturnValue(admin);
    const command = stubMethod(admin, 'command');
    whenCalledWith(command, { buildInfo: 1 }).mockResolvedValue({
      version: '4.4.29',
    });
    whenCalledWith(command, { hello: 1 }).mockRejectedValue(
      new Error('unknown command'),
    );
    whenCalledWith(command, { isMaster: 1 }).mockResolvedValue({});
    whenCalledWith(command, {
      getParameter: 1,
      featureCompatibilityVersion: 1,
    }).mockResolvedValue({ featureCompatibilityVersion: { version: '4.4' } });

    const response = mockResponse();
    await adminMongo.diagnostics({} as never, response as never);
    const body = mongoBody(response);
    assert.deepEqual(body.server.fcv, {
      version: '4.4',
      targetVersion: null,
      transitioning: false,
    });
    expect(body.collections[0]!).toEqual({
      name: 'agendaJobs',
      status: 'available',
      count: 7,
      storageBytes: 70,
      indexBytes: 14,
      reusableBytes: 10,
    });
    assert.deepEqual(body.collections[1], {
      name: 'agendaJobsArchived',
      status: 'available',
      count: 3,
      storageBytes: 30,
      indexBytes: 6,
      reusableBytes: null,
    });
    expect(list).toHaveBeenCalledWith(
      { name: { $in: ['agendaJobs', 'agendaJobsArchived'] } },
      { nameOnly: true, maxTimeMS: 5_000 },
    );
    for (const name of ['agendaJobs', 'agendaJobsArchived']) {
      expect(aggregate).toHaveBeenCalledWith(
        name,
        [{ $collStats: { storageStats: {} } }],
        { maxTimeMS: 5_000 },
      );
    }
    expect(aggregate).toHaveBeenCalledWith('agendaJobs', expect.any(Array), {
      maxTimeMS: 15_000,
      allowDiskUse: false,
    });
    for (const request of [
      { buildInfo: 1 },
      { hello: 1 },
      { isMaster: 1 },
      { getParameter: 1, featureCompatibilityVersion: 1 },
    ]) {
      expect(command).toHaveBeenCalledWith(request, { timeoutMS: 5_000 });
    }
    expect(collection.mock.calls.length).toBe(7);
    assert.equal(body.history, null);
  });

  it('marks storage and job counts unavailable when their reads fail', async () => {
    stubMethod(db, 'listCollections').mockReturnValue({
      toArray: async () => [
        { name: 'agendaJobs' },
        { name: 'agendaJobsArchived' },
      ],
    } as never);
    stubMethod(db, 'collection').mockImplementation(
      () =>
        ({
          aggregate: () => ({
            toArray: async () => {
              throw new Error('unavailable');
            },
          }),
        }) as never,
    );
    const admin = db.admin();
    stubMethod(db, 'admin').mockReturnValue(admin);
    const command = stubMethod(admin, 'command');
    whenCalledWith(command, { buildInfo: 1 }).mockResolvedValue({
      version: '7.0.1',
    });
    whenCalledWith(command, { hello: 1 }).mockResolvedValue({});
    whenCalledWith(command, {
      getParameter: 1,
      featureCompatibilityVersion: 1,
    }).mockResolvedValue({ featureCompatibilityVersion: { version: '7.0' } });

    const response = mockResponse();
    await adminMongo.diagnostics({} as never, response as never);
    expect(
      mongoBody(response).collections.every(
        item => item.status === 'unavailable',
      ),
    ).toBe(true);
    assert.equal(mongoBody(response).jobs, null);
  });

  it('keeps server metadata when Agenda collection discovery fails', async () => {
    stubMethod(db, 'listCollections').mockThrow(new Error('unavailable'));
    const admin = db.admin();
    stubMethod(db, 'admin').mockReturnValue(admin);
    const command = stubMethod(admin, 'command');
    whenCalledWith(command, { buildInfo: 1 }).mockResolvedValue({
      version: '7.0.1',
    });
    whenCalledWith(command, { hello: 1 }).mockResolvedValue({
      setName: 'replica-set',
    });
    whenCalledWith(command, {
      getParameter: 1,
      featureCompatibilityVersion: 1,
    }).mockResolvedValue({ featureCompatibilityVersion: { version: '7.0' } });

    const response = mockResponse();
    await adminMongo.diagnostics({} as never, response as never);
    assert.equal(mongoBody(response).server.version, '7.0.1');
    assert.deepEqual(mongoBody(response).indexInventory, {
      collections: null,
      circleDiscovery: [
        {
          collection: 'users',
          name: 'circle_discovery_member_seen',
          status: 'unavailable',
        },
        {
          collection: 'experiences',
          name: 'circle_discovery_recommenders',
          status: 'unavailable',
        },
      ],
    });
    expect(
      mongoBody(response).collections.every(
        item => item.status === 'unavailable',
      ),
    ).toBe(true);
    assert.equal(mongoBody(response).jobs, null);
  });

  it('returns unavailable when the database connection is absent', async () => {
    overrideProperty(mongoose.connection, 'db', undefined);
    const response = mockResponse();
    await adminMongo.diagnostics({} as never, response as never);
    expect(response.statusCode).toBe(503);
    assert.deepEqual(response.body, {
      message: 'MongoDB diagnostics are unavailable.',
    });
  });
});
