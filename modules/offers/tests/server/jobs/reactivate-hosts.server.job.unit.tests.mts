import { expect } from 'vitest';
import type {
  OfferDocument,
  OfferModel,
  OfferRecord,
  UserModelDocument,
  UserModel,
  UserRecord,
} from '../../../../../testutils/server/model-contracts.mts';
/**
 * Unit tests for uncovered reactivate-hosts job error paths.
 */
import sinon from 'sinon';
import mongoose from 'mongoose';
import winston from 'winston';

import emailService from './../../../../core/server/services/email.server.service.mts';
import reactivateHostsJobHandler from './../../../server/jobs/reactivate-hosts.server.job.mts';
import * as testutils from '../../../../../testutils/server/server.testutil.mts';
import config from './../../../../../config/config.mts';
import { sub } from 'date-fns';

const User = mongoose.model<UserRecord, UserModel>('User');
const Offer = mongoose.model<OfferRecord, OfferModel>('Offer');

describe('Job: reactivate hosts unit tests', () => {
  const jobs = testutils.catchJobs();
  let user: UserModelDocument;
  let offerHost: OfferDocument;

  beforeEach(function (done) {
    user = new User({
      public: true,
      firstName: 'Full',
      lastName: 'Name',
      displayName: 'Full Name',
      email: 'reactivate-unit@test.com',
      username: 'reactivateunit',
      password: 'M3@n.jsI$Aw3$0m3',
      provider: 'local',
    });

    user
      .save()
      .then(function () {
        offerHost = new Offer({
          type: 'host',
          user: user._id,
          status: 'no',
          description: '<p>I can host! :)</p>',
          noOfferDescription: '<p>I cannot host... :(</p>',
          maxGuests: 1,
          updated: sub(new Date(), config.limits.timeToReactivateHosts),
          location: [52.498981209298776, 13.418329954147339],
          locationFuzzy: [52.50155039101136, 13.42255019882177],
        });

        offerHost.save().then(() => done(), done);
      })
      .catch(err => done(err));
  });

  afterEach(function (done) {
    sinon.restore();
    Offer.deleteMany()
      .exec()
      .then(function () {
        User.deleteMany()
          .exec()
          .then(() => done(), done);
      })
      .catch(err => done(err));
  });

  it('hands the reminder the contact details of the host', function (done) {
    const send = sinon
      .stub(emailService, 'sendReactivateHosts')
      .callsFake((_, cb) => cb());

    reactivateHostsJobHandler({}, function (err?: Error | null) {
      if (err) return done(err);
      expect(send.callCount).toBe(1);
      const recipient = send.firstCall.args[0] as unknown as {
        public: boolean;
        email: string;
        firstName: string;
        displayName: string;
        username?: string;
      };
      expect(recipient.public).toBe(true);
      expect(recipient.email).toBe('reactivate-unit@test.com');
      expect(recipient.firstName).toBe('Full');
      expect(recipient.displayName).toBe('Full Name');
      // Only the contact fields are loaded, not the whole member
      expect(recipient.username).toBeUndefined();
      done();
    });
  });

  it('skips members who have disabled hosting reminders', async function () {
    await User.updateOne(
      { _id: user._id },
      { $set: { hostingReminderEmails: false } },
    );
    const send = sinon.stub(emailService, 'sendReactivateHosts');
    await new Promise<void>((resolve, reject) => {
      reactivateHostsJobHandler({}, error =>
        error ? reject(error) : resolve(),
      );
    });
    sinon.assert.notCalled(send);
    expect(jobs.length).toBe(0);
  });

  it('finishes without logging when the reminders went out', function (done) {
    const log = sinon.stub(winston, 'log');
    sinon.stub(emailService, 'sendReactivateHosts').callsFake((_, cb) => cb());

    reactivateHostsJobHandler({}, function (err?: Error | null) {
      expect(err === undefined || err === null).toBe(true);
      expect(log.called).toBe(false);
      done();
    });
  });

  it('logs a failure before passing it to agenda', function (done) {
    const log = sinon.stub(winston, 'log');
    sinon
      .stub(emailService, 'sendReactivateHosts')
      .callsFake((_, cb) => cb(new Error('mail failed')));

    reactivateHostsJobHandler({}, function () {
      sinon.assert.calledOnce(log);
      sinon.assert.calledWithMatch(
        log,
        'error',
        'Failure in reactivate hosts background job.',
      );
      done();
    });
  });

  it('passes lookup errors to agenda', function (done) {
    sinon.stub(Offer, 'find').returns({
      populate: () => ({
        exec: () => Promise.reject(new Error('lookup failed')),
      }),
    } as unknown as ReturnType<typeof Offer.find>);

    reactivateHostsJobHandler({}, function (err?: Error | null) {
      if (!err) return done(new Error('Expected lookup failure'));
      expect(err.message).toBe('lookup failed');
      expect(jobs.length).toBe(0);
      done();
    });
  });

  it('passes email send errors to agenda', function (done) {
    sinon
      .stub(emailService, 'sendReactivateHosts')
      .callsFake((offerUser, cb) => cb(new Error('mail failed')));

    reactivateHostsJobHandler({}, function (err?: Error | null) {
      if (!err) return done(new Error('Expected email failure'));
      expect(err.message).toBe('mail failed');
      expect(jobs.length).toBe(0);
      done();
    });
  });

  it('stops after an update fails', function (done) {
    const send = sinon
      .stub(emailService, 'sendReactivateHosts')
      .callsFake((_, cb) => cb());
    sinon.stub(Offer, 'findByIdAndUpdate').rejects(new Error('update failed'));

    reactivateHostsJobHandler({}, function (err?: Error | null) {
      if (!err) return done(new Error('Expected update failure'));
      expect(err.message).toBe('update failed');
      expect(send.callCount).toBe(1);
      done();
    });
  });
});
