import { expect, vi } from 'vitest';
import { stubMethod } from '../../../../testutils/server/mocks.mts';
/**
 * Offers controller behaviour when the underlying Mongoose calls reject.
 */
import mongoose from 'mongoose';

import offersController from './../../server/controllers/offers.server.controller.mts';

const Offer =
  mongoose.model<
    import('../../../../testutils/server/model-contracts.mts').OfferRecord
  >('Offer');

describe('Offers controller mongoose error handling', () => {
  afterEach(() => vi.restoreAllMocks());

  describe('removeAllByUserId', () => {
    it('passes the error to the callback when deleteMany rejects', done => {
      const failure = new Error('delete failed');
      stubMethod(Offer, 'deleteMany').mockRejectedValue(failure);

      offersController.removeAllByUserId(
        new mongoose.Types.ObjectId(),
        (err: unknown) => {
          expect(err).toBe(failure);
          done();
        },
      );
    });

    it('does not throw without a callback when deleteMany rejects', async () => {
      const stub = stubMethod(Offer, 'deleteMany').mockRejectedValue(
        new Error('fail'),
      );

      offersController.removeAllByUserId(new mongoose.Types.ObjectId());
      await new Promise(resolve => setImmediate(resolve));

      expect(stub).toHaveBeenCalledTimes(1);
    });
  });
});
