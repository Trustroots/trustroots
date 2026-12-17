import { expect, vi } from 'vitest';
import { stubMethod } from '../../../../testutils/server/mocks.mts';
import { userAccountServices } from '../../../../layers/server/user-account.mts';
import { userMessaging } from '../../../../layers/server/user-messaging.mts';
import mongoose from 'mongoose';
import profileController from './../../server/controllers/users.profile.server.controller.mts';
import emailService from './../../../core/server/services/email.server.service.mts';
import * as utils from '../../../../testutils/server/data.server.testutil.mts';
import {
  deferredResponse,
  type DeferredResponse,
} from '../../../../testutils/server/response.server.testutil.mts';
/**
 * Profile controller behaviour when the underlying Mongoose calls reject.
 */

const User =
  mongoose.model<
    import('../../../../testutils/server/model-contracts.mts').UserRecord
  >('User');

type MockResponse = DeferredResponse;

function runHandler(
  invoke: (res: MockResponse, next: (error?: unknown) => void) => unknown,
): Promise<{ res: MockResponse; nextCalled: boolean; nextArg: unknown }> {
  return new Promise(resolve => {
    const res = deferredResponse();
    let nextCalled = false;
    let nextArg: unknown;
    const finish = () => resolve({ res, nextCalled, nextArg });
    void res.waitForResponse().then(finish);
    invoke(res, error => {
      nextCalled = true;
      nextArg = error;
      finish();
    });
  });
}

describe('Profile controller mongoose error handling', () => {
  let saved: import('../../../../testutils/server/model-contracts.mts').UserDocument;

  beforeEach(async () => {
    [saved] = await utils.saveUsers(utils.generateUsers(1));
  });

  afterEach(() => {
    vi.restoreAllMocks();
    return utils.clearDatabase();
  });

  it('update continues when the email availability lookup rejects', async () => {
    const userDoc = await User.findById(saved._id);
    if (!userDoc) throw new Error('Expected the saved user');
    stubMethod(User, 'findOne').mockRejectedValue(new Error('db down'));

    const { res } = await runHandler(res =>
      profileController.update(
        {
          user: userDoc,
          body: { email: 'changed-email@example.com' },
        } as never,
        res as never,
      ),
    );

    expect(res.statusCode).toBe(200);
  });

  it('initializeRemoveProfile reports failure when the user no longer exists', async () => {
    stubMethod(User, 'findOneAndUpdate').mockResolvedValue(null);
    stubMethod(emailService, 'sendRemoveProfile').mockImplementation(
      (_user: unknown, callback: unknown) => {
        if (typeof callback !== 'function')
          throw new Error('Expected an email callback');
        callback(new Error('no user'));
      },
    );

    const { res } = await runHandler(res =>
      profileController.initializeRemoveProfile(
        { user: { _id: saved._id, roles: [] } } as never,
        res as never,
      ),
    );

    expect(res.statusCode).toBe(400);
  });

  it('removeProfile responds with 400 when the token lookup rejects', async () => {
    stubMethod(User, 'findOne').mockRejectedValue(new Error('db down'));

    const { res } = await runHandler(res =>
      profileController.removeProfile(
        userAccountServices,
        { user: { _id: saved._id }, params: { token: 'token' } } as never,
        res as never,
      ),
    );

    expect(res.statusCode).toBe(400);
    expect(res.body).toHaveProperty(
      'message',
      'Profile remove token is invalid or has expired.',
    );
  });

  it('removeProfile responds with 400 when deleting the user rejects', async () => {
    const userDoc = await User.findById(saved._id);
    if (!userDoc) throw new Error('Expected the saved user');
    userDoc.removeProfileToken = 'valid-remove-token';
    userDoc.removeProfileExpires = new Date(Date.now() + 3600000);
    await userDoc.save();
    stubMethod(User, 'findOneAndDelete').mockRejectedValue(
      new Error('db down'),
    );

    const { res } = await runHandler(res =>
      profileController.removeProfile(
        userAccountServices,
        {
          user: { _id: saved._id },
          params: { token: 'valid-remove-token' },
        } as never,
        res as never,
      ),
    );

    expect(res.statusCode).toBe(400);
  });

  it('userMiniByID responds with 404 when the lookup rejects', async () => {
    stubMethod(User, 'findById').mockRejectedValue(new Error('db down'));

    const { res } = await runHandler((res, next) =>
      profileController.userMiniByID(
        { user: { _id: saved._id } } as never,
        res as never,
        next,
        saved._id.toString(),
      ),
    );

    expect(res.statusCode).toBe(404);
  });

  it('userByUsername responds with 404 when the lookup rejects', async () => {
    stubMethod(User, 'findOne').mockReturnValue({
      populate: () => Promise.reject(new Error('db down')),
    } as unknown as ReturnType<typeof User.findOne>);

    const { res } = await runHandler((res, next) =>
      profileController.userByUsername(
        userMessaging.readReplyStats,
        { user: { _id: saved._id, roles: [] } } as never,
        res as never,
        next,
        'someusername',
      ),
    );

    expect(res.statusCode).toBe(404);
  });
});
