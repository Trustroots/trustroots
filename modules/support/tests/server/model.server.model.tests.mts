import { expect } from 'vitest';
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
  beforeEach(function (done) {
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
    done();
  });
  after(utils.clearDatabase);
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
    it('should be able to save without problems', function (done) {
      support
        .save()
        .then(supportRes => {
          expect(supportRes.email!).toBe(_support.email);
          expect(supportRes.username!).toBe(_support.username);
          expect(supportRes.message).toBe(_support.message);
          expect(supportRes.userAgent!).toBe(_support.userAgent);
          expect(supportRes.reportMember!).toBe(_support.reportMember);
          expect(supportRes.category!).toBe('other');
          expect(supportRes.sent).to.exist;
          return done();
        })
        .catch(done);
    });
    it('should be able to save without problems without user id', function (done) {
      const supportWithoutUser = new SupportRequest(_support);
      supportWithoutUser
        .save()
        .then(supportRes => {
          expect(supportRes.user).not.to.exist;
          return done();
        })
        .catch(done);
    });
    it('should not be able to save without message', function (done) {
      delete _support.message;
      const supportWithoutMessage = new SupportRequest(_support);
      supportWithoutMessage
        .save()
        .then(
          () => {
            throw new Error('Expected the operation to reject');
          },
          err => {
            expect(err).to.exist;
            return done();
          },
        )
        .catch(done);
    });
    it('should be able to save without problems without any other fields than message', function (done) {
      const supportOnlyMessage = new SupportRequest({
        message: _support.message,
      });
      supportOnlyMessage
        .save()
        .then(supportRes => {
          expect(supportRes.sent).to.exist;
          expect(supportRes.message).toBe(_support.message);
          expect(supportRes.user).not.to.exist;
          expect(supportRes.username).not.to.exist;
          expect(supportRes.email).not.to.exist;
          expect(supportRes.reportUser).not.to.exist;
          expect(supportRes.userAgent).not.to.exist;
          return done();
        })
        .catch(done);
    });
  });
});
