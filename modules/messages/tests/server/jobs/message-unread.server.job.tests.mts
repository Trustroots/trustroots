import { expect, vi, type Mock } from 'vitest';
import {
  stubMethod,
  restoreMocks,
  overrideProperty,
} from '../../../../../testutils/server/mocks.mts';
import unreadJob from '../../../server/jobs/message-unread.server.job.mts';
import { queueMessageDigests } from '../../../server/jobs/message-digest.server.job.mts';
import config from '../../../../../config/config.mts';
import { milliseconds, sub } from 'date-fns';
import emailService from './../../../../core/server/services/email.server.service.mts';
import winston from 'winston';
import * as testutils from '../../../../../testutils/server/server.testutil.mts';
import mongoose from 'mongoose';
import { webPush } from '../../../../users/server/services/web-push.server.transport.mts';
import pushService from './../../../../users/server/services/unified-push.server.service.mts';
import type {
  MessageDocument,
  MessageModel,
  MessageRecord,
  UserModelDocument,
  UserModel,
  UserRecord,
} from '../../../../../testutils/server/model-contracts.mts';
/**
 * Module dependencies.
 */

const User = mongoose.model<UserRecord, UserModel>('User');
const Message = mongoose.model<MessageRecord, MessageModel>('Message');
const Registration = mongoose.model('UnifiedPushRegistration');

function required<T>(value: T | null | undefined): T {
  if (value === null || value === undefined) throw new Error('Expected value');
  return value;
}

/**
 * Globals
 */
let userFrom: UserModelDocument;
let _userFrom: UserRecord;
let userFromId: UserModelDocument['_id'];
let userTo: UserModelDocument;
let _userTo: UserRecord;
let userToId: UserModelDocument['_id'];
let _message: MessageRecord;
let message: MessageDocument;
let messageUnreadJobHandler: typeof import('./../../../server/jobs/message-unread.server.job.mts').run;
const senderConversationUrl = `${config.https ? 'https' : 'http'}://${config.domain}/messages/userfrom`;

describe('Job: message unread', function () {
  const jobs = testutils.catchJobs<{
    subject: string;
    to: { address: string };
    text: string;
  }>();

  before(function () {
    messageUnreadJobHandler = unreadJob;
  });

  // Create an user
  beforeEach(async function () {
    // Create a new user
    _userFrom = {
      public: true,
      firstName: 'FullFrom',
      lastName: 'NameFrom',
      displayName: 'FullFrom NameFrom',
      email: 'userfrom@test.com',
      username: 'userfrom',
      password: 'M3@n.jsI$Aw3$0m4',
      provider: 'local',
    };

    userFrom = new User(_userFrom);

    // Save a user to the test db
    const user = await userFrom.save();
    userFromId = user._id;
  });

  // Create another user
  beforeEach(async function () {
    _userTo = {
      public: true,
      firstName: 'FullTo',
      lastName: 'NameTo',
      displayName: 'FullTo NameTo',
      email: 'userto@test.com',
      username: 'userto',
      password: 'M3@n.jsI$Aw3$0m4',
      provider: 'local',
    };

    userTo = new User(_userTo);

    // Save a user to the test db
    const user = await userTo.save();
    userToId = user._id;
  });

  // Create a message
  beforeEach(async function () {
    _message = {
      userFrom: userFromId,
      userTo: userToId,
      content: 'a message',
      read: false,
      notificationCount: 0,
    };

    message = new Message(_message);

    // Save a message to the test db
    await message.save();
  });

  it('Do not remind user about unread messages which are sent less than 10 minutes ago', async function () {
    message.created = sub(new Date(), { minutes: 9 });
    await message.save();
    await new Promise<void>((resolve, reject) => {
      messageUnreadJobHandler({}, (err?: Error | null) =>
        err ? reject(err) : resolve(),
      );
    });
    expect(jobs.length).toBe(0);
  });

  it('Remind user about unread messages which are sent more than 10 minutes ago', function (done) {
    message.created = sub(new Date(), { minutes: 10, seconds: 1 });
    message
      .save()
      .then(function () {
        messageUnreadJobHandler({}, function (err?: Error | null) {
          if (err) return done(err);

          expect(jobs.length).toBe(1);
          expect(jobs[0].type).toBe('send email');
          expect(jobs[0].data.subject).toBe(
            _userFrom.displayName + ' wrote you from Trustroots',
          );
          expect(jobs[0].data.to.address).toBe(_userTo.email);
          Message.find({})
            .exec()
            .then(function (messages) {
              expect(required(required(messages[0]).notificationCount)).toBe(1);
              done();
            })
            .catch(function (err) {
              if (typeof done === 'function') return done(err);
              throw err;
            });
        });
      })
      .catch(err => done(err));
  });

  it('uses one digest per recipient and period, grouping eligible conversations', async function () {
    const otherSender = await User.create({
      ..._userFrom,
      email: 'othersender@example.test',
      username: 'othersender',
      firstName: 'Other',
      lastName: 'Sender',
      displayName: 'Other Sender',
    });
    await User.updateOne(
      { _id: userToId },
      { $set: { messageEmailFrequency: 'daily' } },
    );
    const now = new Date('2026-01-05T12:00:00.000Z');
    const created = new Date('2026-01-05T11:30:00.000Z');
    await message.updateOne({ $set: { created } });
    await Message.create([
      { ..._message, userFrom: otherSender._id, created },
      { ..._message, userFrom: otherSender._id, created, read: true },
    ]);

    await Promise.all([queueMessageDigests(now), queueMessageDigests(now)]);
    expect(jobs.length).toBe(1);
    expect(jobs[0].data.to.address).toBe(_userTo.email);
    expect(jobs[0].data.text).toMatch(/FullFrom NameFrom \S+ \(1 unread\)/);
    expect(jobs[0].data.text).toMatch(/Other Sender \S+ \(1 unread\)/);
    expect(jobs[0].data.text).toContain('/email/unsubscribe/');

    await Message.create({ ..._message, created });
    await queueMessageDigests(now);
    expect(jobs.length).toBe(1);
    await queueMessageDigests(new Date('2026-01-06T12:00:00.000Z'));
    expect(jobs.length).toBe(2);
    expect(jobs[1].data.text).not.toContain('Other Sender');

    await User.updateOne(
      { _id: userToId },
      { $set: { messageEmailFrequency: 'weekly' } },
    );
    await Message.create({ ..._message, created });
    await queueMessageDigests(new Date('2026-01-07T12:00:00.000Z'));
    expect(jobs.length).toBe(3);
    const weekly = required(await User.findById(userToId).lean().exec());
    expect(required(weekly.weeklyMessageDigestPeriod).toISOString()).toBe(
      '2026-01-05T00:00:00.000Z',
    );
    expect(required(weekly.dailyMessageDigestPeriod).toISOString()).toBe(
      '2026-01-06T00:00:00.000Z',
    );
    await Message.create({ ..._message, created });
    await queueMessageDigests(new Date('2026-01-11T12:00:00.000Z'));
    expect(jobs.length).toBe(3);
    await queueMessageDigests(new Date('2026-01-12T12:00:00.000Z'));
    expect(jobs.length).toBe(4);
  });

  it('skips digest recipients without an email address or with a restricted role', async function () {
    const now = new Date('2026-01-05T12:00:00.000Z');
    const created = new Date('2026-01-05T11:30:00.000Z');
    await message.updateOne({ $set: { created } });
    await User.updateOne(
      { _id: userToId },
      { $set: { messageEmailFrequency: 'daily' }, $unset: { email: 1 } },
    );
    await queueMessageDigests(now);
    expect(jobs.length).toBe(0);

    await User.updateOne(
      { _id: userToId },
      {
        $set: {
          email: _userTo.email,
          messageEmailFrequency: 'daily',
          roles: ['suspended'],
        },
      },
    );
    await queueMessageDigests(now);
    expect(jobs.length).toBe(0);
  });

  it('skips recipients with an unsupported digest frequency', async function () {
    await User.updateOne(
      { _id: userToId },
      { $set: { messageEmailFrequency: 'off' } },
    );
    await message.updateOne({
      $set: { created: new Date('2026-01-05T11:30:00.000Z') },
    });
    const recipient = required(await User.findById(userToId).lean().exec());
    const findRecipient = vi.spyOn(User, 'find');
    findRecipient.mockReturnValueOnce({
      lean: () => ({
        async *cursor() {
          yield recipient;
        },
      }),
    } as never);
    const aggregate = vi.spyOn(Message, 'aggregate');
    try {
      await queueMessageDigests(new Date('2026-01-05T12:00:00.000Z'));
      expect(jobs.length).toBe(0);
      expect(aggregate).not.toHaveBeenCalled();
    } finally {
      aggregate.mockRestore();
      findRecipient.mockRestore();
    }
  });

  it('digests only due members, only messages old enough, and records the daily period', async function () {
    const today = new Date('2026-01-07T00:00:00.000Z');
    const created = new Date('2026-01-07T11:30:00.000Z');
    const [dailyDone, weeklyDone] = await User.create([
      {
        ..._userFrom,
        email: 'dailydone@example.test',
        username: 'dailydone',
        messageEmailFrequency: 'daily',
        dailyMessageDigestPeriod: today,
      },
      {
        ..._userFrom,
        email: 'weeklydone@example.test',
        username: 'weeklydone',
        messageEmailFrequency: 'weekly',
        weeklyMessageDigestPeriod: new Date('2026-01-05T00:00:00.000Z'),
      },
    ]);
    await User.updateOne(
      { _id: userToId },
      { $set: { messageEmailFrequency: 'daily' } },
    );
    await message.updateOne({ $set: { created } });
    await Message.create([
      { ..._message, created: new Date('2026-01-07T11:55:00.000Z') },
      { ..._message, userFrom: userToId, userTo: userFromId, created },
      { ..._message, userTo: dailyDone._id, created },
      { ..._message, userTo: weeklyDone._id, created },
    ]);
    const aggregate = vi.spyOn(Message, 'aggregate');
    try {
      await queueMessageDigests(new Date('2026-01-07T12:00:00.000Z'));
      expect(aggregate.mock.calls.length).toBe(1);
    } finally {
      aggregate.mockRestore();
    }

    expect(jobs.length).toBe(1);
    expect(jobs[0].data.to.address).toBe(_userTo.email);
    expect(jobs[0].data.text).toContain(
      `FullFrom NameFrom ${senderConversationUrl} (1 unread)`,
    );
    expect(await Message.countDocuments({ notificationCount: 0 })).toBe(4);
    const recipient = required(await User.findById(userToId).lean().exec());
    expect(required(recipient.dailyMessageDigestPeriod).toISOString()).toBe(
      today.toISOString(),
    );
    expect(Object.hasOwn(recipient, 'weeklyMessageDigestPeriod')).toBe(false);
  });

  it('uses the sender username when their display name is empty', async function () {
    await User.updateOne(
      { _id: userToId },
      { $set: { messageEmailFrequency: 'daily' } },
    );
    await User.updateOne({ _id: userFromId }, { $set: { displayName: '' } });
    await message.updateOne({
      $set: { created: new Date('2026-01-05T11:30:00.000Z') },
    });
    await queueMessageDigests(new Date('2026-01-05T12:00:00.000Z'));
    expect(jobs.length).toBe(1);
    expect(jobs[0].data.text).toContain(
      `userfrom ${senderConversationUrl} (1 unread)`,
    );
  });

  it('skips blocked senders, restricted senders and conversations with no unread messages', async function () {
    const now = new Date('2026-01-05T12:00:00.000Z');
    const created = new Date('2026-01-05T11:30:00.000Z');
    await User.updateOne(
      { _id: userToId },
      { $set: { messageEmailFrequency: 'daily', blocked: [userFromId] } },
    );
    await message.updateOne({ $set: { created } });
    const lookups = vi.spyOn(User, 'find');
    try {
      await queueMessageDigests(now);
      expect(jobs.length).toBe(0);
      // An empty aggregate must not issue a second query to load senders.
      expect(lookups).toHaveBeenCalledTimes(1);
    } finally {
      lookups.mockRestore();
    }

    await User.updateOne({ _id: userToId }, { $set: { blocked: [] } });
    await User.updateOne(
      { _id: userFromId },
      { $set: { roles: ['shadowban'] } },
    );
    await queueMessageDigests(now);
    expect(jobs.length).toBe(0);

    await User.updateOne({ _id: userFromId }, { $set: { roles: [] } });
    await User.updateOne({ _id: userToId }, { $unset: { blocked: 1 } });
    await queueMessageDigests(now);
    expect(jobs.length).toBe(1);
    const jobsAfterMissingBlockList = jobs.length;
    await User.deleteOne({ _id: userFromId });
    await message.updateOne({
      $set: { read: false, notificationCount: 0 },
    });
    await queueMessageDigests(new Date('2026-01-06T12:00:00.000Z'));
    expect(jobs.length).toBe(jobsAfterMissingBlockList);

    await User.updateOne({ _id: userToId }, { $set: { blocked: [] } });
    await message.updateOne({ $set: { read: true } });
    await queueMessageDigests(new Date('2026-01-07T12:00:00.000Z'));
    expect(jobs.length).toBe(jobsAfterMissingBlockList);
  });

  it('does not send a digest when another worker has reserved the period', async function () {
    const now = new Date('2026-01-05T12:00:00.000Z');
    await User.updateOne(
      { _id: userToId },
      { $set: { messageEmailFrequency: 'daily' } },
    );
    await message.updateOne({
      $set: { created: new Date('2026-01-05T11:30:00.000Z') },
    });
    const reserve = stubMethod(User, 'updateOne').mockResolvedValue({
      modifiedCount: 0,
    } as never);
    try {
      await queueMessageDigests(now);
      expect(jobs.length).toBe(0);
    } finally {
      reserve.mockRestore();
    }
  });

  it('reserves the correct UTC period and only marks selected messages notified', async function () {
    const { queueMessageDigests } =
      await import('../../../server/jobs/message-digest.server.job.mts');
    const now = new Date('2026-01-07T12:00:00.000Z');
    const today = new Date('2026-01-07T00:00:00.000Z');
    const monday = new Date('2026-01-05T00:00:00.000Z');
    await User.updateOne(
      { _id: userToId },
      { $set: { messageEmailFrequency: 'daily' }, $unset: { blocked: 1 } },
    );
    await message.updateOne({
      $set: { created: new Date('2026-01-07T11:30:00.000Z') },
    });

    const find = vi.spyOn(User, 'find');
    const aggregate = vi.spyOn(Message, 'aggregate');
    const reserve = vi.spyOn(User, 'updateOne');
    const notify = vi.spyOn(Message, 'updateMany');
    try {
      await queueMessageDigests(now);

      expect(find.mock.calls[0].slice(0, 2)).toEqual([
        {
          $or: [
            {
              messageEmailFrequency: 'daily',
              dailyMessageDigestPeriod: { $ne: today },
            },
            {
              messageEmailFrequency: 'weekly',
              weeklyMessageDigestPeriod: { $ne: monday },
            },
          ],
        },
        'displayName username roles email messageEmailFrequency blocked',
      ]);
      expect(find.mock.calls[1].slice(0, 2)).toEqual([
        { _id: { $in: [userFromId] } },
        'displayName username roles',
      ]);
      const matching = aggregate.mock.calls[0][0]?.[0] as {
        $match: { created: { $lt: Date }; userFrom: { $nin: unknown[] } };
      };
      expect(matching.$match.userFrom.$nin).toEqual([]);
      expect(matching.$match.created.$lt.getTime()).toBe(
        now.getTime() -
          Math.min(
            ...config.limits.unreadMessageReminders.map(interval =>
              milliseconds(interval),
            ),
          ),
      );
      expect(reserve.mock.calls[0].slice(0, 2)).toEqual([
        {
          _id: userToId,
          messageEmailFrequency: 'daily',
          email: _userTo.email,
          $or: [
            { dailyMessageDigestPeriod: { $exists: false } },
            { dailyMessageDigestPeriod: { $lt: today } },
          ],
        },
        { $set: { dailyMessageDigestPeriod: today } },
      ]);
      expect(notify.mock.calls[0].slice(0, 2)).toEqual([
        { _id: { $in: [message._id] }, notificationCount: 0 },
        {
          $set: {
            notificationCount: config.limits.unreadMessageReminders.length,
          },
        },
      ]);
    } finally {
      restoreMocks();
    }
  });

  it('does not let a delayed worker for an older period replace a newer reservation', async function () {
    const created = new Date('2026-01-05T11:30:00.000Z');
    const today = new Date('2026-01-06T00:00:00.000Z');
    await User.updateOne(
      { _id: userToId },
      {
        $set: {
          messageEmailFrequency: 'daily',
          dailyMessageDigestPeriod: today,
        },
      },
    );
    await message.updateOne({ $set: { created } });

    await queueMessageDigests(new Date('2026-01-05T23:59:00.000Z'));
    await queueMessageDigests(new Date('2026-01-06T00:01:00.000Z'));

    expect(jobs.length).toBe(0);
    const recipient = required(await User.findById(userToId).lean().exec());
    expect(required(recipient.dailyMessageDigestPeriod).toISOString()).toBe(
      today.toISOString(),
    );
  });

  it('releases the digest reservation when email queueing fails', async function () {
    const now = new Date('2026-01-05T12:00:00.000Z');
    await User.updateOne(
      { _id: userToId },
      { $set: { messageEmailFrequency: 'daily' } },
    );
    await message.updateOne({
      $set: { created: new Date('2026-01-05T11:30:00.000Z') },
    });
    const failure = new Error('queue failure');
    const queueEmail = stubMethod(
      emailService,
      'renderEmailAndSend',
    ).mockImplementation((_template, _params, callback) => callback(failure));
    try {
      await expect(queueMessageDigests(now)).rejects.toThrow(failure);
      const recipient = await User.findById(userToId).lean().exec();
      expect(
        Object.hasOwn(required(recipient), 'dailyMessageDigestPeriod'),
      ).toBe(false);
    } finally {
      queueEmail.mockRestore();
    }
  });

  it('sends immediate reminders only to members not choosing a digest or off', async function () {
    await message.updateOne({
      $set: { created: new Date(Date.now() - 30 * 60_000) },
    });
    for (const messageEmailFrequency of ['off', 'weekly']) {
      await User.updateOne(
        { _id: userToId },
        { $set: { messageEmailFrequency } },
      );
      await new Promise<void>((resolve, reject) => {
        messageUnreadJobHandler({}, error =>
          error ? reject(error) : resolve(),
        );
      });
    }
    expect(jobs.length).toBe(0);
    expect((await Message.findById(message._id))!.notificationCount!).toBe(0);

    await User.updateOne(
      { _id: userToId },
      { $set: { messageEmailFrequency: 'immediate' } },
    );
    await new Promise<void>((resolve, reject) => {
      messageUnreadJobHandler({}, error => (error ? reject(error) : resolve()));
    });
    expect(jobs.length).toBe(1);
  });

  it('skips push for messages already read, hidden or stale', async function () {
    const { deliverMessagePush } =
      await import('../../../server/jobs/message-push.server.job.mts');

    await pushService.register(userToId, {
      endpoint: 'https://ntfy.sh/anonymous-unread-test',
      publicKey:
        'BNPRQG83KHuc4ZkSKlmSKQWC3PQm2YD-yOiPdjFbQyB8VM6ZZSLD2caRpXad6G_2qXqb_WUz7V2T7w1KqAXbslQ',
      auth: 'abcdefghijklmnopqrstuv',
    });
    const sent = stubMethod(webPush, 'sendNotification').mockResolvedValue(
      undefined,
    );
    try {
      const data = { messageId: String(message._id) };
      const { default: config } =
        await import('../../../../../config/config.mts');
      const key = overrideProperty(config.webPush, 'privateKey', '');
      const lookup = vi.spyOn(Message, 'findOne');
      await deliverMessagePush(data);
      expect(lookup).not.toHaveBeenCalled();
      lookup.mockRestore();
      key.mockRestore();

      for (const state of [
        {
          read: false,
          privatelyRead: true,
          shadowHidden: false,
          created: new Date(),
        },
        {
          read: true,
          privatelyRead: false,
          shadowHidden: false,
          created: new Date(),
        },
        { read: false, shadowHidden: true, created: new Date() },
        {
          read: false,
          shadowHidden: false,
          created: new Date(Date.now() - 360_000),
        },
      ]) {
        message.set(state);
        await message.save();
        await deliverMessagePush(data);
      }
      await Message.updateOne(
        { _id: message._id },
        { $set: { created: new Date() }, $unset: { userFrom: 1 } },
      );
      await deliverMessagePush(data);
      await Message.updateOne(
        { _id: message._id },
        { $set: { userFrom: userFromId }, $unset: { userTo: 1 } },
      );
      await deliverMessagePush(data);
      expect(sent).not.toHaveBeenCalled();
      expect(jobs.length).toBe(0);
    } finally {
      restoreMocks();
    }
  });

  it('Remind user about multiple unread messages from same user in one notification email', function (done) {
    const message2 = new Message(_message);
    message2.created = sub(new Date(), { minutes: 11 });
    message2
      .save()
      .then(function () {
        message.created = sub(new Date(), { minutes: 10, seconds: 1 });
        message
          .save()
          .then(function () {
            messageUnreadJobHandler({}, function (err?: Error | null) {
              if (err) return done(err);

              expect(jobs.length).toBe(1);
              expect(jobs[0].type).toBe('send email');
              expect(jobs[0].data.subject).toBe(
                _userFrom.displayName + ' wrote you from Trustroots',
              );
              expect(jobs[0].data.to.address).toBe(_userTo.email);
              Message.find({})
                .exec()
                .then(function (messages) {
                  expect(
                    required(required(messages[0]).notificationCount),
                  ).toBe(1);
                  done();
                })
                .catch(function (err) {
                  if (typeof done === 'function') return done(err);
                  throw err;
                });
            });
          })
          .catch(function (err) {
            if (typeof done === 'function') return done(err);
            throw err;
          });
      })
      .catch(err => done(err));
  });

  it('Remind user about multiple unread messages from multiple users in separate notification emails', function (done) {
    const _user3 = {
      public: true,
      firstName: 'Full3',
      lastName: 'Name3',
      displayName: 'Full3 Name3',
      email: 'user3@test.com',
      username: 'user3',
      password: 'M3@n.jsI$Aw3$0m4',
      provider: 'local',
    };
    const user3 = new User(_user3);
    user3
      .save()
      .then(function (user) {
        const message2 = new Message(_message);
        message2.created = sub(new Date(), { minutes: 11 });
        message2.userFrom = user._id;
        message2
          .save()
          .then(function () {
            message.created = sub(new Date(), { minutes: 10, seconds: 1 });
            message
              .save()
              .then(function () {
                messageUnreadJobHandler({}, function (err?: Error | null) {
                  if (err) return done(err);

                  // Agenda sets jobs in random order, figure out order here
                  let user3Order = 1;
                  let userFromOrder = 0;
                  if (
                    jobs[0].data.subject ===
                    _user3.displayName + ' wrote you from Trustroots'
                  ) {
                    user3Order = 0;
                    userFromOrder = 1;
                  }

                  expect(jobs.length).toBe(2);
                  expect(jobs[user3Order].data.subject).toBe(
                    _user3.displayName + ' wrote you from Trustroots',
                  );
                  expect(jobs[userFromOrder].data.subject).toBe(
                    _userFrom.displayName + ' wrote you from Trustroots',
                  );
                  expect(jobs[user3Order].data.to.address).toBe(_userTo.email);
                  expect(jobs[userFromOrder].data.to.address).toBe(
                    _userTo.email,
                  );
                  Message.find({})
                    .exec()
                    .then(function (messages) {
                      expect(messages.length).toBe(2);
                      expect(
                        required(required(messages[0]).notificationCount),
                      ).toBe(1);
                      expect(
                        required(required(messages[1]).notificationCount),
                      ).toBe(1);
                      done();
                    })
                    .catch(function (err) {
                      if (typeof done === 'function') return done(err);
                      throw err;
                    });
                });
              })
              .catch(function (err) {
                if (typeof done === 'function') return done(err);
                throw err;
              });
          })
          .catch(function (err) {
            if (typeof done === 'function') return done(err);
            throw err;
          });
      })
      .catch(err => done(err));
  });

  it('Ignore notification messages from removed users', function (done) {
    message.created = sub(new Date(), { minutes: 10, seconds: 1 });
    message
      .save()
      .then(function () {
        userFrom
          .deleteOne()
          .then(function () {
            messageUnreadJobHandler({}, function (err?: Error | null) {
              if (err) return done(err);

              expect(jobs.length).toBe(0);
              Message.find({})
                .exec()
                .then(function (messages) {
                  expect(
                    required(required(messages[0]).notificationCount),
                  ).toBe(1);
                  done();
                })
                .catch(function (err) {
                  if (typeof done === 'function') return done(err);
                  throw err;
                });
            });
          })
          .catch(function (err) {
            if (typeof done === 'function') return done(err);
            throw err;
          });
      })
      .catch(err => done(err));
  });

  for (const [member, role] of [
    ['sender', 'shadowban'],
    ['recipient', 'suspended'],
  ] as const) {
    it(`suppresses reminders when the ${member} has the ${role} role`, async function () {
      message.created = new Date(Date.now() - 601_000);
      await message.save();
      const restricted = member === 'sender' ? userFrom : userTo;
      restricted.roles = ['user', role];
      await restricted.save();
      const sendReminder = vi.spyOn(emailService, 'sendMessagesUnread');
      try {
        await new Promise<void>((resolve, reject) => {
          messageUnreadJobHandler({}, (err?: Error | null) =>
            err ? reject(err) : resolve(),
          );
        });
        expect(sendReminder).not.toHaveBeenCalled();
        expect(jobs.length).toBe(0);
        expect(
          required((await Message.findById(message._id))?.notificationCount),
        ).toBe(1);
      } finally {
        sendReminder.mockRestore();
      }
    });
  }

  it('skips reminders and digests for a privately read message even after unblocking', async () => {
    await Message.updateOne(
      { _id: message._id },
      {
        $set: {
          privatelyRead: true,
          created: sub(new Date(), { minutes: 15 }),
        },
      },
    );
    await new Promise<void>((resolve, reject) => {
      messageUnreadJobHandler({}, (err?: Error | null) =>
        err ? reject(err) : resolve(),
      );
    });
    expect(jobs).toHaveLength(0);
    await User.updateOne({ _id: userToId }, { messageEmailFrequency: 'daily' });
    await queueMessageDigests();
    expect(jobs).toHaveLength(0);
    expect(await Message.findById(message._id)).toMatchObject({
      read: false,
      notificationCount: 0,
    });
  });

  it('keeps the preview of a blocked conversation out of reminder emails', async () => {
    message.created = new Date(Date.now() - 601_000);
    await message.save();
    await User.updateOne({ _id: userToId }, { blocked: [userFromId] });
    await new Promise<void>((resolve, reject) => {
      messageUnreadJobHandler({}, (err?: Error | null) =>
        err ? reject(err) : resolve(),
      );
    });
    expect(jobs).toHaveLength(0);
    expect((await Message.findById(message._id))?.notificationCount).toBe(1);
  });

  it('includes only the official warning when a blocked administrator also sent an earlier personal message', async () => {
    await User.updateOne({ _id: userFromId }, { roles: ['user', 'admin'] });
    await User.updateOne({ _id: userToId }, { blocked: [userFromId] });
    // Simulate a delayed first run after both reminder windows have elapsed.
    const due =
      Date.now() -
      Math.max(
        ...config.limits.unreadMessageReminders.map(interval =>
          milliseconds(interval),
        ),
      ) -
      1000;
    message.created = new Date(due - 1000);
    message.content = 'Private welcome message';
    await message.save();
    await Message.create({
      ..._message,
      created: new Date(due - 500),
      content: 'Previously notified warning',
      officialScamWarning: true,
      notificationCount: 1,
    });
    await Message.create({
      ..._message,
      created: new Date(due),
      content: 'Official safety warning',
      officialScamWarning: true,
    });
    await new Promise<void>((resolve, reject) => {
      messageUnreadJobHandler({}, (err?: Error | null) =>
        err ? reject(err) : resolve(),
      );
    });
    expect(jobs).toHaveLength(1);
    expect(jobs[0].data.text).toContain('Official safety warning');
    expect(jobs[0].data.text).not.toContain('Private welcome message');
    expect(jobs[0].data.text).not.toContain('Previously notified warning');
    expect(jobs[0].data.text).not.toContain('2 unread messages');
  });

  it('rechecks member restrictions and recipient blocks at push delivery', async function () {
    await pushService.register(userToId, {
      endpoint: 'https://ntfy.sh/anonymous-restricted-test',
      publicKey:
        'BNPRQG83KHuc4ZkSKlmSKQWC3PQm2YD-yOiPdjFbQyB8VM6ZZSLD2caRpXad6G_2qXqb_WUz7V2T7w1KqAXbslQ',
      auth: 'abcdefghijklmnopqrstuv',
    });
    const sent = stubMethod(webPush, 'sendNotification');
    try {
      const { deliverMessagePush } =
        await import('../../../server/jobs/message-push.server.job.mts');
      const data = { messageId: String(message._id) };
      await User.updateOne(
        { _id: userFromId },
        { roles: ['user', 'shadowban'] },
      );
      const members = vi.spyOn(User, 'find');
      await deliverMessagePush(data);
      expect(members.mock.calls[0]).toEqual([
        { _id: { $in: [userFromId, userToId] } },
        'roles blocked',
      ]);
      members.mockRestore();
      await User.updateOne({ _id: userFromId }, { roles: ['user'] });
      await User.updateOne({ _id: userToId }, { roles: ['user', 'suspended'] });
      await deliverMessagePush(data);
      await User.updateOne(
        { _id: userToId },
        { roles: ['user'], blocked: [userFromId] },
      );
      await deliverMessagePush(data);
      await User.deleteOne({ _id: userToId });
      await deliverMessagePush(data);
      await User.deleteOne({ _id: userFromId });
      await deliverMessagePush(data);
      expect(sent).not.toHaveBeenCalled();
      expect(jobs.length).toBe(0);
    } finally {
      restoreMocks();
    }
  });

  it('Ignore notification messages from removed users but do not stop processing other notifications', function (done) {
    const message2 = new Message(_message);
    message2.created = sub(new Date(), { minutes: 11 });

    // Attach non-existing user to this message
    message2.userFrom = new mongoose.Types.ObjectId();
    message2
      .save()
      .then(function () {
        message.created = sub(new Date(), { minutes: 10, seconds: 1 });
        message
          .save()
          .then(function () {
            messageUnreadJobHandler({}, function (err?: Error | null) {
              if (err) return done(err);

              expect(jobs.length).toBe(1);
              expect(jobs[0].data.subject).toBe(
                _userFrom.displayName + ' wrote you from Trustroots',
              );
              expect(jobs[0].data.to.address).toBe(_userTo.email);
              Message.find({})
                .exec()
                .then(function (messages) {
                  expect(
                    required(required(messages[0]).notificationCount),
                  ).toBe(1);
                  expect(
                    required(required(messages[1]).notificationCount),
                  ).toBe(1);
                  done();
                })
                .catch(function (err) {
                  if (typeof done === 'function') return done(err);
                  throw err;
                });
            });
          })
          .catch(function (err) {
            if (typeof done === 'function') return done(err);
            throw err;
          });
      })
      .catch(err => done(err));
  });

  context('messages straddling the reminder cutoff', function () {
    beforeEach(function () {
      vi.useFakeTimers({ now: 1800000000000, toFake: ['Date'] });
    });

    afterEach(function () {
      restoreMocks();
    });

    function runJob(): Promise<void> {
      return new Promise((resolve, reject) => {
        messageUnreadJobHandler({}, error =>
          error ? reject(error) : resolve(),
        );
      });
    }

    it('waits for the newest pending message and sends the whole batch only once', async function () {
      message.created = sub(new Date(), { minutes: 11 });
      await message.save();
      const newer = await new Message({
        ..._message,
        created: sub(new Date(), { minutes: 6 }),
      }).save();

      await runJob();
      expect(jobs.length).toBe(0);
      expect(
        required((await Message.findById(message._id))?.notificationCount),
      ).toBe(0);

      vi.advanceTimersByTime(5 * 60 * 1000);
      await runJob();
      expect(jobs.length).toBe(1);
      for (const id of [message._id, newer._id]) {
        expect(required((await Message.findById(id))?.notificationCount)).toBe(
          1,
        );
      }

      vi.advanceTimersByTime(5 * 60 * 1000);
      await runJob();
      expect(jobs.length).toBe(1);
    });

    it('also groups staggered follow-up reminders', async function () {
      message.created = sub(new Date(), { hours: 25 });
      message.notificationCount = 1;
      await message.save();
      const newer = await new Message({
        ..._message,
        notificationCount: 1,
        created: sub(new Date(), { hours: 23, minutes: 59 }),
      }).save();

      await runJob();
      expect(jobs.length).toBe(0);
      vi.advanceTimersByTime(2 * 60 * 1000);
      await runJob();
      expect(jobs.length).toBe(1);
      for (const id of [message._id, newer._id]) {
        expect(required((await Message.findById(id))?.notificationCount)).toBe(
          2,
        );
      }
      await runJob();
      expect(jobs.length).toBe(1);
    });

    it('does not let read or already notified messages delay the first reminder', async function () {
      message.created = sub(new Date(), { minutes: 11 });
      await message.save();
      await Message.create([
        { ..._message, read: true, created: new Date() },
        { ..._message, notificationCount: 1, created: new Date() },
      ]);

      await runJob();
      expect(jobs.length).toBe(1);
      expect(
        required((await Message.findById(message._id))?.notificationCount),
      ).toBe(1);
    });

    it('does not let fresh messages in another conversation delay a reminder', async function () {
      message.created = sub(new Date(), { minutes: 11 });
      await message.save();
      await new Message({
        ..._message,
        userFrom: userToId,
        userTo: userFromId,
        created: new Date(),
      }).save();

      await runJob();
      expect(jobs.length).toBe(1);
      expect(jobs[0].data.to.address).toBe(_userTo.email);
    });
  });

  context('further notifications configured', function () {
    beforeEach(function () {
      // Keep the system clock fixed. Only Date is faked so the job's
      // asynchronous queue can still finish.
      vi.useFakeTimers({
        now: 1500000000000,
        toFake: ['Date'],
      });
    });

    // restore the original state
    afterEach(function () {
      restoreMocks();
    });

    it('Remind user again after a specified time.', function (done) {
      // update: message is created at the current time
      message.created = new Date();
      message
        .save()
        .then(function () {
          // wait for 10 minutes
          vi.advanceTimersByTime(milliseconds({ minutes: 10 }) + 1);

          messageUnreadJobHandler({}, function (err?: Error | null) {
            if (err) return done(err);

            // check that the first reminder is sent
            expect(jobs.length).toBe(1);

            // wait for 24 hours
            vi.advanceTimersByTime(milliseconds({ hours: 23, minutes: 50 }));

            messageUnreadJobHandler({}, function (err?: Error | null) {
              if (err) return done(err);

              // check that the second reminder is sent
              expect(jobs.length).toBe(2);

              return done();
            });
          });
        })
        .catch(err => done(err));
    });

    it('Send only one notification for replied threads.', function (done) {
      // send a message before in opposite direction
      const messageBefore = new Message({
        userFrom: _message.userTo, // opposite direction
        userTo: _message.userFrom,
        content: 'a message before',
        read: true,
        notificationCount: 0,
      });

      messageBefore
        .save()
        .then(function () {
          // wait a minute
          vi.advanceTimersByTime(milliseconds({ minutes: 1 }));

          // update: message is created at the current time
          message.created = new Date();
          message
            .save()
            .then(function () {
              // wait for 10 minutes
              vi.advanceTimersByTime(milliseconds({ minutes: 10 }) + 1);

              messageUnreadJobHandler({}, function (err?: Error | null) {
                if (err) return done(err);

                // check that the first reminder is sent
                expect(jobs.length).toBe(1);

                // wait for 24 hours
                vi.advanceTimersByTime(
                  milliseconds({ hours: 23, minutes: 50 }),
                );

                messageUnreadJobHandler({}, function (err?: Error | null) {
                  if (err) return done(err);

                  // check that the second reminder _is not_ sent
                  expect(jobs.length).toBe(1);

                  return done();
                });
              });
            })
            .catch(function (err) {
              if (typeof done === 'function') return done(err);
              throw err;
            });
        })
        .catch(err => done(err));
    });

    it('Send a further notification for unreplied threads.', function (done) {
      // send a message before in the same direction
      const messageBefore = new Message({
        userFrom: _message.userFrom,
        userTo: _message.userTo,
        content: 'a message before',
        read: true,
        notificationCount: 0,
      });

      messageBefore
        .save()
        .then(function () {
          // wait a minute
          vi.advanceTimersByTime(milliseconds({ minutes: 1 }));

          // update: message is created at the current time
          message.created = new Date();
          message
            .save()
            .then(function () {
              // wait for 10 minutes
              vi.advanceTimersByTime(milliseconds({ minutes: 10 }) + 1);

              messageUnreadJobHandler({}, function (err?: Error | null) {
                if (err) return done(err);

                // check that the first reminder is sent
                expect(jobs.length).toBe(1);

                // wait for 24 hours
                vi.advanceTimersByTime(
                  milliseconds({ hours: 23, minutes: 50 }),
                );

                messageUnreadJobHandler({}, function (err?: Error | null) {
                  if (err) return done(err);

                  // check that the second reminder _is_ sent
                  expect(jobs.length).toBe(2);

                  return done();
                });
              });
            })
            .catch(function (err) {
              if (typeof done === 'function') return done(err);
              throw err;
            });
        })
        .catch(err => done(err));
    });

    it('Let the further notification text be different from the first one.', function (done) {
      // update: message is created at the current time
      message.created = new Date();
      message
        .save()
        .then(function () {
          // wait for 10 minutes
          vi.advanceTimersByTime(milliseconds({ minutes: 10 }) + 1);

          messageUnreadJobHandler({}, function (err?: Error | null) {
            if (err) return done(err);

            // check that the first reminder is sent
            expect(jobs.length).toBe(1);
            // check the correctness of the content of the first reminder
            expect(jobs[0].data.subject).toBe(
              _userFrom.displayName + ' wrote you from Trustroots',
            );
            expect(jobs[0].data.to.address).toBe(_userTo.email);

            // wait for 24 hours
            vi.advanceTimersByTime(milliseconds({ hours: 23, minutes: 50 }));

            messageUnreadJobHandler({}, function (err?: Error | null) {
              if (err) return done(err);

              // check that the second reminder is sent
              expect(jobs.length).toBe(2);
              // check the correctness of the content of the second reminder
              expect(jobs[1].data.subject).toBe(
                _userFrom.displayName +
                  ' is still waiting for a reply on Trustroots',
              );
              expect(jobs[1].data.to.address).toBe(_userTo.email);

              return done();
            });
          });
        })
        .catch(err => done(err));
    });

    it("When we didn't send the first notification on time for some erroneous reason, send just one; not two of them at the same time.", function (done) {
      // update: message is created at the current time
      message.created = new Date();
      message
        .save()
        .then(function () {
          // wait for 24 hours
          vi.advanceTimersByTime(milliseconds({ hours: 24 }) + 1);

          messageUnreadJobHandler({}, function (err?: Error | null) {
            if (err) return done(err);

            // check that the first reminder is sent
            expect(jobs.length).toBe(1);
            expect(jobs[0].data.subject).toBe(
              _userFrom.displayName + ' wrote you from Trustroots',
            );

            return done();
          });
        })
        .catch(err => done(err));
    });

    it("Don't send further notification about very old messages.", function (done) {
      // update: message is created at the current time
      message.created = new Date();
      message
        .save()
        .then(function () {
          // wait for 10 minutes
          vi.advanceTimersByTime(milliseconds({ minutes: 10 }) + 1);

          messageUnreadJobHandler({}, function (err?: Error | null) {
            if (err) return done(err);

            // check that the first reminder is sent
            expect(jobs.length).toBe(1);

            // wait for 14 days
            vi.advanceTimersByTime(milliseconds({ days: 14 }));

            messageUnreadJobHandler({}, function (err?: Error | null) {
              if (err) return done(err);

              // check that the second reminder is not sent
              expect(jobs.length).toBe(1);

              return done();
            });
          });
        })
        .catch(err => done(err));
    });
  });

  describe('error handling branches', function () {
    afterEach(function () {
      restoreMocks();
    });

    it('limits delivery to five workers and waits for every delivery before updating counts', async function () {
      const notifications = Array.from({ length: 12 }, () => ({
        _id: { userTo: userToId, userFrom: userFromId },
        messages: [
          { id: message._id, content: 'Reminder', created: new Date() },
        ],
        notificationCount: 0,
      }));
      const aggregate = stubMethod(Message, 'aggregate').mockResolvedValue([]);
      aggregate.mockResolvedValueOnce(notifications);
      stubMethod(User, 'find').mockReturnValue({
        exec: async () => [userFrom, userTo],
      } as unknown as ReturnType<typeof User.find>);
      let active = 0;
      let maximum = 0;
      let completed = 0;
      stubMethod(emailService, 'sendMessagesUnread').mockImplementation(
        (_, __, ___, callback) => {
          active++;
          maximum = Math.max(maximum, active);
          setImmediate(() => {
            active--;
            completed++;
            callback(
              completed === 1 ? new Error('Delivery failed') : undefined,
            );
          });
        },
      );
      const update = stubMethod(Message, 'updateMany').mockImplementation(
        () => {
          expect(completed).toBe(12);
          expect(active).toBe(0);
          return Promise.resolve() as unknown as ReturnType<
            typeof Message.updateMany
          >;
        },
      );
      await new Promise<void>((resolve, reject) => {
        messageUnreadJobHandler({}, err => (err ? reject(err) : resolve()));
      });
      expect(maximum).toBe(5);
      expect(update.mock.calls.length).toBe(1);
    });

    it('logs the first queue error and completes after multiple task failures', function (done) {
      const queueLog = stubMethod(winston.Logger.prototype, 'log');
      const missingRecipientId = new mongoose.Types.ObjectId();

      stubMethod(Message, 'aggregate').mockResolvedValue([
        {
          _id: { userTo: missingRecipientId, userFrom: userFromId },
          messages: [
            { id: message._id, content: 'a message', created: new Date() },
          ],
          notificationCount: 0,
        },
        {
          _id: { userTo: userToId, userFrom: userFromId },
          messages: [
            { id: message._id, content: 'a message', created: new Date() },
          ],
          notificationCount: 0,
        },
      ]);
      const findUsers = stubMethod(User, 'find');
      findUsers.mockReturnValue({
        exec: () =>
          Promise.resolve([
            {
              _id: userFromId,
              email: _userFrom.email,
              displayName: _userFrom.displayName,
              roles: ['user'],
            },
            {
              _id: userToId,
              email: _userTo.email,
              displayName: _userTo.displayName,
              roles: ['user'],
            },
          ]),
      } as unknown as ReturnType<typeof findUsers>);
      const emailFailure = new Error('email failed');
      emailFailure.name = 'EmailDeliveryError';
      stubMethod(emailService, 'sendMessagesUnread').mockImplementation(
        (...args) => args[3](emailFailure),
      );
      stubMethod(Message, 'updateMany').mockResolvedValue(undefined);

      unreadJob({}, function (err?: Error | null) {
        if (err) return done(err);
        const queueErrorLog = queueLog.mock.calls
          .map(args => ({ args }))
          .find(
            call =>
              call.args[1] ===
              'Sending unread message notifications caused an error. #j38vax',
          );
        if (!queueErrorLog) {
          return done(
            new Error('Expected unread notification queue error log'),
          );
        }
        const loggedArgs = queueErrorLog.args as unknown as unknown[];
        const loggedError = (loggedArgs[2] as { error: { name: string } })
          .error;
        expect(loggedError.name).toBe('Error');
        done();
      });
    });

    it('continues when notifications have no message ids', function (done) {
      stubMethod(emailService, 'sendMessagesUnread').mockImplementation(
        (...args) => args[3](),
      );

      stubMethod(Message, 'aggregate').mockResolvedValue([
        {
          _id: { userTo: userToId, userFrom: userFromId },
          messages: [],
          notificationCount: 0,
        },
      ]);
      const findUsers = stubMethod(User, 'find');
      findUsers.mockReturnValue({
        exec: () =>
          Promise.resolve([
            {
              _id: userFromId,
              email: _userFrom.email,
              displayName: _userFrom.displayName,
              roles: ['user'],
            },
            {
              _id: userToId,
              email: _userTo.email,
              displayName: _userTo.displayName,
              roles: ['user'],
            },
          ]),
      } as unknown as ReturnType<typeof findUsers>);
      stubMethod(Message, 'updateMany').mockResolvedValue(undefined);

      unreadJob({}, function (err?: Error | null) {
        if (err) return done(err);
        done();
      });
    });

    it('fails when marking messages as notified errors', function (done) {
      message.created = sub(new Date(), { minutes: 10, seconds: 1 });
      message
        .save()
        .then(function () {
          stubMethod(Message, 'updateMany').mockRejectedValue(
            new Error('update failed'),
          );

          messageUnreadJobHandler({}, function (err?: Error | null) {
            if (!err) throw new Error('Expected update error');
            expect(err).toBeInstanceOf(Error);
            expect(err.message).toBe('update failed');
            done();
          });
        })
        .catch(err => done(err));
    });
  });

  describe('reminder details', function () {
    const queueErrorMessage =
      'Sending unread message notifications caused an error. #j38vax';

    function ageMessage(minutes = 11) {
      message.created = sub(new Date(), { minutes });
      return message.save();
    }
    function runJob(): Promise<void> {
      return new Promise<void>((resolve, reject) => {
        messageUnreadJobHandler({}, (error?: Error | null) =>
          error ? reject(error) : resolve(),
        );
      });
    }
    function logCalls(log: Mock, text: string) {
      return log.mock.calls
        .map(args => ({ args }))
        .filter(call => call.args[1] === text);
    }

    afterEach(function () {
      restoreMocks();
    });

    it('delivers an ordinary reminder for a legacy recipient with a null block list', async () => {
      await User.updateOne({ _id: userToId }, { blocked: null });
      await ageMessage();
      await runJob();
      expect(jobs).toHaveLength(1);
      expect(jobs[0].data.to.address).toBe(_userTo.email);
    });

    it('puts the unread message text into the reminder', async function () {
      message.content = 'Distinct reminder content';
      await ageMessage();
      await runJob();

      expect(jobs.length).toBe(1);
      expect((jobs[0].data as unknown as { text: string }).text).toContain(
        'Distinct reminder content',
      );
    });

    it('looks up only the members involved and fields needed to check and send reminders', async function () {
      const find = vi.spyOn(User, 'find');
      const log = stubMethod(winston.Logger.prototype, 'log');
      await ageMessage();
      await runJob();

      expect(find).toHaveBeenCalledTimes(1);
      const [filter, projection] = find.mock.calls[0] as unknown as [
        { _id: { $in: unknown[] } },
        string,
      ];
      expect(Object.keys(filter)).toEqual(['_id']);
      expect(filter._id.$in.map(String).sort()).toEqual(
        [String(userFromId), String(userToId)].sort(),
      );
      expect(projection).toBe(
        'email displayName username roles messageEmailFrequency blocked',
      );
      expect(logCalls(log, queueErrorMessage).length).toBe(0);
    });

    it('does no work when nothing is old enough to remind about', async function () {
      const find = vi.spyOn(User, 'find');
      const update = vi.spyOn(Message, 'updateMany');
      const log = stubMethod(winston.Logger.prototype, 'log');
      await ageMessage(9);
      await runJob();

      expect(find).not.toHaveBeenCalled();
      expect(update).not.toHaveBeenCalled();
      expect(log).not.toHaveBeenCalled();
      expect(jobs.length).toBe(0);
    });

    it('marks only the reminded messages as notified', async function () {
      await ageMessage();
      const reply = await new Message({
        userFrom: userToId,
        userTo: userFromId,
        content: 'A fresh reply',
        read: false,
        notificationCount: 0,
      }).save();
      await runJob();

      expect(
        required((await Message.findById(message._id))!.notificationCount),
      ).toBe(1);
      expect(
        required((await Message.findById(reply._id))!.notificationCount),
      ).toBe(0);
    });

    it('honours a digest preference set after reminder selection', async function () {
      await ageMessage();
      const find = User.find.bind(User);
      const selectedRecipients = stubMethod(User, 'find').mockImplementation(
        (...args) => {
          const query = find(...args);
          const exec = query.exec.bind(query);
          stubMethod(query, 'exec').mockImplementation(async () => {
            await User.updateOne(
              { _id: userToId },
              { $set: { messageEmailFrequency: 'daily' } },
            );
            return exec();
          });
          return query;
        },
      );

      await runJob();

      expect(selectedRecipients).toHaveBeenCalledTimes(1);
      expect(jobs.length).toBe(0);
      const saved = await Message.findById(message._id).orFail().exec();
      expect(required(saved.notificationCount)).toBe(0);
    });

    it('bounds the email preview and marks the full conversation notified', async function () {
      const aggregate = vi.spyOn(Message, 'aggregate');
      await ageMessage(60);
      const created = sub(new Date(), { minutes: 30 });
      await Message.create(
        Array.from({ length: 20 }, (_, index) => ({
          ..._message,
          created,
          content: `Recent preview ${index}`,
        })),
      );
      await runJob();

      const pipeline = required(aggregate.mock.calls.at(-1)![0]);
      expect(pipeline).toContainEqual({
        $match: {
          'recipient.messageEmailFrequency': {
            $nin: ['off', 'daily', 'weekly'],
          },
        },
      });
      expect(required(pipeline.at(-1))).toEqual({
        $lookup: {
          from: Message.collection.name,
          let: {
            recipient: '$_id.userTo',
            sender: '$_id.userFrom',
            latest: '$latestCreated',
          },
          pipeline: [
            {
              $match: {
                read: false,
                privatelyRead: { $ne: true },
                notificationCount: { $lte: 0 },
                $expr: {
                  $and: [
                    { $eq: ['$userTo', '$$recipient'] },
                    { $eq: ['$userFrom', '$$sender'] },
                    { $lte: ['$created', '$$latest'] },
                  ],
                },
              },
            },
            { $sort: { created: -1, _id: -1 } },
            { $limit: 20 },
            { $sort: { created: 1, _id: 1 } },
            {
              $project: {
                _id: 0,
                content: 1,
                created: 1,
                officialScamWarning: 1,
                notificationCount: 1,
                id: '$_id',
              },
            },
          ],
          as: 'messages',
        },
      });
      expect(jobs.length).toBe(1);
      expect(jobs[0].data.text).toContain('21 unread messages');
      expect(jobs[0].data.text).toContain('Recent preview 0');
      expect(jobs[0].data.text).not.toContain(_message.content);
      expect(
        await Message.countDocuments({
          userTo: userToId,
          userFrom: userFromId,
          notificationCount: 1,
        }),
      ).toBe(21);
    });

    it('logs why a reminder was skipped for a removed member', async function () {
      const log = stubMethod(winston.Logger.prototype, 'log');
      await ageMessage();
      await userFrom.deleteOne();
      await runJob();

      expect(jobs.length).toBe(0);
      const [entry] = logCalls(log, queueErrorMessage);
      required(entry);
      // Log redaction keeps only the error name, so a TypeError here would mean
      // the missing member was not caught by the explicit lookup check.
      expect(
        (entry.args[2] as unknown as { error: { name: string } }).error.name,
      ).toBe('Error');
    });

    it('warns when a notification carries no message ids and updates nothing', async function () {
      const log = stubMethod(winston.Logger.prototype, 'log');
      stubMethod(emailService, 'sendMessagesUnread').mockImplementation(
        (...args) => args[3](),
      );
      stubMethod(Message, 'aggregate').mockResolvedValue([
        {
          _id: { userTo: userToId, userFrom: userFromId },
          messages: [],
          notificationCount: 0,
        },
      ]);
      const update = stubMethod(Message, 'updateMany').mockResolvedValue(
        undefined,
      );
      await runJob();

      expect(update).not.toHaveBeenCalled();
      expect(
        logCalls(
          log,
          'No messages to set notified. This probably should not happen. #hg38vs',
        )[0].args[0],
      ).toBe('warn');
    });

    it('logs a failure to mark messages as notified', async function () {
      const log = stubMethod(winston.Logger.prototype, 'log');
      const failure = new Error('update failed');
      await ageMessage();
      stubMethod(Message, 'updateMany').mockRejectedValue(failure);

      await runJob().then(
        () => {
          throw new Error('Expected the job to fail');
        },
        error => expect(error).toBe(failure),
      );

      const [entry] = logCalls(
        log,
        'Error while marking messages as notified. #9ehvbn',
      );
      expect(required(entry).args[0]).toBe('error');
      expect(entry.args[2] as object).toHaveProperty('error');
    });

    it('sends the first reminder after the shortest configured delay whatever the config order', async function () {
      overrideProperty(config.limits, 'unreadMessageReminders', [
        { hours: 24 },
        { minutes: 10 },
      ]);
      await ageMessage();
      await runJob();

      expect(jobs.length).toBe(1);
      expect(
        required((await Message.findById(message._id))!.notificationCount),
      ).toBe(1);
    });

    it('still sends a further reminder for a message exactly at the too-late limit', async function () {
      vi.useFakeTimers({ now: 1500000000000, toFake: ['Date'] });
      const tooOld = sub(
        new Date(),
        config.limits.unreadMessageRemindersTooLate,
      );
      message.created = tooOld;
      message.notificationCount = 1;
      await message.save();
      await runJob();

      expect(jobs.length).toBe(1);
      expect(jobs[0].data.subject).toContain('is still waiting for a reply');
    });

    it('still queues the first email reminder after push delivery fails', async function () {
      const { deliverMessagePush } =
        await import('../../../server/jobs/message-push.server.job.mts');

      await pushService.register(userToId, {
        endpoint: 'https://ntfy.sh/anonymous-unavailable-distributor',
        publicKey:
          'BNPRQG83KHuc4ZkSKlmSKQWC3PQm2YD-yOiPdjFbQyB8VM6ZZSLD2caRpXad6G_2qXqb_WUz7V2T7w1KqAXbslQ',
        auth: 'abcdefghijklmnopqrstuv',
      });
      const sent = stubMethod(webPush, 'sendNotification').mockRejectedValue(
        new Error('push down'),
      );
      await deliverMessagePush({ messageId: String(message._id) });
      expect(sent).toHaveBeenCalledTimes(1);
      await ageMessage();
      await runJob();
      expect(jobs.length).toBe(1);
      expect(jobs[0].type).toBe('send email');
      expect(sent).toHaveBeenCalledTimes(1);
    });
  });

  afterEach(async function () {
    await User.deleteMany();
    await Message.deleteMany();
    await Registration.deleteMany();
  });
});
