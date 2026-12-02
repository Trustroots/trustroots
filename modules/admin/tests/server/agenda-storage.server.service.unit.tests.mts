import assert from 'node:assert/strict';
import sinon from 'sinon';
import {
  captureAgendaStorage,
  captureAgendaStorageJob,
  readAgendaStorageHistory,
} from '../../server/services/agenda-storage.server.service.mts';
describe('Agenda storage service', () => {
  afterEach(() => sinon.restore());

  it('uses its scheduled job name and bounds cleanup operations', async () => {
    assert.equal(captureAgendaStorageJob, 'capture agenda storage');

    const history = {
      deleteMany: sinon.stub().resolves(),
      updateOne: sinon.stub().resolves(),
    };
    const collection = {
      aggregate: sinon.stub().returns({
        toArray: async () => [
          { storageStats: { count: 2, storageSize: 20, totalIndexSize: 5 } },
        ],
      }),
    };
    const jobs = {
      aggregate: sinon.stub().returns({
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
      findOne: sinon.stub().resolves({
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
      agendaInventory: { updateOne: sinon.stub().resolves() },
    };
    const db = {
      collection: (name: keyof typeof collections) => collections[name],
      listCollections: sinon.stub().returns({
        toArray: async () => [
          { name: 'agendaJobs' },
          { name: 'agendaJobsArchived' },
        ],
      }),
    };
    const now = new Date('2025-03-30T12:00:00.000Z');

    await captureAgendaStorage(db as never, now);

    assert.deepEqual(history.deleteMany.firstCall.args, [
      { _id: { $lt: '2025-03-01' } },
      { timeoutMS: 5_000 },
    ]);
    assert.deepEqual(
      history.updateOne.firstCall.args[1].$setOnInsert.collections.map(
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
    assert.deepEqual(archived.findOne.firstCall.args, [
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
    const toArray = sinon.stub().resolves([]);
    const find = sinon.stub().returns({ toArray });
    const db = {
      collection: sinon.stub().returns({ find }),
    };
    const now = new Date('2025-03-30T12:00:00.000Z');

    await readAgendaStorageHistory(db as never, now);

    assert.deepEqual(find.firstCall.args, [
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
    const updateOne = sinon.stub().resolves();
    const db = {
      collection: sinon.stub(),
      listCollections: () => ({
        toArray: async () => [
          { name: 'agendaJobs' },
          { name: 'agendaJobsArchived' },
        ],
      }),
    };
    const liveAggregate = sinon.stub();
    liveAggregate.onFirstCall().callsFake(stats);
    liveAggregate.onSecondCall().returns({ toArray: async () => [] });
    db.collection.withArgs('agendaJobs').returns({ aggregate: liveAggregate });
    db.collection.withArgs('agendaInventory').returns({
      updateOne: sinon.stub().rejects(error),
    });
    db.collection.withArgs('agendaJobsArchived').returns({
      aggregate: stats,
      findOne: sinon.stub().resolves(null),
    });
    db.collection.withArgs('agendaStorageSnapshots').returns({
      deleteMany: sinon.stub().resolves(),
      updateOne,
    });

    await assert.rejects(captureAgendaStorage(db as never, now), error);
    const rows = updateOne.firstCall.args[1].$setOnInsert.collections;
    assert.equal(rows[0].status, 'available');
    assert.equal(rows[0].count, 2);
    assert.ok(!Object.hasOwn(rows[0], 'oldestCompletedAt'));
    assert.equal(rows[1].oldestCompletedAt, null);
  });

  it('records missing archived jobs without looking up their completion date', async () => {
    const history = {
      deleteMany: sinon.stub().resolves(),
      updateOne: sinon.stub().resolves(),
    };
    const stats = {
      toArray: async () => [
        { storageStats: { count: 1, storageSize: 10, totalIndexSize: 2 } },
      ],
    };
    const jobs = {
      toArray: async () => [{ oldestCompletedAt: null }],
    };
    const aggregate = sinon
      .stub()
      .callsFake((pipeline: Record<string, unknown>[]) =>
        '$collStats' in pipeline[0]! ? stats : jobs,
      );
    const db = {
      collection: sinon.stub(),
      listCollections: () => ({
        toArray: async () => [{ name: 'agendaJobs' }],
      }),
    };
    db.collection.withArgs('agendaJobs').returns({ aggregate });
    db.collection.withArgs('agendaInventory').returns({
      updateOne: sinon.stub().resolves(),
    });
    db.collection.withArgs('agendaStorageSnapshots').returns(history);

    await captureAgendaStorage(
      db as never,
      new Date('2025-03-30T12:00:00.000Z'),
    );

    const rows = history.updateOne.firstCall.args[1].$setOnInsert.collections;
    assert.equal(rows[1].status, 'missing');
    assert.ok(!Object.hasOwn(rows[1], 'oldestCompletedAt'));
  });

  it('saves the snapshot and reports a failed archived completion lookup', async () => {
    const now = new Date('2025-03-30T12:00:00.000Z');
    const error = new Error('archive completion lookup failed');
    const history = {
      deleteMany: sinon.stub().resolves(),
      updateOne: sinon.stub().resolves(),
    };
    const stats = {
      toArray: async () => [
        { storageStats: { count: 1, storageSize: 10, totalIndexSize: 2 } },
      ],
    };
    const jobs = { toArray: async () => [] };
    const db = {
      collection: sinon.stub(),
      listCollections: () => ({
        toArray: async () => [
          { name: 'agendaJobs' },
          { name: 'agendaJobsArchived' },
        ],
      }),
    };
    db.collection.withArgs('agendaJobs').returns({
      aggregate: sinon
        .stub()
        .callsFake((pipeline: Record<string, unknown>[]) =>
          '$collStats' in pipeline[0]! ? stats : jobs,
        ),
    });
    db.collection.withArgs('agendaInventory').returns({
      updateOne: sinon.stub().resolves(),
    });
    db.collection.withArgs('agendaJobsArchived').returns({
      aggregate: sinon.stub().returns(stats),
      findOne: sinon.stub().rejects(error),
    });
    db.collection.withArgs('agendaStorageSnapshots').returns(history);

    await assert.rejects(captureAgendaStorage(db as never, now), error);
    assert.ok(history.updateOne.calledOnce);
    const rows = history.updateOne.firstCall.args[1].$setOnInsert.collections;
    assert.ok(!Object.hasOwn(rows[1], 'oldestCompletedAt'));
    assert.equal(rows[0].oldestCompletedAt, null);
  });
});
