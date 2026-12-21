import { expect } from 'vitest';
import mongoose from 'mongoose';
import * as utils from '../../../../testutils/server/data.server.testutil.mts';
import type {
  ContactDocument,
  ContactModel,
  ContactRecord,
  UserModelDocument,
  UserModel,
  UserRecord,
} from '../../../../testutils/server/model-contracts.mts';
/**
 * Module dependencies.
 */

const User = mongoose.model<UserRecord, UserModel>('User');
const Contact = mongoose.model<ContactRecord, ContactModel>('Contact');

/**
 * Globals
 */
let user1: UserModelDocument;
let user2: UserModelDocument;
let user1Id: UserModelDocument['_id'];
let user2Id: UserModelDocument['_id'];
let contact: ContactDocument;

/**
 * Unit tests
 */
describe('Contact Model Unit Tests:', function () {
  beforeEach(function (done) {
    user1 = new User({
      firstName: 'Full',
      lastName: 'Name',
      displayName: 'Full Name',
      email: 'test1@test.com',
      username: 'username1',
      password: 'password123!',
      provider: 'local',
    });

    user2 = new User({
      firstName: 'Full',
      lastName: 'Name',
      displayName: 'Full Name',
      email: 'test2@test.com',
      username: 'username2',
      password: 'password123!',
      provider: 'local',
    });

    // Create users
    user1
      .save()
      .then(function () {
        user1Id = user1._id;
        return user2.save();
      })
      .then(function () {
        user2Id = user2._id;

        // Create connection between users
        contact = new Contact({
          userFrom: user1Id,
          userTo: user2Id,
          created: new Date(),
          confirmed: true,
        });

        done();
      })
      .catch(done);
  });

  afterEach(utils.clearDatabase);

  describe('Method Save', function () {
    it('should be able to save without problems', function (done) {
      contact.save().then(
        function () {
          done();
        },
        function (err) {
          expect(err).not.to.exist;
          done(err);
        },
      );
    });

    it('should be able to show an error when try to save without `userFrom`', function (done) {
      contact.set('userFrom', '');

      contact.save().then(
        function () {
          done(new Error('Expected save to fail'));
        },
        function (err) {
          expect(err).to.exist;
          done();
        },
      );
    });

    it('should be able to show an error when try to save without `userTo`', function (done) {
      contact.set('userTo', '');

      contact.save().then(
        function () {
          done(new Error('Expected save to fail'));
        },
        function (err) {
          expect(err).to.exist;
          done();
        },
      );
    });
  });
});
