import { vi } from 'vitest';
import { stubMethod } from '../../../../testutils/server/mocks.mts';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import './../../../users/server/models/user.server.model.mts';
import * as utils from './../../../../testutils/server/data.server.testutil.mts';

const User =
  mongoose.model<
    import('../../../../testutils/server/model-contracts.mts').UserRecord
  >('User');

type SaveHooks = {
  hooks: {
    execPre(name: 'save', context: object, args: object[]): Promise<unknown>;
  };
};

// Exercise real validation and save middleware without a database connection.
async function runSaveMiddleware(
  this: import('../../../../testutils/server/model-contracts.mts').UserModelDocument,
) {
  const schemaInternals = User.schema as unknown as { s: SaveHooks };
  await this.validate();
  await schemaInternals.s.hooks.execPre('save', this, [{}]);
  return this;
}

describe('Reusable user fixture passwords', () => {
  beforeEach(() => {
    stubMethod(User.prototype, 'save').mockImplementation(runSaveMiddleware);
  });

  afterEach(() => vi.restoreAllMocks());

  it('generates unique fixture identities with repeatable plaintext passwords', () => {
    const users = utils.generateUsersWithSharedPassword(3, { public: true });
    assert.equal(users.length, 3);
    assert.equal(new Set(users.map(user => user.username)).size, 3);
    assert.equal(new Set(users.map(user => user.email)).size, 3);
    assert.equal(new Set(users.map(user => user.password)).size, 1);
    assert.ok(users.every(user => user.public === true));
    assert.equal(
      users[0].password,
      utils.generateUsersWithSharedPassword(1)[0].password,
    );
  });
});
