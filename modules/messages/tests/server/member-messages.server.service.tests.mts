import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import { clearDatabase } from '../../../../testutils/server/data.server.testutil.mts';
import type { ThreadRecord } from '../../server/models/thread.server.model.mts';
import { findAwaitingReplyIds } from '../../server/services/member-messages.server.service.mts';

const Thread = mongoose.model<ThreadRecord>('Thread');

describe('Members awaiting a reply', () => {
  afterEach(clearDatabase);

  it('uses the latest sender even when the recipient has read the message', async () => {
    const viewer = new mongoose.Types.ObjectId();
    const host = new mongoose.Types.ObjectId();
    const other = new mongoose.Types.ObjectId();
    await Thread.create([
      { userFrom: viewer, userTo: host, read: true },
      { userFrom: other, userTo: viewer },
      { userFrom: host, userTo: other },
    ]);
    assert.deepEqual(await findAwaitingReplyIds(viewer), [host]);
    await Thread.updateOne(
      { userFrom: viewer, userTo: host },
      { userFrom: host, userTo: viewer },
    );
    assert.deepEqual(await findAwaitingReplyIds(viewer), []);
  });
});
