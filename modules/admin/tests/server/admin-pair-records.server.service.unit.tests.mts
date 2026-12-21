import { expect } from 'vitest';
import mongoose from 'mongoose';
import * as utils from '../../../../testutils/server/data.server.testutil.mts';
import { findPairRecords } from '../../server/services/admin-pair-records.server.service.mts';
type MessageRecord =
  import('../../../../testutils/server/model-contracts.mts').MessageRecord;
type PopulatedUser = {
  _id: import('mongoose').Types.ObjectId;
  username?: string;
  displayName?: string;
  email?: string;
};
type PopulatedMessage = {
  content: string;
  userFrom: PopulatedUser;
  userTo: PopulatedUser;
};

const Message = mongoose.model<MessageRecord>('Message');

describe('Admin pair records service', () => {
  afterEach(utils.clearDatabase);

  it('finds both directions in creation order with both users populated', async () => {
    const [first, second, other] = await utils.saveUsersWithCachedPasswords(
      utils.generateUsersWithSharedPassword(3),
    );
    // Insert in reverse creation order, so only the sort orders them.
    await Message.create({
      content: 'later',
      created: new Date('2026-06-01T10:02:00.000Z'),
      userFrom: second._id,
      userTo: first._id,
    });
    await Message.create({
      content: 'earlier',
      created: new Date('2026-06-01T10:01:00.000Z'),
      userFrom: first._id,
      userTo: second._id,
    });
    await Message.create({
      content: 'unrelated',
      created: new Date('2026-06-01T10:00:00.000Z'),
      userFrom: first._id,
      userTo: other._id,
    });

    const records = (await findPairRecords(
      Message as unknown as Parameters<typeof findPairRecords>[0],
      first._id,
      second._id,
    ).exec()) as unknown as PopulatedMessage[];

    expect(records.map(record => record.content)).toEqual(['earlier', 'later']);
    const [earlier, later] = records;
    expect(earlier.userFrom.username).toBe(first.username);
    expect(earlier.userFrom.displayName).toBe(first.displayName);
    expect(earlier.userTo.username).toBe(second.username);
    expect(earlier.userTo.displayName).toBe(second.displayName);
    expect(later.userFrom.username).toBe(second.username);
    expect(later.userTo.username).toBe(first.username);
    // Only the public name fields are loaded.
    expect(earlier.userFrom.email).toBeUndefined();
    expect(earlier.userTo.email).toBeUndefined();
  });
});
