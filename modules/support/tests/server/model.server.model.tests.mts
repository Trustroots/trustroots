import { afterAll, beforeEach, describe, expect, it } from 'vitest';
/**
 * Module dependencies.
 */
import mongoose from 'mongoose';
import * as utils from '../../../../testutils/server/data.server.testutil.mts';
type SupportRequestRecord = {
  email?: string;
  username?: string;
  message: string;
  reportUser?: string;
  userAgent?: string;
  reportMember?: string;
  sent?: Date;
  user?: import('mongoose').Types.ObjectId;
  category?:
    | 'account'
    | 'reportMember'
    | 'reportBug'
    | 'volunteering'
    | 'other';
};
const User =
  mongoose.model<
    import('../../../../testutils/server/model-contracts.mts').UserRecord
  >('User');
const SupportRequest = mongoose.model<SupportRequestRecord>('SupportRequest');
/**
 * Globals
 */
let user: InstanceType<typeof User>;
let _support: Omit<SupportRequestRecord, 'message'> & {
  message?: string;
};
let support: InstanceType<typeof SupportRequest>;
/**
 * Unit tests
 */
describe('Support request Model Unit Tests:', function () {
  beforeEach(() => {
    user = new User({
      firstName: 'Joe',
      lastName: 'Doe',
      displayName: 'Joe Doe',
      email: 'test@test.com',
      username: 'joedoe',
      password: 'password123',
      provider: 'local',
    });
    _support = {
      email: 'joedoe@test.com',
      username: 'joedoe',
      message: 'Testing.',
      userAgent:
        'Mozilla/5.0 (X11; Linux x86_64; rv:10.0) Gecko/20100101 Firefox/10.0',
      reportMember: 'baduser',
    };
    support = new SupportRequest(_support);
    support.user = user._id;
  });
  afterAll(utils.clearDatabase);
  describe('Method Save', function () {
    for (const category of [
      'account',
      'reportMember',
      'reportBug',
      'volunteering',
      'other',
    ]) {
      it(`retains the ${category} category`, async function () {
        const saved = await new SupportRequest({
          ..._support,
          category,
        }).save();
        expect(saved.category!).toBe(category);
      });
    }
    it('rejects unsupported categories', function () {
      const invalid = new SupportRequest({ ..._support, category: 'unknown' });
      expect(invalid.validateSync()?.errors?.category).to.exist;
    });
    it('should be able to save without problems', async () => {
      const saved = await support.save();
      expect(saved.email!).toBe(_support.email);
      expect(saved.username!).toBe(_support.username);
      expect(saved.message).toBe(_support.message);
      expect(saved.userAgent!).toBe(_support.userAgent);
      expect(saved.reportMember!).toBe(_support.reportMember);
      expect(saved.category!).toBe('other');
      expect(saved.sent).to.exist;
    });
    it('should be able to save without problems without user id', async () => {
      const saved = await new SupportRequest(_support).save();
      expect(saved.user).not.to.exist;
    });
    it('should not be able to save without message', async () => {
      delete _support.message;
      const supportWithoutMessage = new SupportRequest(_support);
      await expect(supportWithoutMessage.save()).rejects.toHaveProperty(
        'errors.message.kind',
        'required',
      );
    });
    it('should be able to save without problems without any other fields than message', async () => {
      const saved = await new SupportRequest({
        message: _support.message,
      }).save();
      expect(saved.sent).to.exist;
      expect(saved.message).toBe(_support.message);
      expect(saved.user).not.to.exist;
      expect(saved.username).not.to.exist;
      expect(saved.email).not.to.exist;
      expect(saved.reportUser).not.to.exist;
      expect(saved.userAgent).not.to.exist;
    });
  });
});
