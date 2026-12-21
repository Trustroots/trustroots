import { expect, vi } from 'vitest';
import {
  stubMethod,
  restoreMocks,
  overrideProperty,
} from '../../../../../testutils/server/mocks.mts';
import assert from 'node:assert/strict';
import config from './../../../../../config/config.mts';
import mongoose from 'mongoose';
import winston from 'winston';
import emailService from './../../../../core/server/services/email.server.service.mts';
import job from './../../../server/jobs/user-finish-signup.server.job.mts';

function callArgument(stub: import('vitest').Mock, index: number): unknown {
  const call = stub.mock.calls[0];
  if (!call || index >= call.length)
    throw new Error('Expected a recorded call argument');
  return call[index];
}

function record(value: unknown): Record<string, unknown> {
  if (typeof value !== 'object' || value === null)
    throw new Error('Expected an object argument');
  return Object.fromEntries(Object.entries(value));
}

function claimResult(matchedCount: number) {
  return {
    acknowledged: true,
    matchedCount,
    modifiedCount: matchedCount,
    upsertedCount: 0,
    upsertedId: null,
  };
}

describe('Job: user finish signup direct unit tests', function () {
  afterEach(function () {
    restoreMocks();
  });

  function loadJob(overrides: { limits: Record<string, number> }) {
    const query = {
      select: vi.fn(),
      limit: vi.fn(),
      exec: vi.fn(),
    };
    query.select.mockReturnValue(query);
    query.limit.mockReturnValue(query);

    const User = mongoose.model('User');
    const findUsers = stubMethod(User, 'find');
    const claimUser = stubMethod(User, 'updateOne').mockResolvedValue(
      claimResult(1),
    );
    // The production query is replaced by this intentionally partial fake chain.
    findUsers.mockReturnValue(query as unknown as ReturnType<typeof User.find>);
    const sendSignupEmailReminder = stubMethod(
      emailService,
      'sendSignupEmailReminder',
    );
    overrideProperty(config, 'limits', overrides.limits);
    const log = stubMethod(winston.Logger.prototype, 'log');

    return {
      findUsers,
      claimUser,
      job,
      log,
      query,
      sendSignupEmailReminder,
    };
  }

  it('uses fallback reminder limits and finishes cleanly when no users match', function (done) {
    const { findUsers, job, query, sendSignupEmailReminder } = loadJob({
      limits: {},
    });
    query.exec.mockResolvedValue([]);

    job(
      { attrs: { _id: { toString: () => 'job-id' } } },
      function (err?: Error | null) {
        try {
          expect(err).not.to.exist;
          expect(findUsers).toHaveBeenCalledTimes(1);
          expect(record(record(callArgument(findUsers, 0)).roles)).toEqual({
            $nin: ['suspended', 'shadowban'],
          });
          expect(record(callArgument(findUsers, 0)).$and).toEqual([
            {
              $or: [
                { publicReminderCount: { $lt: 3 } },
                { publicReminderCount: { $exists: false } },
              ],
            },
            {
              $or: [
                { publicReminderSent: { $lt: expect.any(Date) } },
                { publicReminderSent: { $exists: false } },
              ],
            },
            {
              $or: [
                { publicReminderAttempts: { $lt: 3 } },
                { publicReminderAttempts: { $exists: false } },
              ],
            },
            {
              $or: [
                { publicReminderAttemptedAt: { $lt: expect.any(Date) } },
                { publicReminderAttemptedAt: { $exists: false } },
              ],
            },
          ]);
          expect(query.limit).toHaveBeenCalledExactlyOnceWith(50);
          expect(sendSignupEmailReminder).not.toHaveBeenCalled();
          done();
        } catch (error) {
          done(error);
        }
      },
    );
  });

  it('logs a failed run with its job id', function (done) {
    const { job, log, query } = loadJob({ limits: {} });
    const error = new Error('lookup failed');
    query.exec.mockRejectedValue(error);

    job({ attrs: { _id: { toString: () => 'job-id' } } }, function (err) {
      try {
        expect(err).toBe(error);
        expect(log).toHaveBeenCalledTimes(1);
        expect(log.mock.calls[0] as unknown[]).toEqual([
          'error',
          'Failure in finish signup reminder background job.',
          { error: { name: 'Error' }, jobId: 'job-id' },
        ]);
        done();
      } catch (failure) {
        done(failure);
      }
    });
  });

  it('skips queueing when the selected account can no longer be claimed', async function () {
    const { claimUser, job, query, sendSignupEmailReminder } = loadJob({
      limits: {},
    });
    query.exec.mockResolvedValue([
      { _id: 'user-id', emailTemporary: 'pending@example.test' },
    ]);
    claimUser.mockResolvedValue(claimResult(0));

    await new Promise<void>((resolve, reject) =>
      job({ attrs: {} }, err => (err ? reject(err) : resolve())),
    );

    expect(claimUser).toHaveBeenCalledTimes(1);
    expect(sendSignupEmailReminder).not.toHaveBeenCalled();
  });

  it('queues a candidate token and leaves the current token on the member', async function () {
    const user = {
      _id: 'user-id',
      emailTemporary: 'pending@example.test',
      emailToken: 'previous-token',
    };
    const { claimUser, findUsers, job, log, query, sendSignupEmailReminder } =
      loadJob({
        limits: {
          maxProcessSignupReminders: 2,
          maxSignupReminders: 1,
        },
      });
    query.exec.mockResolvedValue([user]);
    sendSignupEmailReminder.mockImplementation((...args) => args[1](null));

    await new Promise<void>((resolve, reject) =>
      job({ attrs: {} }, err => (err ? reject(err) : resolve())),
    );

    expect(query.limit).toHaveBeenCalledExactlyOnceWith(2);
    expect(sendSignupEmailReminder).toHaveBeenCalledTimes(1);
    const mailUser = record(callArgument(sendSignupEmailReminder, 0));
    const signupReminder = record(callArgument(sendSignupEmailReminder, 2));
    expect(mailUser.emailToken).toMatch(/^sha256:[a-f0-9]{64}$/);
    expect(signupReminder.emailToken).toBe(mailUser.emailToken);
    expect(signupReminder.previousToken).toBe('previous-token');
    expect(signupReminder.userId).toBe('user-id');
    expect(signupReminder.reminderNumber).toBe(1);
    expect(claimUser).toHaveBeenCalledTimes(1);
    assert.deepEqual(callArgument(claimUser, 0), {
      ...record(callArgument(findUsers, 0)),
      _id: user._id,
      emailTemporary: user.emailTemporary,
    });
    assert.deepEqual(callArgument(claimUser, 1), {
      $inc: { publicReminderAttempts: 1 },
      $set: { publicReminderAttemptedAt: signupReminder.attemptedAt },
    });
    expect(user.emailToken).toBe('previous-token');
    expect(log).not.toHaveBeenCalled();
  });
});
