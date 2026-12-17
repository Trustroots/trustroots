import { expect } from 'vitest';
import mongoose from 'mongoose';
import * as utils from '../../../../testutils/server/data.server.testutil.mts';
import type {
  MessageDocument,
  MessageModel,
  MessageRecord,
  MessageStatModel,
  MessageStatRecord,
  UserModel,
  UserModelDocument,
  UserRecord,
} from '../../../../testutils/server/model-contracts.mts';
/**
 * Module dependencies.
 */

const User = mongoose.model<UserRecord, UserModel>('User');
const Message = mongoose.model<MessageRecord, MessageModel>('Message');
const MessageStat = mongoose.model<MessageStatRecord, MessageStatModel>(
  'MessageStat',
);
/**
 * Globals
 */
let user0: UserModelDocument;
let user1: UserModelDocument;
let message: MessageDocument;
/**
 * Unit tests
 */
describe('MessageStats Model', function () {
  beforeEach(function (/* done */) {
    user0 = new User({
      firstName: 'Full',
      lastName: 'Name',
      displayName: 'Full Name',
      email: 'test1@test.com',
      username: 'username1',
      password: 'password123',
      provider: 'local',
    });
    user1 = new User({
      firstName: 'Full',
      lastName: 'Name',
      displayName: 'Full Name',
      email: 'test2@test.com',
      username: 'username2',
      password: 'password123',
      provider: 'local',
    });
    message = new Message({
      content: 'Message content',
      userFrom: user0._id,
      userTo: user1._id,
      read: false,
    });
  });
  afterEach(utils.clearDatabase);
  it('new MessageStat should have specific fields', function () {
    const messageStat = new MessageStat({
      firstMessageUserFrom: user0._id,
      firstMessageUserTo: user1._id,
      firstMessageCreated: message.created,
      firstMessageLength: message.content!.length,
    });
    expect(messageStat).toHaveProperty('_id');
    expect(messageStat).toHaveProperty('firstMessageUserFrom');
    expect(messageStat).toHaveProperty('firstMessageUserTo');
    expect(messageStat).toHaveProperty('firstMessageCreated');
    expect(messageStat).toHaveProperty('firstMessageLength');
    expect(messageStat).toHaveProperty('firstReplyCreated', null);
    expect(messageStat).toHaveProperty('firstReplyLength', null);
    expect(messageStat).toHaveProperty('timeToFirstReply', null);
  });
  // the expected fields:
  // firstMessageUserFrom: id of the first sender
  // firstMessageUserTo: id of the first receiver
  // firstMessageCreated: Date
  // firstMessageLength: number
  // firstReplyCreated: Date
  // firstReplyLength: number
  // timeToFirstReply: number
  // // messageCount: number (not now)
  it('should save without problems', function (done) {
    const messageStat = new MessageStat({
      firstMessageUserFrom: user0._id,
      firstMessageUserTo: user1._id,
      firstMessageCreated: message.created,
      firstMessageLength: message.content!.length,
    });
    messageStat
      .save()
      .then(() => {
        return done();
      })
      .catch(done);
  });
});
