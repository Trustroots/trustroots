import { expect } from 'vitest';
import mongoose from 'mongoose';
import request from 'supertest';
import assert from 'assert';
import express from './../../../../config/lib/express.mts';
import * as utils from '../../../../testutils/server/data.server.testutil.mts';
import type {
  TestExpressApp,
  TestAgent,
} from '../../../../testutils/server/model-contracts.mts';

interface UsernameChange {
  _id: string;
  currentUsername: string;
  displayName?: string;
  oldUsername: string | null;
  newUsername: string;
  changedAt: string;
  legacy: boolean;
}

interface UsernameChangesPage {
  changes: UsernameChange[];
  page: number;
  hasNextPage: boolean;
  range: '90d' | 'all';
}

describe('Admin username changes route', () => {
  type TestUser = ReturnType<
    typeof utils.generateUsersWithSharedPassword
  >[number] & {
    displayName?: string;
    usernameHistory?: Array<{
      oldUsername: string;
      newUsername: string;
      changedAt: Date;
    }>;
    usernameUpdated?: Date;
  };

  let app: TestExpressApp;
  let adminAgent: TestAgent;
  let regularAgent: TestAgent;
  let users: TestUser[];
  let savedUsers: Array<{
    _id: import('mongoose').Types.ObjectId;
    displayName?: string;
  }>;

  before(async () => {
    app = await express.init(mongoose.connection);
  });

  beforeEach(async () => {
    const now = Date.now();
    const ninetyDays = 90 * 24 * 60 * 60 * 1000;
    users = utils.generateUsersWithSharedPassword(8);
    users[0].roles = ['user', 'admin'];
    users[1].roles = ['user'];
    users[2].displayName = 'Member with history';

    users[2].usernameHistory = Array.from({ length: 49 }, (_, index) => ({
      oldUsername: `old-${index}`,
      newUsername: users[2]!.username,
      changedAt: new Date(now - 5_000 - index * 1_000),
    }));
    users[3].usernameHistory = [
      {
        oldUsername: 'second-user-recent-old',
        newUsername: users[3]!.username,
        changedAt: new Date(now - 5_000),
      },
      {
        oldUsername: 'second-user-next-old',
        newUsername: users[3]!.username,
        changedAt: new Date(now - 54_000),
      },
    ];
    users[4].usernameHistory = [
      {
        oldUsername: 'at-boundary-old',
        newUsername: users[4]!.username,
        changedAt: new Date(now - ninetyDays + 60_000),
      },
    ];
    users[5].usernameHistory = [
      {
        oldUsername: 'older-old',
        newUsername: users[5]!.username,
        changedAt: new Date(now - ninetyDays - 60_000),
      },
    ];
    users[6].usernameHistory = [
      {
        oldUsername: 'future-old',
        newUsername: users[6]!.username,
        changedAt: new Date(now + 60_000),
      },
    ];
    // Historical profiles have a timestamp but no recorded previous name.
    users[7].usernameUpdated = new Date(now - 100_000);
    savedUsers = await utils.saveUsersWithCachedPasswords(users);
    adminAgent = request.agent(app);
    regularAgent = request.agent(app);
  });

  afterEach(utils.clearDatabase);

  it('restricts the endpoint to administrators', async () => {
    await request(app).get('/api/admin/username-changes').expect(403);
    await utils.signIn(users[1], regularAgent);
    await regularAgent.get('/api/admin/username-changes').expect(403);
  });

  it('returns recent history in stable pages of 50 and includes unknown legacy names', async () => {
    await utils.signIn(users[0], adminAgent);
    const firstResponse = await adminAgent
      .get('/api/admin/username-changes?page=1')
      .expect(200);
    const firstPage = firstResponse.body as UsernameChangesPage;
    expect(firstPage.page).toBe(1);
    expect(firstPage.range).toBe('90d');
    expect(firstPage.changes.length).toBe(50);
    expect(firstPage.hasNextPage).toBe(true);
    assert.strictEqual(firstPage.changes[0]!.oldUsername, 'old-0');
    expect(firstPage.changes[0]!.newUsername).toBe(users[2]!.username);
    expect([firstPage.changes[0]!._id, firstPage.changes[1]!._id]).toEqual(
      [savedUsers[2]!._id.toString(), savedUsers[3]!._id.toString()].sort(),
    );

    const secondResponse = await adminAgent
      .get('/api/admin/username-changes?page=2')
      .expect(200);
    const secondPage = secondResponse.body as UsernameChangesPage;
    expect(secondPage.page).toBe(2);
    expect(secondPage.changes.length).toBe(3);
    expect(secondPage.hasNextPage).toBe(false);

    const returnedIds = [...firstPage.changes, ...secondPage.changes].map(
      change => change._id,
    );
    expect(returnedIds).toHaveLength(53);
    expect(returnedIds).not.toContain(savedUsers[5]!._id.toString());
    expect(returnedIds).not.toContain(savedUsers[6]!._id.toString());
    const legacy = [...firstPage.changes, ...secondPage.changes].find(
      change => change._id === savedUsers[7]!._id.toString(),
    );
    if (!legacy) throw new Error('Expected legacy username change fallback');
    assert.strictEqual(legacy.oldUsername, null);
    expect(legacy.legacy).toBe(true);
    expect(legacy.newUsername).toBe(users[7]!.username);
    assert.strictEqual(
      firstPage.changes[0]!.displayName,
      savedUsers[2]!.displayName,
    );
  });

  it('supports all recorded history and rejects invalid filters', async () => {
    await utils.signIn(users[0], adminAgent);
    const response = await adminAgent
      .get('/api/admin/username-changes?range=all&page=2')
      .expect(200);
    const page = response.body as UsernameChangesPage;
    expect(page.range).toBe('all');
    expect(
      page.changes.some(change => change._id === savedUsers[5]!._id.toString()),
    ).toBe(true);
    expect(
      page.changes.some(change => change._id === savedUsers[6]!._id.toString()),
    ).toBe(false);

    for (const query of ['page=9007199254740992', 'range=invalid']) {
      const response = await adminAgent.get(
        `/api/admin/username-changes?${query}`,
      );
      assert.strictEqual(
        response.status,
        400,
        `Expected ${query} to be rejected, received ${JSON.stringify(response.body)}`,
      );
      expect(response.body.message).toBe('Invalid username change filters.');
    }
  });
});
