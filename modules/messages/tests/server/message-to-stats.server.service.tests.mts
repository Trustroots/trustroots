import { expect, vi } from 'vitest';
import { stubMethod } from '../../../../testutils/server/mocks.mts';
import mongoose from 'mongoose';
import winston from 'winston';
import config from './../../../../config/config.mts';
import messageToStatsService from './../../server/services/message-to-stats.server.service.mts';
import * as utils from '../../../../testutils/server/data.server.testutil.mts';
import type {
  MessageDocument,
  MessageModel,
  MessageRecord,
  MessageStatsPoint,
  UserModel,
  UserModelDocument,
  UserRecord,
} from '../../../../testutils/server/model-contracts.mts';
/**
 * Module dependencies.
 */

const User = mongoose.model<UserRecord, UserModel>('User');
const Message = mongoose.model<MessageRecord, MessageModel>('Message');
type MessageStatsService = {
  process(
    message: MessageDocument,
    callback: (error: Error | null, value: MessageStatsPoint) => void,
  ): void;
  save(message: MessageDocument, callback: (error: Error | null) => void): void;
};
const statsService = messageToStatsService as unknown as MessageStatsService;
// for testing length of long or short messages
const longMessageMinimumLength = config.limits.longMessageMinimumLength;
/**
 * Unit tests
 */
describe('Message to stats server service Unit Tests:', function () {
  let user1: UserModelDocument;
  let user2: UserModelDocument;
  // here we create the users
  beforeEach(async function () {
    user1 = new User({
      firstName: 'Full',
      lastName: 'Name',
      displayName: 'Full Name',
      email: 'user1@test.com',
      username: 'username1',
      password: 'password123',
      provider: 'local',
    });
    user2 = new User({
      firstName: 'Full',
      lastName: 'Name',
      displayName: 'Full Name',
      email: 'user2@test.com',
      username: 'username2',
      password: 'password123',
      provider: 'local',
    });
    // save those users to mongoDB
    await user1.save();
    await user2.save();
  });
  afterEach(function () {
    vi.restoreAllMocks();
    return utils.clearDatabase();
  });
  describe('save', function () {
    it('does not log expected disabled influx errors', function (done) {
      const originalEnabled = config.influxdb.enabled;
      const originalNodeEnv = process.env.NODE_ENV;
      const log = stubMethod(winston.Logger.prototype, 'log');
      const service = statsService;
      config.influxdb.enabled = false;
      process.env.NODE_ENV = 'development';
      service.save(new Message(), function (err) {
        try {
          if (!err) throw new Error('Expected InfluxDB to be disabled');
          expect(err).toBeInstanceOf(Error);
          expect(err.message).toMatch(/InfluxDB disabled/);
          expect(log).not.toHaveBeenCalled();
          done();
        } catch (error) {
          done(error);
        } finally {
          config.influxdb.enabled = originalEnabled;
          process.env.NODE_ENV = originalNodeEnv;
        }
      });
    });
  });
  describe('process errors', function () {
    it('returns an error when the first message cannot be found', function (done) {
      const fakeQuery = {
        sort: () => ({
          exec: () => Promise.resolve(null),
        }),
      };
      stubMethod(Message, 'findOne').mockReturnValue(
        fakeQuery as unknown as ReturnType<typeof Message.findOne>,
      );
      const message = new Message({
        userFrom: user1._id,
        userTo: user2._id,
        content: 'orphan reply',
      });
      statsService.process(message, function (err) {
        if (!err)
          return done(new Error('Expected the missing first message to fail'));
        expect(err).toBeInstanceOf(Error);
        expect(err.message).toMatch(/first message not found/);
        done();
      });
    });
  });
  describe('Testing messageToStatsService.process(message)', function () {
    // here we create some example messages
    let message1to2: MessageDocument;
    let message2to1: MessageDocument;
    let shortMessage: MessageDocument;
    let longMessage: MessageDocument;
    beforeEach(async function () {
      // creating content for short & long message
      const shortMsgContent = '.'.repeat(longMessageMinimumLength - 1);
      const longMsgContent = '.'.repeat(longMessageMinimumLength);
      const delay = () => new Promise<void>(resolve => setTimeout(resolve, 2));
      // Preserve the sequential timestamps used by the original waterfall.
      await delay();
      message1to2 = new Message({
        userFrom: user1._id,
        userTo: user2._id,
        content: 'message content',
      });
      await delay();
      message2to1 = new Message({
        userFrom: user2._id,
        userTo: user1._id,
        content: 'message content',
      });
      await delay();
      shortMessage = new Message({
        userFrom: user1._id,
        userTo: user2._id,
        content: shortMsgContent,
      });
      await delay();
      longMessage = new Message({
        userFrom: user2._id,
        userTo: user1._id,
        content: longMsgContent,
      });
      for (const message of [
        message1to2,
        message2to1,
        shortMessage,
        longMessage,
      ]) {
        await message.save();
      }
    });
    it('[first reply] should give tag with key `position` and value `firstReply`', function (done) {
      statsService.process(message2to1, function (err, stat) {
        if (err) return done(err);
        try {
          expect(stat).toHaveProperty(['tags', 'position'], 'firstReply');
          return done();
        } catch (e) {
          return done(e);
        }
      });
    });
    it('[first reply] uses the earliest reply even when a later one is stored first', function (done) {
      const base = Date.now();
      Promise.resolve()
        .then(async () => {
          await Message.deleteMany({});
          const make = (
            from: UserModelDocument,
            to: UserModelDocument,
            at: number,
          ) =>
            new Message({
              userFrom: from._id,
              userTo: to._id,
              content: 'message content',
              created: new Date(base + at),
            });
          const first = make(user1, user2, 0);
          const earlyReply = make(user2, user1, 1000);
          const lateReply = make(user2, user1, 5000);
          // Stored latest-first, so natural order is not creation order.
          await lateReply.save();
          await earlyReply.save();
          await first.save();
          return earlyReply;
        })
        .then(earlyReply => {
          statsService.process(earlyReply, function (err, stat) {
            if (err) return done(err);
            try {
              expect(stat.tags.position).toBe('firstReply');
              expect(stat.values.timeToFirstReply!).toBe(1000);
              return done();
            } catch (e) {
              return done(e);
            }
          });
        }, done);
    });
    it('[short message] stat should contain tag "messageLengthType": "long"', function (done) {
      statsService.process(longMessage, function (err, stat) {
        if (err) return done(err);
        try {
          expect(stat).toHaveProperty(['tags', 'messageLengthType'], 'long');
          return done();
        } catch (err) {
          return done(err);
        }
      });
    });
  });
});
