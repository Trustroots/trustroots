import { expect, vi, type Mock } from 'vitest';
import { stubMethod } from '../../../../testutils/server/mocks.mts';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import '../../server/models/user.server.model.mts';
import * as service from '../../server/services/connection-history.server.service.mts';

const User = mongoose.model('User');
type UserDocument =
  import('../../server/models/user.server.types.mts').UserServerDocument;
type UserRecord =
  import('../../server/models/user.server.types.mts').UserServerRecord;

function trackedUser(options?: {
  values?: Record<string, unknown>;
  snapshot?: Record<string, string>;
  modifiedPaths?: string[];
  isNew?: boolean;
}): UserDocument {
  const modifiedPaths = options?.modifiedPaths || [];
  return {
    _id: new mongoose.Types.ObjectId(),
    isNew: options?.isNew || false,
    $locals: { connectionSnapshot: options?.snapshot || {} },
    isModified: (path: string) => modifiedPaths.includes(path),
    markModified: vi.fn(),
    ...(options?.values || {}),
  } as unknown as UserDocument;
}

function stubPersisted(record: Partial<UserRecord> | null) {
  const query = {
    select: vi.fn(),
    lean: vi.fn(),
    exec: vi.fn().mockResolvedValue(record),
  };
  query.select.mockReturnValue(query);
  query.lean.mockReturnValue(query);
  stubMethod(User, 'findById').mockReturnValue(query as never);
  return query;
}

describe('connection history service', function () {
  afterEach(function () {
    vi.restoreAllMocks();
  });

  it('adds current connections to a new account as ordinary changes', async function () {
    const user = trackedUser({
      isNew: true,
      values: {
        email: 'connection-owner@example.test',
        extSitesServas: 'household/Family',
        nostrNpub: 'npub1example',
      },
    });

    await service.trackConnectionHistoryBeforeSave(user);

    expect(user.connectionHistory).toEqual([
      {
        network: 'servas',
        oldIdentifier: null,
        newIdentifier: 'household/Family',
        changedAt: user.connectionHistory?.[0]?.changedAt,
        initial: false,
      },
      {
        network: 'nostr',
        oldIdentifier: null,
        newIdentifier: 'npub1example',
        changedAt: user.connectionHistory?.[1]?.changedAt,
        initial: false,
      },
    ]);
    expect(user.connectionHistoryInitialised).toBe(true);
    expect(user.connectionHistoryRevision).toBe(1);
    expect(user.connectionSearchKeys).toEqual([
      'servas:household/Family',
      'nostr:npub1example',
      'email:connection-owner@example.test',
    ]);
    const markModified = user.markModified as Mock;
    expect(markModified.mock.calls).toEqual([
      ['connectionHistory'],
      ['connectionSearchKeys'],
    ]);
  });

  it('does not query for saves without changed identity paths', async function () {
    const user = trackedUser();
    stubMethod(User, 'findById');

    await service.trackConnectionHistoryBeforeSave(user);

    expect(User.findById as Mock).not.toHaveBeenCalled();
  });

  it('CAS-checks a normalised no-op connection change without adding history', async function () {
    const user = trackedUser({
      values: { extSitesCouchers: 'Member' },
      snapshot: { couchers: 'member' },
      modifiedPaths: ['extSitesCouchers'],
    });
    const persisted = stubPersisted({
      _id: user._id,
      extSitesCouchers: 'member',
      connectionHistoryInitialised: true,
      connectionHistoryRevision: 3,
      connectionHistory: [],
    } as unknown as UserRecord);

    await service.trackConnectionHistoryBeforeSave(user);

    expect(persisted.select).toHaveBeenCalledExactlyOnceWith(
      '+connectionHistory +connectionSearchKeys +connectionHistoryInitialised +connectionHistoryRevision email extSitesCouchers extSitesBW extSitesCS extSitesWS extSitesServas nostrNpub additionalProvidersData',
    );
    expect(user.connectionHistory).toHaveLength(0);
    expect(user.connectionHistoryRevision).toBe(4);
    expect(user.$where).toEqual({ connectionHistoryRevision: 3 });
    expect(user.connectionSearchKeys).toContain('couchers:member');
  });

  it('checks a marked identity without an earlier snapshot against the stored value', async function () {
    const user = trackedUser({
      values: { extSitesCouchers: 'member', $locals: {} },
      modifiedPaths: ['extSitesCouchers'],
    });
    stubPersisted({
      _id: user._id,
      extSitesCouchers: 'member',
      connectionHistoryInitialised: true,
      connectionHistoryRevision: 3,
      connectionHistory: [],
    });

    await service.trackConnectionHistoryBeforeSave(user);

    expect(user.connectionHistory).toHaveLength(0);
    expect(user.$where).toEqual({ connectionHistoryRevision: 3 });
  });

  it('rejects stale sibling provider identifiers when the Mixed provider object changes', async function () {
    const user = trackedUser({
      values: {
        additionalProvidersData: { twitter: undefined },
      },
      snapshot: { github: 'old-github', twitter: 'old-twitter' },
      modifiedPaths: ['additionalProvidersData'],
    });
    stubPersisted({
      _id: user._id,
      additionalProvidersData: {
        github: { login: 'new-github' },
        twitter: { screen_name: 'old-twitter' },
      },
      connectionHistoryInitialised: true,
    } as UserRecord);

    const error = await service
      .trackConnectionHistoryBeforeSave(user)
      .catch((rejection: unknown) => rejection);
    expect(error).toBeInstanceOf(service.ConnectionHistoryConflictError);
    expect(error).toHaveProperty('name', 'ConnectionHistoryConflictError');
  });

  it('fails if the account was deleted before the changed connection could be saved', async function () {
    const user = trackedUser({
      values: { extSitesCouchers: 'new-member' },
      snapshot: { couchers: 'old-member' },
      modifiedPaths: ['extSitesCouchers'],
    });
    stubPersisted(null);

    await expect(
      service.trackConnectionHistoryBeforeSave(user),
    ).rejects.toThrow(mongoose.Error.DocumentNotFoundError);
  });

  it('rejects a stale connection snapshot before recording changes', async function () {
    const user = trackedUser({
      values: { extSitesCouchers: 'new-member' },
      snapshot: { couchers: 'old-member' },
      modifiedPaths: ['extSitesCouchers'],
    });
    stubPersisted({
      _id: user._id,
      extSitesCouchers: 'concurrent-member',
      connectionHistoryInitialised: true,
    } as UserRecord);

    await assert.rejects(service.trackConnectionHistoryBeforeSave(user), {
      name: 'ConnectionHistoryConflictError',
      message: service.CONNECTION_HISTORY_CONFLICT_MESSAGE,
    });
  });

  it('initialises an old snapshot and records its first change with a revision CAS', async function () {
    const user = trackedUser({
      values: {
        extSitesCouchers: 'new-member',
        additionalProvidersData: {
          github: { login: 'new-github' },
        },
      },
      snapshot: {
        couchers: 'old-member',
        github: 'old-github',
      },
      modifiedPaths: ['extSitesCouchers'],
    });
    stubPersisted({
      _id: user._id,
      extSitesCouchers: 'old-member',
      additionalProvidersData: {
        github: { login: 'old-github' },
      },
      connectionHistoryRevision: 4,
    } as UserRecord);

    await service.trackConnectionHistoryBeforeSave(user);

    expect(
      user.connectionHistory?.map(
        ({ network, oldIdentifier, newIdentifier, initial }) => ({
          network,
          oldIdentifier,
          newIdentifier,
          initial,
        }),
      ),
    ).toEqual([
      {
        network: 'couchers',
        oldIdentifier: null,
        newIdentifier: 'old-member',
        initial: true,
      },
      {
        network: 'github',
        oldIdentifier: null,
        newIdentifier: 'old-github',
        initial: true,
      },
      {
        network: 'couchers',
        oldIdentifier: 'old-member',
        newIdentifier: 'new-member',
        initial: false,
      },
    ]);
    expect(user.connectionHistoryInitialised).toBe(true);
    expect(user.connectionHistoryRevision).toBe(5);
    expect(user.$where).toEqual({ connectionHistoryRevision: 4 });
    expect(user.connectionSearchKeys).toContain('couchers:old-member');
    expect(user.connectionSearchKeys).toContain('couchers:new-member');
    expect(user.connectionSearchKeys).toContain('github:old-github');
  });

  it('uses the missing-revision CAS filter and preserves existing history', async function () {
    const user = trackedUser({
      values: { nostrNpub: 'npub1new' },
      snapshot: { nostr: 'npub1old' },
      modifiedPaths: ['nostrNpub'],
    });
    stubPersisted({
      _id: user._id,
      nostrNpub: 'npub1old',
      connectionHistoryInitialised: true,
      connectionHistory: [
        {
          network: 'nostr',
          oldIdentifier: null,
          newIdentifier: 'npub1older',
          changedAt: null,
          initial: true,
        },
      ],
    } as UserRecord);

    await service.trackConnectionHistoryBeforeSave(user);

    expect(user.connectionHistory).toHaveLength(2);
    expect(user.connectionHistory?.[0]?.newIdentifier).toBe('npub1older');
    expect(user.connectionHistory?.[1]?.oldIdentifier).toBe('npub1old');
    expect(user.connectionHistory?.[1]?.newIdentifier).toBe('npub1new');
    expect(user.$where).toEqual({
      connectionHistoryRevision: { $exists: false },
    });
    expect(user.connectionHistoryRevision).toBe(1);
  });

  it('captures a private immutable connection snapshot', function () {
    const user = trackedUser({
      values: {
        extSitesServas: 'household/Family',
        additionalProvidersData: { twitter: { screen_name: 'Member' } },
      },
    });

    service.captureConnectionSnapshot(user);

    expect(
      (user.$locals as Record<string, unknown>).connectionSnapshot,
    ).toEqual({
      servas: 'household/Family',
      twitter: 'Member',
    });
  });

  it('clears only the history CAS condition after a successful save', function () {
    const user = trackedUser();
    user.$where = { username: 'former-name', connectionHistoryRevision: 3 };

    service.clearConnectionHistoryCas(user);

    expect(user.$where).toEqual({ username: 'former-name' });
    service.clearConnectionHistoryCas(trackedUser());
  });

  it('clears the query condition when the CAS condition was its only field', function () {
    const user = trackedUser();
    user.$where = { connectionHistoryRevision: 1 };

    service.clearConnectionHistoryCas(user);

    expect(user.$where).toEqual({});
  });

  it('builds an idempotent initial state including pre-existing history', function () {
    const entry = {
      network: 'github' as const,
      oldIdentifier: 'old-login',
      newIdentifier: null,
      changedAt: new Date('2020-01-01T00:00:00.000Z'),
      initial: false,
    };
    const first = service.initialConnectionHistoryState({
      extSitesBW: 'Member',
      connectionHistory: [entry],
    });
    expect(first.connectionHistory).toHaveLength(2);
    expect(first.connectionSearchKeys).toContain('github:old-login');
    expect(first.connectionSearchKeys).toContain('bewelcome:member');
    expect(
      service.initialConnectionHistoryState({
        extSitesBW: 'Member',
        connectionHistory: first.connectionHistory,
      }).connectionSearchKeys,
    ).toEqual(first.connectionSearchKeys);
  });
});
