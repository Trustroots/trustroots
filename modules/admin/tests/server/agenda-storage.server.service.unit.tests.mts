import { vi } from 'vitest';
import { whenCalledWith } from '../../../../testutils/server/mocks.mts';
import assert from 'node:assert/strict';
import {
  captureAgendaStorage,
  captureAgendaStorageJob,
  readAgendaStorageHistory,
} from '../../server/services/agenda-storage.server.service.mts';
describe('Agenda storage service', () => {
  afterEach(() => vi.restoreAllMocks());

  it('uses its scheduled job name and bounds cleanup operations', async () => {
    assert.equal(captureAgendaStorageJob, 'capture agenda storage');

    const history = {
      deleteMany: vi.fn().mockResolvedValue(undefined),
      updateOne: vi.fn().mockResolvedValue(undefined),
    };
    const collection = {
      aggregate: vi.fn().mockReturnValue({
        toArray: async () => [
          { storageStats: { count: 2, storageSize: 20, totalIndexSize: 5 } },
        ],
      }),
    };
    const jobs = {
      aggregate: vi.fn().mockReturnValue({
        toArray: async () => [
          { oldestCompletedAt: '2024-01-02T00:00:00.000Z' },
          { oldestCompletedAt: '2024-01-01T00:00:00.000Z' },
          { oldestCompletedAt: '2024-01-03T00:00:00.000Z' },
          { oldestCompletedAt: null },
        ],
      }),
    };
    const archived = {
      ...collection,
      findOne: vi.fn().mockResolvedValue({
        lastFinishedAt: new Date('2023-01-01T00:00:00Z'),
      }),
    };
    const collections = {
      agendaStorageSnapshots: history,
      agendaJobs: {
        aggregate: (pipeline: Record<string, unknown>[]) =>
          '$collStats' in pipeline[0]!
            ? collection.aggregate()
            : jobs.aggregate(),
      },
      agendaJobsArchived: archived,
      agendaInventory: { updateOne: vi.fn().mockResolvedValue(undefined) },
    };
    const db = {
      collection: (name: keyof typeof collections) => collections[name],
      listCollections: vi.fn().mockReturnValue({
        toArray: async () => [
          { name: 'agendaJobs' },
          { name: 'agendaJobsArchived' },
        ],
      }),
    };
    const now = new Date('2025-03-30T12:00:00.000Z');

    await captureAgendaStorage(db as never, now);

    assert.deepEqual(history.deleteMany.mock.calls[0], [
      { _id: { $lt: '2025-03-01' } },
      { timeoutMS: 5_000 },
    ]);
    assert.deepEqual(
      history.updateOne.mock.calls[0][1].$setOnInsert.collections.map(
        (row: { name: string; oldestCompletedAt?: string }) => [
          row.name,
          row.oldestCompletedAt,
        ],
      ),
      [
        ['agendaJobs', '2024-01-01T00:00:00.000Z'],
        ['agendaJobsArchived', '2023-01-01T00:00:00.000Z'],
      ],
    );
    assert.deepEqual(archived.findOne.mock.calls[0], [
      {
        disabled: { $ne: true },
        lockedAt: null,
        nextRunAt: null,
        lastFinishedAt: { $type: 'date' },
        $expr: { $lt: [{ $ifNull: ['$failedAt', null] }, '$lastFinishedAt'] },
      },
      {
        projection: { _id: 0, lastFinishedAt: 1 },
        sort: { lastFinishedAt: 1 },
        maxTimeMS: 120_000,
      },
    ]);
  });

  it('queries only the retained UTC date range in newest first order', async () => {
    const toArray = vi.fn().mockResolvedValue([]);
    const find = vi.fn().mockReturnValue({ toArray });
    const db = {
      collection: vi.fn().mockReturnValue({ find }),
    };
    const now = new Date('2025-03-30T12:00:00.000Z');

    await readAgendaStorageHistory(db as never, now);

    assert.deepEqual(find.mock.calls[0], [
      { _id: { $gte: '2025-03-01', $lte: '2025-03-30' } },
      {
        projection: { _id: 0 },
        sort: { _id: -1 },
        limit: 30,
        maxTimeMS: 5_000,
      },
    ]);
  });

  it('saves available storage readings even if a completion lookup fails', async () => {
    const now = new Date('2025-03-30T12:00:00.000Z');
    const error = new Error('completion lookup failed');
    const stats = () => ({
      toArray: async () => [
        { storageStats: { count: 2, storageSize: 20, totalIndexSize: 5 } },
      ],
    });
    const updateOne = vi.fn().mockResolvedValue(undefined);
    const db = {
      collection: vi.fn(),
      listCollections: () => ({
        toArray: async () => [
          { name: 'agendaJobs' },
          { name: 'agendaJobsArchived' },
        ],
      }),
    };
    const liveAggregate = vi.fn();
    liveAggregate.mockImplementationOnce(stats);
    liveAggregate.mockReturnValueOnce({ toArray: async () => [] });
    whenCalledWith(db.collection, 'agendaJobs').mockReturnValue({
      aggregate: liveAggregate,
    });
    whenCalledWith(db.collection, 'agendaInventory').mockReturnValue({
      updateOne: vi.fn().mockRejectedValue(error),
    });
    whenCalledWith(db.collection, 'agendaJobsArchived').mockReturnValue({
      aggregate: stats,
      findOne: vi.fn().mockResolvedValue(null),
    });
    whenCalledWith(db.collection, 'agendaStorageSnapshots').mockReturnValue({
      deleteMany: vi.fn().mockResolvedValue(undefined),
      updateOne,
    });

    await assert.rejects(captureAgendaStorage(db as never, now), error);
    const rows = updateOne.mock.calls[0][1].$setOnInsert.collections;
    assert.equal(rows[0].status, 'available');
    assert.equal(rows[0].count, 2);
    assert.ok(!Object.hasOwn(rows[0], 'oldestCompletedAt'));
    assert.equal(rows[1].oldestCompletedAt, null);
  });

  it('records missing archived jobs without looking up their completion date', async () => {
    const history = {
      deleteMany: vi.fn().mockResolvedValue(undefined),
      updateOne: vi.fn().mockResolvedValue(undefined),
    };
    const stats = {
      toArray: async () => [
        { storageStats: { count: 1, storageSize: 10, totalIndexSize: 2 } },
      ],
    };
    const jobs = {
      toArray: async () => [{ oldestCompletedAt: null }],
    };
    const aggregate = vi
      .fn()
      .mockImplementation((pipeline: Record<string, unknown>[]) =>
        '$collStats' in pipeline[0]! ? stats : jobs,
      );
    const db = {
      collection: vi.fn(),
      listCollections: () => ({
        toArray: async () => [{ name: 'agendaJobs' }],
      }),
    };
    whenCalledWith(db.collection, 'agendaJobs').mockReturnValue({ aggregate });
    whenCalledWith(db.collection, 'agendaInventory').mockReturnValue({
      updateOne: vi.fn().mockResolvedValue(undefined),
    });
    whenCalledWith(db.collection, 'agendaStorageSnapshots').mockReturnValue(
      history,
    );

    await captureAgendaStorage(
      db as never,
      new Date('2025-03-30T12:00:00.000Z'),
    );

    const rows = history.updateOne.mock.calls[0][1].$setOnInsert.collections;
    assert.equal(rows[1].status, 'missing');
    assert.ok(!Object.hasOwn(rows[1], 'oldestCompletedAt'));
  });

  it('saves the snapshot and reports a failed archived completion lookup', async () => {
    const now = new Date('2025-03-30T12:00:00.000Z');
    const error = new Error('archive completion lookup failed');
    const history = {
      deleteMany: vi.fn().mockResolvedValue(undefined),
      updateOne: vi.fn().mockResolvedValue(undefined),
    };
    const stats = {
      toArray: async () => [
        { storageStats: { count: 1, storageSize: 10, totalIndexSize: 2 } },
      ],
    };
    const jobs = { toArray: async () => [] };
    const db = {
      collection: vi.fn(),
      listCollections: () => ({
        toArray: async () => [
          { name: 'agendaJobs' },
          { name: 'agendaJobsArchived' },
        ],
      }),
    };
    whenCalledWith(db.collection, 'agendaJobs').mockReturnValue({
      aggregate: vi
        .fn()
        .mockImplementation((pipeline: Record<string, unknown>[]) =>
          '$collStats' in pipeline[0]! ? stats : jobs,
        ),
    });
    whenCalledWith(db.collection, 'agendaInventory').mockReturnValue({
      updateOne: vi.fn().mockResolvedValue(undefined),
    });
    whenCalledWith(db.collection, 'agendaJobsArchived').mockReturnValue({
      aggregate: vi.fn().mockReturnValue(stats),
      findOne: vi.fn().mockRejectedValue(error),
    });
    whenCalledWith(db.collection, 'agendaStorageSnapshots').mockReturnValue(
      history,
    );

    await assert.rejects(captureAgendaStorage(db as never, now), error);
    assert.ok(history.updateOne.mock.calls.length === 1);
    const rows = history.updateOne.mock.calls[0][1].$setOnInsert.collections;
    assert.ok(!Object.hasOwn(rows[1], 'oldestCompletedAt'));
    assert.equal(rows[0].oldestCompletedAt, null);
  });
});
