import { expect, vi } from 'vitest';
import {
  stubMethod,
  restoreMocks,
  overrideProperty,
} from '../../../../../testutils/server/mocks.mts';
import mongoose, { type HydratedDocument } from 'mongoose';
import { sub } from 'date-fns';
import emailService from './../../../../core/server/services/email.server.service.mts';
import userFinishSignupJobHandler from './../../../server/jobs/user-finish-signup.server.job.mts';
import * as testutils from '../../../../../testutils/server/server.testutil.mts';
import assert from 'node:assert/strict';
import { promisify } from 'node:util';
import config from '../../../../../config/config.mts';
import createSendEmailJob from '../../../../core/server/jobs/send-email.server.job.mts';
import { canDeliverNotificationEmail } from '../../../server/services/notification-email.server.service.mts';
import { deliverSignupReminder } from '../../../server/services/signup-reminder.server.service.mts';
import type { RenderedEmail } from '../../../../core/server/services/email.server.service.mts';
import type { UserServerRecord } from '../../../server/models/user.server.types.mts';

const User = mongoose.model<UserServerRecord>('User');
function assertPresent<T>(value: T | null | undefined): asserts value is T {
  if (value === null || value === undefined)
    throw new Error('Expected an error');
}
describe('Job: user finish signup unit tests', () => {
  const jobs = testutils.catchJobs<RenderedEmail>();
  const emails = testutils.catchEmails();
  const attrs = () => ({ _id: new mongoose.Types.ObjectId() });
  const run = () => promisify(userFinishSignupJobHandler)({ attrs: attrs() });
  const deliver = async () => {
    const data = jobs[0]?.data;
    assert.ok(data);
    await promisify(
      createSendEmailJob({
        canDeliverNotificationEmail,
        deliverSignupReminder,
      }),
    )({
      attrs: { ...attrs(), data },
    } as never);
  };
  let unConfirmedUser: HydratedDocument<UserServerRecord>;
  beforeEach(function (done) {
    unConfirmedUser = new User({
      public: false,
      firstName: 'Full',
      lastName: 'Name',
      displayName: 'Full Name',
      email: 'finish-signup-unit@test.com',
      emailTemporary: 'finish-signup-unit@test.com',
      emailToken: 'initial email token',
      emailTokenIssuedAt: new Date(),
      emailTokenExpires: new Date(Date.now() + 86400000),
      username: 'finishsignupunit',
      password: 'M3@n.jsI$Aw3$0m3',
      provider: 'local',
      created: sub(new Date(), { hours: 4 }),
    });
    unConfirmedUser
      .save()
      .then(() => done())
      .catch(done);
  });
  afterEach(function (done) {
    restoreMocks();
    User.deleteMany()
      .exec()
      .then(() => done())
      .catch(done);
  });
  it('passes lookup errors to agenda', function (done) {
    const fakeQuery = {
      select() {
        return this;
      },
      limit() {
        return this;
      },
      exec() {
        return Promise.reject(new Error('lookup failed'));
      },
    };
    stubMethod(User, 'find').mockReturnValue(
      fakeQuery as unknown as ReturnType<typeof User.find>,
    );
    userFinishSignupJobHandler(
      { attrs: { _id: new mongoose.Types.ObjectId() } },
      function (err?: Error | null) {
        assertPresent(err);
        expect(err.message).toBe('lookup failed');
        expect(jobs.length).toBe(0);
        done();
      },
    );
  });
  it('keeps the previous link and reminder count when SMTP fails', async () => {
    const options = config.mailer.options;
    overrideProperty(config.mailer, 'options', {
      ...options,
      send: (_mail: unknown, done: (error: Error) => void) =>
        done(new Error('smtp failed')),
    });

    await run();
    await assert.rejects(deliver(), /Mail processing failed/);
    assert.equal(emails.length, 0);

    const member = await User.findById(unConfirmedUser._id);
    assert.ok(member);
    assert.equal(member.emailToken, unConfirmedUser.emailToken);
    assert.deepEqual(
      member.emailTokenIssuedAt,
      unConfirmedUser.emailTokenIssuedAt,
    );
    assert.deepEqual(
      member.emailTokenExpires,
      unConfirmedUser.emailTokenExpires,
    );
    assert.equal(
      member.publicReminderCount,
      unConfirmedUser.publicReminderCount,
    );
    assert.equal(member.publicReminderSent, unConfirmedUser.publicReminderSent);
  });

  it('lets other signups use the next batch after a failed reminder', async () => {
    overrideProperty(config.limits, 'maxProcessSignupReminders', 1);
    const secondUser = await User.create({
      ...unConfirmedUser.toObject(),
      _id: undefined,
      email: 'second-signup@example.test',
      emailTemporary: 'second-signup@example.test',
      username: 'secondsignup',
      password: 'M3@n.jsI$Aw3$0m3',
    });

    await run();
    const first = jobs[0]?.data.signupReminder?.userId;
    assert.ok(first);
    await assert.rejects(
      deliverSignupReminder(
        jobs[0].data.signupReminder!,
        jobs[0].data.to.address,
        async () => {
          throw new Error('recipient rejected');
        },
      ),
      /recipient rejected/,
    );

    await run();
    assert.equal(jobs.length, 2);
    const second = jobs[1].data.signupReminder?.userId;
    assert.deepEqual(
      new Set([first, second]),
      new Set([String(unConfirmedUser._id), String(secondUser._id)]),
    );
  });

  it('stops queueing after the attempt limit even without a successful delivery', async () => {
    await User.updateOne(
      { _id: unConfirmedUser._id },
      {
        publicReminderAttempts: config.limits.maxSignupReminders,
        publicReminderAttemptedAt: sub(new Date(), { days: 3 }),
      },
    );
    await run();
    assert.equal(jobs.length, 0);
  });

  it('reserves one queue slot across overlapping scans', async () => {
    await Promise.all([run(), run()]);
    assert.equal(jobs.length, 1);
    const user = await User.findById(unConfirmedUser._id)
      .select('+publicReminderAttempts')
      .orFail();
    assert.equal(user.publicReminderAttempts, 1);
  });

  it('describes the final attempt as the last reminder after earlier delivery failures', async () => {
    await User.updateOne(
      { _id: unConfirmedUser._id },
      {
        publicReminderAttempts: 2,
        publicReminderAttemptedAt: sub(new Date(), { days: 3 }),
      },
    );
    await run();
    assert.equal(
      jobs[0].data.subject,
      'Last chance to complete your signup to Trustroots!',
    );
    assert.match(jobs[0].data.text, /This is our last reminder/);
  });

  it('can deliver jobs queued before attempt reservations were introduced', async () => {
    await run();
    delete jobs[0].data.signupReminder!.attemptedAt;
    await deliver();
    assert.equal(emails.length, 1);
  });

  for (const [state, change] of Object.entries({
    'public visibility': { public: true },
    'confirmation token': { emailToken: 'newer-confirmation-token' },
    'pending email': { emailTemporary: 'newer-pending-address@example.test' },
    'reminder reservation': { publicReminderAttemptedAt: new Date(0) },
    'token issue date': { emailTokenIssuedAt: new Date(0) },
    'token expiry': { emailTokenExpires: new Date(0) },
    'suspended role': { roles: ['suspended'] },
    'shadowban role': { roles: ['shadowban'] },
  })) {
    it(`skips a queued reminder after a change to ${state}`, async () => {
      await run();
      await User.updateOne({ _id: unConfirmedUser._id }, { $set: change });
      await deliver();
      assert.equal(emails.length, 0);
    });
  }

  for (const field of [
    'emailToken',
    'emailTokenIssuedAt',
    'emailTokenExpires',
  ]) {
    it(`skips delivery when missing ${field} changes to null after queueing`, async () => {
      await User.collection.updateOne(
        { _id: unConfirmedUser._id },
        { $unset: { [field]: 1 } },
      );
      await run();
      await User.collection.updateOne(
        { _id: unConfirmedUser._id },
        { $set: { [field]: null } },
      );

      await deliver();

      assert.equal(emails.length, 0);
    });
  }

  it('does not deliver a queued reminder without a recipient', async () => {
    await run();
    const data = jobs[0]?.data;
    assert.ok(data);
    data.to.address = undefined;
    const findPendingSignup = vi.spyOn(User, 'exists');

    await deliver();
    expect(findPendingSignup).not.toHaveBeenCalled();
    assert.equal(emails.length, 0);
  });

  it('keeps a newer token issued during SMTP delivery', async () => {
    await run();
    const options = config.mailer.options;
    overrideProperty(config.mailer, 'options', {
      ...options,
      send: (_mail: unknown, done: (error?: unknown) => void) => {
        User.updateOne(
          { _id: unConfirmedUser._id },
          { $set: { emailToken: 'newer-confirmation-token' } },
        ).then(() => done(), done);
      },
    });

    await deliver();
    const member = await User.findById(unConfirmedUser._id);
    assert.ok(member);
    assert.equal(member.emailToken, 'newer-confirmation-token');
    assert.equal(
      member.publicReminderCount,
      unConfirmedUser.publicReminderCount,
    );
  });

  it('passes email queue errors to agenda', async () => {
    stubMethod(emailService, 'sendSignupEmailReminder').mockImplementation(
      (user, cb) => cb(new Error('queue failed')),
    );
    await assert.rejects(run(), /queue failed/);
    assert.equal(jobs.length, 0);
  });
});
