import { expect } from 'vitest';
import mongoose from 'mongoose';
import sinon from 'sinon';
import '../../server/models/user.server.model.mts';
import * as service from '../../server/services/connection-history-backfill.server.service.mts';

const User =
  mongoose.model<
    import('../../server/models/user.server.types.mts').UserServerRecord
  >('User');
type UserRecord =
  import('../../server/models/user.server.types.mts').UserServerRecord;

function record(overrides: Record<string, unknown> = {}): UserRecord {
  return {
    _id: new mongoose.Types.ObjectId(),
    extSitesCouchers: undefined,
    extSitesBW: undefined,
    extSitesCS: undefined,
    extSitesWS: undefined,
    extSitesServas: undefined,
    nostrNpub: undefined,
    connectionHistoryInitialised: undefined,
    ...overrides,
  } as unknown as UserRecord;
}

function lookupQuery(result: UserRecord | null) {
  const query = {
    select: sinon.stub(),
    lean: sinon.stub(),
    exec: sinon.stub().resolves(result),
  };
  query.select.returns(query);
  query.lean.returns(query);
  return query;
}

function updates(...matched: number[]) {
  const update = sinon.stub();
  matched.forEach((count, index) => {
    update.onCall(index).returns({
      exec: async () => ({ matchedCount: count }),
    } as never);
  });
  sinon.stub(User, 'updateOne').callsFake(update as never);
  return update;
}

describe('connection history backfill service', function () {
  afterEach(function () {
    sinon.restore();
  });

  it('atomically initialises current identifiers and is idempotent', async function () {
    const existing = record({
      extSitesBW: 'FormerMember',
      extSitesServas: 'household/Family',
      additionalProvidersData: {
        github: { login: 'OldLogin' },
      },
    });
    sinon.stub(User, 'findById').returns(lookupQuery(existing) as never);
    const update = updates(1);

    expect(
      await service.initialiseConnectionHistoryForUser(User, existing._id),
    ).toBe(true);

    expect(update.calledOnce).toBe(true);
    const filter = update.firstCall.args[0] as Record<string, unknown>;
    expect(filter.connectionHistoryInitialised).toEqual({ $ne: true });
    expect(filter.extSitesBW).toBe('FormerMember');
    expect(filter.extSitesServas).toBe('household/Family');
    expect(filter.extSitesCS).toEqual({ $exists: false });
    expect(filter.nostrNpub).toEqual({ $exists: false });
    expect(filter.additionalProvidersData).toEqual({
      github: { login: 'OldLogin' },
    });
    const write = update.firstCall.args[1] as {
      $set: Record<string, unknown>;
    };
    expect(write.$set.connectionHistoryInitialised).toBe(true);
    expect(write.$set.connectionHistoryRevision).toBe(1);
    expect(
      (write.$set.connectionHistory as Array<{ initial: boolean }>).map(
        entry => entry.initial,
      ),
    ).toEqual([true, true, true]);
  });

  it('skips accounts that are deleted or already initialised', async function () {
    const deleted = record();
    const initialized = record({ connectionHistoryInitialised: true });
    const find = sinon.stub(User, 'findById');
    find.onFirstCall().returns(lookupQuery(null) as never);
    find.onSecondCall().returns(lookupQuery(initialized) as never);
    const update = sinon.stub(User, 'updateOne');

    expect(
      await service.initialiseConnectionHistoryForUser(User, deleted._id),
    ).toBe(false);
    expect(
      await service.initialiseConnectionHistoryForUser(User, initialized._id),
    ).toBe(false);

    expect(update.called).toBe(false);
  });

  it('re-reads after a CAS miss and observes concurrent completion', async function () {
    const pending = record();
    const initialized = record({ connectionHistoryInitialised: true });
    const find = sinon.stub(User, 'findById');
    find.onFirstCall().returns(lookupQuery(pending) as never);
    find.onSecondCall().returns(lookupQuery(initialized) as never);
    updates(0);

    expect(
      await service.initialiseConnectionHistoryForUser(User, pending._id),
    ).toBe(false);
    expect(find.calledTwice).toBe(true);
  });

  it('retries with fresh identifiers after a competing profile update', async function () {
    const first = record({ extSitesBW: 'first-member' });
    const second = record({
      _id: first._id,
      extSitesBW: 'second-member',
      connectionHistoryRevision: 3,
    });
    const find = sinon.stub(User, 'findById');
    find.onFirstCall().returns(lookupQuery(first) as never);
    find.onSecondCall().returns(lookupQuery(second) as never);
    const update = updates(0, 1);

    expect(
      await service.initialiseConnectionHistoryForUser(User, first._id),
    ).toBe(true);

    expect(update.calledTwice).toBe(true);
    expect(
      (update.secondCall.args[0] as Record<string, unknown>).extSitesBW,
    ).toBe('second-member');
    expect(update.secondCall.args[0].connectionHistoryRevision).toBe(3);
    const secondWrite = update.secondCall.args[1] as {
      $set: Record<string, unknown>;
    };
    expect(secondWrite.$set.connectionHistoryRevision).toBe(4);
    expect(
      (
        secondWrite.$set.connectionHistory as Array<{ newIdentifier: string }>
      )[0]?.newIdentifier,
    ).toBe('second-member');
  });

  it('fails after repeated CAS conflicts', async function () {
    const pending = record();
    sinon.stub(User, 'findById').callsFake(() => lookupQuery(pending) as never);
    updates(0, 0, 0, 0, 0);

    await expect(
      service.initialiseConnectionHistoryForUser(User, pending._id),
    ).rejects.toHaveProperty(
      'message',
      'Could not initialise external connection history after retries.',
    );
  });

  it('closes its cursor even if a yielded account disappears', async function () {
    const yielded = record();
    const cursor = {
      close: sinon.stub().resolves(),
      async *[Symbol.asyncIterator]() {
        yield yielded;
      },
    };
    const query = {
      select: sinon.stub(),
      lean: sinon.stub(),
      cursor: sinon.stub().returns(cursor),
    };
    query.select.returns(query);
    query.lean.returns(query);
    const find = sinon.stub(User, 'find').returns(query as never);
    sinon.stub(User, 'findById').returns(lookupQuery(null) as never);

    expect(await service.backfillConnectionHistory(User)).toBe(0);

    sinon.assert.calledOnce(find);
    expect(find.firstCall.args).toEqual([
      {
        connectionHistoryInitialised: { $ne: true },
      },
    ]);
    expect(cursor.close.calledOnce).toBe(true);
  });
});
