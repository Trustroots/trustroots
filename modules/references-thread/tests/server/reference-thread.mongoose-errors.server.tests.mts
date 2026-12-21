import { expect, vi } from 'vitest';
import { stubMethod } from '../../../../testutils/server/mocks.mts';
import mongoose from 'mongoose';
import referenceController from './../../server/controllers/reference-thread.server.controller.mts';
import * as utils from '../../../../testutils/server/data.server.testutil.mts';
import {
  deferredResponse,
  type DeferredResponse,
} from '../../../../testutils/server/response.server.testutil.mts';
/**
 * Reference thread controller behaviour when the underlying Mongoose calls
 * reject.
 */

const Thread =
  mongoose.model<
    import('../../../../testutils/server/model-contracts.mts').ThreadRecord
  >('Thread');
const Message =
  mongoose.model<
    import('../../../../testutils/server/model-contracts.mts').MessageRecord
  >('Message');

describe('Reference thread controller mongoose error handling', () => {
  let author: import('../../../../testutils/server/model-contracts.mts').UserDocument;
  let other: import('../../../../testutils/server/model-contracts.mts').UserDocument;

  beforeEach(async () => {
    [author, other] = await utils.saveUsersWithCachedPasswords(
      utils.generateUsersWithSharedPassword(2, { public: true }),
    );
  });

  afterEach(() => {
    vi.restoreAllMocks();
    return utils.clearDatabase();
  });

  function create(res: DeferredResponse) {
    referenceController.createReferenceThread(
      {
        user: author,
        body: { userTo: other._id.toString(), reference: 'yes' },
      },
      res,
    );
    return res.waitForResponse();
  }

  it('responds with 400 when the thread lookup rejects', async () => {
    stubMethod(Thread, 'findOne').mockRejectedValue(new Error('db down'));

    const res = await create(deferredResponse());

    expect(res.statusCode).toBe(400);
    expect(res.body).toHaveProperty('message', 'Thread does not exist.');
  });

  it('responds with 403 when the message lookup rejects', async () => {
    stubMethod(Thread, 'findOne').mockResolvedValue(
      new Thread({
        _id: new mongoose.Types.ObjectId(),
        userFrom: author._id,
        userTo: other._id,
      }),
    );
    stubMethod(Message, 'findOne').mockRejectedValue(new Error('db down'));

    const res = await create(deferredResponse());

    expect(res.statusCode).toBe(403);
  });
});
