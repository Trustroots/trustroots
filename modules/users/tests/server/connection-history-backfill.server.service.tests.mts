import { expect, vi } from 'vitest';
import { stubMethod } from '../../../../testutils/server/mocks.mts';
import mongoose from 'mongoose';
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
    select: vi.fn(),
    lean: vi.fn(),
    exec: vi.fn().mockResolvedValue(result),
  };
  query.select.mockReturnValue(query);
  query.lean.mockReturnValue(query);
  return query;
}

function updates(...matched: number[]) {
  const update = vi.fn();
  matched.forEach(count => {
    update.mockReturnValueOnce({
      exec: async () => ({ matchedCount: count }),
    } as never);
  });
  stubMethod(User, 'updateOne').mockImplementation(update as never);
  return update;
}

describe('connection history backfill service', function () {
  afterEach(function () {
    vi.restoreAllMocks();
  });

  it('atomically initialises current identifiers and is idempotent', async function () {
    const existing = record({
      extSitesBW: 'FormerMember',
      extSitesServas: 'household/Family',
      additionalProvidersData: {
        github: { login: 'OldLogin' },
      },
    });
    stubMethod(User, 'findById').mockReturnValue(
      lookupQuery(existing) as never,
    );
    const update = updates(1);

    expect(
      await service.initialiseConnectionHistoryForUser(User, existing._id),
    ).toBe(true);

    expect(update).toHaveBeenCalledTimes(1);
    const filter = update.mock.calls[0][0] as Record<string, unknown>;
    expect(filter.connectionHistoryInitialised).toEqual({ $ne: true });
    expect(filter.extSitesBW).toBe('FormerMember');
    expect(filter.extSitesServas).toBe('household/Family');
    expect(filter.extSitesCS).toEqual({ $exists: false });
    expect(filter.nostrNpub).toEqual({ $exists: false });
    expect(filter.additionalProvidersData).toEqual({
      github: { login: 'OldLogin' },
    });
    const write = update.mock.calls[0][1] as {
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
    const find = stubMethod(User, 'findById');
    find.mockReturnValueOnce(lookupQuery(null) as never);
    find.mockReturnValueOnce(lookupQuery(initialized) as never);
    const update = stubMethod(User, 'updateOne');

    expect(
      await service.initialiseConnectionHistoryForUser(User, deleted._id),
    ).toBe(false);
    expect(
      await service.initialiseConnectionHistoryForUser(User, initialized._id),
    ).toBe(false);

    expect(update).not.toHaveBeenCalled();
  });

  it('re-reads after a CAS miss and observes concurrent completion', async function () {
    const pending = record();
    const initialized = record({ connectionHistoryInitialised: true });
    const find = stubMethod(User, 'findById');
    find.mockReturnValueOnce(lookupQuery(pending) as never);
    find.mockReturnValueOnce(lookupQuery(initialized) as never);
    updates(0);

    expect(
      await service.initialiseConnectionHistoryForUser(User, pending._id),
    ).toBe(false);
    expect(find).toHaveBeenCalledTimes(2);
  });

  it('retries with fresh identifiers after a competing profile update', async function () {
    const first = record({ extSitesBW: 'first-member' });
    const second = record({
      _id: first._id,
      extSitesBW: 'second-member',
      connectionHistoryRevision: 3,
    });
    const find = stubMethod(User, 'findById');
    find.mockReturnValueOnce(lookupQuery(first) as never);
    find.mockReturnValueOnce(lookupQuery(second) as never);
    const update = updates(0, 1);

    expect(
      await service.initialiseConnectionHistoryForUser(User, first._id),
    ).toBe(true);

    expect(update).toHaveBeenCalledTimes(2);
    expect(
      (update.mock.calls[1][0] as Record<string, unknown>).extSitesBW,
    ).toBe('second-member');
    expect(update.mock.calls[1][0].connectionHistoryRevision).toBe(3);
    const secondWrite = update.mock.calls[1][1] as {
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
    stubMethod(User, 'findById').mockImplementation(
      () => lookupQuery(pending) as never,
    );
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
      close: vi.fn().mockResolvedValue(undefined),
      async *[Symbol.asyncIterator]() {
        yield yielded;
      },
    };
    const query = {
      select: vi.fn(),
      lean: vi.fn(),
      cursor: vi.fn().mockReturnValue(cursor),
    };
    query.select.mockReturnValue(query);
    query.lean.mockReturnValue(query);
    const find = stubMethod(User, 'find').mockReturnValue(query as never);
    stubMethod(User, 'findById').mockReturnValue(lookupQuery(null) as never);

    expect(await service.backfillConnectionHistory(User)).toBe(0);

    expect(find).toHaveBeenCalledTimes(1);
    expect(find.mock.calls[0]).toEqual([
      {
        connectionHistoryInitialised: { $ne: true },
      },
    ]);
    expect(cursor.close).toHaveBeenCalledTimes(1);
  });
});
