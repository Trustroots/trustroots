import { expect, vi } from 'vitest';
import { stubMethod } from '../../../../testutils/server/mocks.mts';
import mongoose from 'mongoose';
import authController from './../../server/controllers/users.authentication.server.controller.mts';
import passwordController from './../../server/controllers/users.password.server.controller.mts';
import * as utils from '../../../../testutils/server/data.server.testutil.mts';
import { deferredResponse } from '../../../../testutils/server/response.server.testutil.mts';
/**
 * Authentication and password controller behaviour when the underlying
 * Mongoose calls reject.
 */

const User =
  mongoose.model<
    import('../../../../testutils/server/model-contracts.mts').UserRecord
  >('User');

describe('Authentication controller mongoose error handling', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    return utils.clearDatabase();
  });

  it('signup responds with 400 and clears credentials when save rejects', async () => {
    const attemptedUsers: import('../../../../testutils/server/model-contracts.mts').UserModelDocument[] =
      [];
    stubMethod(User.prototype, 'save').mockImplementation(function (
      this: import('../../../../testutils/server/model-contracts.mts').UserModelDocument,
    ) {
      attemptedUsers.push(this);
      return Promise.reject(new Error('save failed'));
    });

    const res = deferredResponse();
    authController.signup(
      {
        body: {
          ageConfirmed: true,
          firstName: 'Fictional',
          lastName: 'Member',
          username: 'fictionalsaveerror',
          password: 'password123',
          email: 'fictionalsaveerror@example.test',
        },
        login: (_user: unknown, cb: () => void) => cb(),
      },
      res,
    );
    await res.waitForResponse();

    expect(res.statusCode).toBe(400);
    const savedUser = attemptedUsers[0];
    if (!savedUser) throw new Error('Expected a user save attempt');
    expect(savedUser.password === undefined).toBe(true);
    expect(savedUser.salt === undefined).toBe(true);
  });

  it('signupValidation treats a rejecting username lookup as available', async () => {
    stubMethod(User, 'findOne').mockRejectedValue(new Error('db down'));

    const res = deferredResponse();
    authController.signupValidation(
      { body: { username: 'someusername' } },
      res,
    );
    await res.waitForResponse();

    expect(res.statusCode).toBe(200);
    expect(res.body).toEqual({ valid: true });
  });

  it('validateEmailToken redirects to the invalid page when lookup rejects', async () => {
    stubMethod(User, 'findOne').mockRejectedValue(new Error('db down'));

    const res = deferredResponse();
    authController.validateEmailToken(
      { params: { token: 'token' } } as never,
      res,
    );
    await res.waitForResponse();

    expect(res.redirectUrl).toBe('/confirm-email-invalid');
  });

  it('confirmEmail responds with 400 when lookup rejects', async () => {
    stubMethod(User, 'findOne').mockRejectedValue(new Error('db down'));

    const res = deferredResponse();
    authController.confirmEmail({ params: { token: 'token' } } as never, res);
    await res.waitForResponse();

    expect(res.statusCode).toBe(400);
    expect(res.body).toHaveProperty(
      'message',
      'Email confirm token is invalid or has expired.',
    );
  });

  it('validateResetToken redirects to the invalid page when lookup rejects', async () => {
    stubMethod(User, 'findOne').mockRejectedValue(new Error('db down'));

    const res = deferredResponse();
    passwordController.validateResetToken(
      { params: { token: 'token' } } as never,
      res,
    );
    await res.waitForResponse();

    expect(res.redirectUrl).toBe('/password/reset/invalid');
  });
});
