import { expect, vi } from 'vitest';
import {
  stubMethod,
  whenCalledWith,
} from '../../../../testutils/server/mocks.mts';
import mongoose from 'mongoose';
import contactsController from './../../server/controllers/contacts.server.controller.mts';
import emailService from './../../../core/server/services/email.server.service.mts';
import errorService from './../../../core/server/services/error.server.service.mts';
import * as utils from '../../../../testutils/server/data.server.testutil.mts';
import { deferredResponse } from '../../../../testutils/server/response.server.testutil.mts';
/**
 * Contacts controller behaviour when the underlying Mongoose calls reject.
 */

const User =
  mongoose.model<
    import('../../../../testutils/server/model-contracts.mts').UserRecord
  >('User');
const Contact =
  mongoose.model<
    import('../../../../testutils/server/model-contracts.mts').ContactRecord
  >('Contact');

describe('Contacts controller mongoose error handling', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    return utils.clearDatabase();
  });

  describe('add', () => {
    it('responds with 400 when loading the friend rejects', async () => {
      const [user1, user2] = await utils.saveUsersWithCachedPasswords(
        utils.generateUsersWithSharedPassword(2, { public: true }),
      );
      const original = User.findOne.bind(User);
      const findOne = vi.spyOn(User, 'findOne').mockImplementation(original);
      whenCalledWith(
        findOne,
        expect.objectContaining({ roles: expect.anything() }),
      ).mockRejectedValue(new Error('db down'));
      const sendBadRequest = vi.spyOn(errorService, 'sendBadRequest');

      const res = deferredResponse();
      contactsController.add(
        { user: user1, body: { friendUserId: user2._id.toString() } },
        res,
      );
      await res.waitForResponse();

      expect(res.statusCode).toBe(400);
      expect((sendBadRequest.mock.calls[0][1] as Error).message).toBe(
        'db down',
      );
    });

    it('still responds with 400 when removing the unsent contact rejects', async () => {
      const [user1, user2] = await utils.saveUsersWithCachedPasswords(
        utils.generateUsersWithSharedPassword(2, { public: true }),
      );
      stubMethod(emailService, 'sendConfirmContact').mockImplementation(
        (...args: unknown[]) => {
          const callback = args[args.length - 1];
          if (typeof callback !== 'function')
            throw new Error('Expected an email callback');
          callback(new Error('smtp down'));
        },
      );
      stubMethod(Contact.prototype, 'deleteOne').mockRejectedValue(
        new Error('gone'),
      );

      const res = deferredResponse();
      contactsController.add(
        { user: user1, body: { friendUserId: user2._id.toString() } },
        res,
      );
      await res.waitForResponse();

      expect(res.statusCode).toBe(400);
    });
  });

  describe('removeAllByUserId', () => {
    it('passes the error to the callback when deleteMany rejects', done => {
      const failure = new Error('delete failed');
      stubMethod(Contact, 'deleteMany').mockRejectedValue(failure);

      contactsController.removeAllByUserId(
        new mongoose.Types.ObjectId(),
        (err: unknown) => {
          expect(err).toBe(failure);
          done();
        },
      );
    });

    it('does not throw without a callback when deleteMany rejects', async () => {
      const stub = stubMethod(Contact, 'deleteMany').mockRejectedValue(
        new Error('fail'),
      );

      contactsController.removeAllByUserId(new mongoose.Types.ObjectId());
      await new Promise(resolve => setImmediate(resolve));

      expect(stub).toHaveBeenCalledTimes(1);
    });
  });
});
