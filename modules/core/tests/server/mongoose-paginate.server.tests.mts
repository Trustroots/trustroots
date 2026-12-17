import { expect } from 'vitest';
import mongoose from 'mongoose';
import mongoosePaginate from './../../../../config/lib/mongoose-paginate.mts';

interface PaginatedRecord {
  name?: string;
  order: number;
  _id: import('mongoose').Types.ObjectId;
  id?: string;
}
type PageResult =
  import('../../../../config/lib/mongoose-paginate.mts').PaginateResult<PaginatedRecord>;
type PageCallback = (error: unknown, result?: PageResult) => void;
type PaginatedModel = import('mongoose').Model<PaginatedRecord> & {
  paginate(
    query: Record<string, unknown>,
    options: Record<string, unknown>,
    callback?: PageCallback,
  ): Promise<PageResult>;
};

describe('Mongoose paginate plugin', function () {
  const schema = new mongoose.Schema<PaginatedRecord>({
    name: String,
    order: Number,
  });
  schema.plugin(mongoosePaginate);
  const Paginated = mongoose.model<PaginatedRecord, PaginatedModel>(
    'PaginatePluginTest',
    schema,
  );

  beforeEach(async function () {
    await Paginated.deleteMany({});
    await Paginated.create(
      [1, 2, 3, 4, 5].map(order => ({ name: `item ${order}`, order })),
    );
  });

  afterEach(async function () {
    await Paginated.deleteMany({});
  });

  it('returns the first page by default', async function () {
    const result = await Paginated.paginate({}, { sort: 'order', limit: 2 });

    expect(result.docs.map(doc => doc.order)).toEqual([1, 2]);
    expect(result.total).toBe(5);
    expect(result.limit).toBe(2);
    expect(result.offset).toBe(0);
    expect(result.page).toBe(1);
    expect(result.pages).toBe(3);
  });

  it('supports page and select options', async function () {
    const result = await Paginated.paginate(
      {},
      { sort: 'order', limit: 2, page: 3, select: 'order' },
    );

    expect(result.docs.map(doc => doc.order)).toEqual([5]);
    expect(result.docs[0].name).not.to.exist;
    expect(result.page).toBe(3);
    expect(result.offset).not.to.exist;
  });

  it('supports offset instead of page', async function () {
    const result = await Paginated.paginate(
      { order: { $gt: 1 } },
      { sort: 'order', limit: 2, offset: 1 },
    );

    expect(result.docs.map(doc => doc.order)).toEqual([3, 4]);
    expect(result.total).toBe(4);
    expect(result.offset).toBe(1);
    expect(result.page).not.to.exist;
  });

  it('returns only the total when limit is 0', async function () {
    const result = await Paginated.paginate({}, { limit: 0 });

    expect(result.docs).toEqual([]);
    expect(result.total).toBe(5);
  });

  it('adds ids to lean documents and populates', async function () {
    const result = await Paginated.paginate(
      {},
      { sort: 'order', limit: 1, lean: true, populate: [] },
    );

    expect(result.docs[0].id).toBe(String(result.docs[0]._id));
  });

  it('can skip ids on lean documents', async function () {
    const result = await Paginated.paginate(
      {},
      { limit: 1, lean: true, leanWithId: false },
    );

    expect(result.docs[0].id).not.to.exist;
  });

  it('calls the callback with the result', function (done) {
    Paginated.paginate({}, { limit: 1 }, (error, result) => {
      expect(error).not.to.exist;
      if (!result) return done(new Error('Expected a pagination result'));
      expect(result.total).toBe(5);
      done();
    });
  });

  it('calls the callback with errors', function (done) {
    Paginated.paginate({ order: { $badOperator: 1 } }, {}, error => {
      expect(error).to.exist;
      done();
    });
  });
});
