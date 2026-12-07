import should from 'should';
import request from 'supertest';
import mongoose from 'mongoose';
import sinon from 'sinon';
import config from '../../../../config/config.mts';
import express from './../../../../config/lib/express.mts';
import agenda from './../../../../config/lib/agenda.mts';
import * as testutils from '../../../../testutils/server/server.testutil.mts';
import * as utils from '../../../../testutils/server/data.server.testutil.mts';
import errorService from '../../../core/server/services/error.server.service.mts';
import type {
  ContactDocument,
  ContactModel,
  ContactRecord,
  Credentials,
  TestAgent,
  TestExpressApp,
  UserDocument,
} from '../../../../testutils/server/model-contracts.mts';

const Contact = mongoose.model<ContactRecord, ContactModel>('Contact');
const Experience = mongoose.model('Experience');

/**
 * Globals
 */
let app: TestExpressApp;
let agent: TestAgent;
let credentials: Credentials;
let user1: UserDocument;
let user2: UserDocument;
let user3: UserDocument;
let user4: UserDocument;
let user1Id: UserDocument['_id'];
let user2Id: UserDocument['_id'];
let user3Id: UserDocument['_id'];
let user4Id: UserDocument['_id'];
let contact1: ContactDocument;
let contact2: ContactDocument;
let contact3: ContactDocument;
let contact1Id: ContactDocument['_id'];

/**
 * Contact routes tests
 */
describe('Contact CRUD tests', function () {
  const jobs = testutils.catchJobs<{
    subject: string;
    to: { address: string };
  }>();
  before(function (done) {
    (async () => {
      // Get application
      app = await express.init(mongoose.connection);
      agent = request.agent(app);
      done();
    })().catch(done);
  });
  beforeEach(async function () {
    // Create userFrom credentials
    credentials = {
      username: 'loremipsum',
      password: 'Password123!',
    };

    // Create a new user
    user1 = utils.createTestUser({
      firstName: 'Full1',
      lastName: 'Name1',
      displayName: 'Full1 Name1',
      email: 'test1@test.com',
      username: credentials.username,
      password: credentials.password,
      additionalProvidersData: {
        facebook: {
          id: '123',
        },
      },
    });

    // Create a new user
    user2 = utils.createTestUser({
      firstName: 'Full2',
      lastName: 'Name2',
      displayName: 'Full2 Name2',
      email: 'test2@test.com',
      username: credentials.username + '2',
      password: credentials.password,
    });

    // Create a new user
    user3 = utils.createTestUser({
      firstName: 'Full3',
      lastName: 'Name3',
      displayName: 'Full3 Name3',
      email: 'test3@test.com',
      username: credentials.username + '3',
      password: credentials.password,
    });

    // Create a new user
    user4 = utils.createTestUser({
      email: 'test4@test.com',
      username: credentials.username + '4',
      password: credentials.password,
    });

    // Set dates to the past to make sure contacts are storted in right order for tests
    const yesterday = new Date();
    yesterday.setDate(yesterday.getDate() - 1);
    const daybefore = new Date();
    daybefore.setDate(daybefore.getDate() - 2);

    // Contacts saved to DB
    contact1 = new Contact({
      created: new Date(),
      confirmed: false,
    });
    contact2 = new Contact({
      created: yesterday,
      confirmed: true,
    });
    contact3 = new Contact({
      created: daybefore,
      confirmed: true,
    });

    await utils.saveUserWithCachedPassword(user1);
    user1Id = user1._id;
    await utils.saveUserWithCachedPassword(user2);
    user2Id = user2._id;
    await utils.saveUserWithCachedPassword(user3);
    user3Id = user3._id;
    await utils.saveUserWithCachedPassword(user4);
    user4Id = user4._id;

    // Connection A: Users 1+2, unconfirmed
    contact1.userFrom = user2Id;
    contact1.userTo = user1Id;
    // Connection B: Users 2+3, confirmed
    contact2.userFrom = user2Id;
    contact2.userTo = user3Id;
    // Connection C: Users 1+3, confirmed
    contact3.userFrom = user1Id;
    contact3.userTo = user3Id;
    await contact1.save();
    contact1Id = contact1._id;
    await contact2.save();
    await contact3.save();
  });
  afterEach(utils.clearDatabase);
  it('should not be able to read contact list if not logged in', function (done) {
    agent
      .get('/api/contacts/' + user2Id)
      .expect(403)
      .end(function (contactsReadErr, contactsReadRes) {
        contactsReadRes.body.message.should.equal('Forbidden.');

        // Call the assertion callback
        return done(contactsReadErr);
      });
  });
  it('should not be able to read common contacts list if not logged in', function (done) {
    agent
      .get('/api/contacts/' + user2Id + '/common')
      .expect(403)
      .end(function (contactSaveErr, contactSaveRes) {
        contactSaveRes.body.message.should.equal('Forbidden.');

        // Call the assertion callback
        return done(contactSaveErr);
      });
  });
  context('logged in', function () {
    beforeEach(function (done) {
      agent
        .post('/api/auth/signin')
        .send(credentials) // = user 1
        .expect(200)
        .end(function (signinErr) {
          done(signinErr);
        });
    });
    it('shows mutual meetings to eligible viewers of either contact list', async function () {
      const relationship = mongoose.model('Relationship');
      const [firstMember, secondMember] = [user2Id, user3Id].map(String).sort();
      const pair = { firstMember, secondMember };
      await relationship.create({ ...pair, firstMet: true });
      async function badge(owner: UserDocument, peer: UserDocument) {
        const { body } = await agent
          .get('/api/contacts/' + owner._id)
          .expect(200);
        return body.find(
          (row: { user: { _id: string } }) => row.user._id === String(peer._id),
        )?.metInRealLife;
      }
      should(await badge(user2, user3)).equal(false);
      await relationship.updateOne(pair, { $set: { secondMet: true } });
      should(await badge(user2, user3)).equal(true);
      should(await badge(user3, user2)).equal(true);
      for (const [blocker, blocked] of [
        [user1, user2],
        [user2, user1],
      ]) {
        await blocker.updateOne({ $addToSet: { blocked: blocked._id } });
        should(await badge(user2, user3)).equal(false);
        should(await badge(user3, user2)).equal(false);
        await blocker.updateOne({ $pull: { blocked: blocked._id } });
      }
      await user2.updateOne({ $addToSet: { roles: 'shadowban' } });
      should(await badge(user2, user3)).equal(false);
      should(await badge(user3, user2)).equal(undefined);
      await user2.updateOne({ $pull: { roles: 'shadowban' } });
      await user1.updateOne({ $addToSet: { roles: 'shadowban' } });
      should(await badge(user2, user3)).equal(false);
    });
    it('should be able to get a contact by user id', function (done) {
      // Get the contact for User1 -> User2 : Contact1
      agent
        .get('/api/contact-by/' + user2Id)
        .expect(200)
        .end(function (contactByErr, contactByRes) {
          // Handle contact by error
          if (contactByErr) return done(contactByErr);
          const contact = contactByRes.body;
          contact._id.should.equal(contact1Id.toString());

          // Connection A: Users 1+2, un-confirmed
          contact!.confirmed!.should.equal(false);
          contact.created.should.not.be.empty();
          contact.userFrom.username.should.equal(user2.username);
          contact.userTo.username.should.equal(user1.username);

          // Call the assertion callback
          return done();
        });
    });
    it('should be able to read contact list and get correct fields for user', function (done) {
      // Get contacts from the other user
      agent
        .get('/api/contacts/' + user3Id)
        .expect(200)
        .end(function (contactsGetErr, contactsGetRes) {
          // Handle contact get error
          if (contactsGetErr) return done(contactsGetErr);

          // MongoDb returns these in random order as the query isn't sorted
          // figure out order here
          const user1Order =
            contactsGetRes.body[0].user.username === user1.username ? 0 : 1;

          // Set assertions
          contactsGetRes.body[user1Order].user._id.should.equal(
            user1._id.toString(),
          );
          contactsGetRes.body[user1Order].user.username.should.equal(
            user1.username,
          );
          contactsGetRes.body[user1Order].user.avatarSource.should.equal(
            user1.avatarSource,
          );
          contactsGetRes.body[user1Order].user.emailHash.should.equal(
            user1.emailHash,
          );
          contactsGetRes.body[user1Order].user.displayName.should.equal(
            user1.displayName,
          );
          contactsGetRes.body[user1Order].user.avatarUploaded.should.equal(
            user1.avatarUploaded,
          );
          contactsGetRes.body[user1Order].user.emailHash.should.equal(
            user1.emailHash,
          );
          contactsGetRes.body[user1Order].user.should.not.have.property(
            'additionalProvidersData',
          );

          // Call the assertion callback
          return done();
        });
    });
    it('should be able to read contact list of other users', function (done) {
      // Get contacts from the other user
      agent
        .get('/api/contacts/' + user3Id)
        .expect(200)
        .end(function (contactsGetErr, contactsGetRes) {
          // Handle contact get error
          if (contactsGetErr) return done(contactsGetErr);

          // Set assertions
          contactsGetRes.body.length.should.equal(2);

          // MongoDb returns these in random order as the query isn't sorted
          // figure out order here
          let connectionA = 0;
          let connectionB = 1;
          if (contactsGetRes.body[0].user.username === user1.username) {
            connectionA = 1;
            connectionB = 0;
          }

          // Connection B: Users 2+3, confirmed
          contactsGetRes.body[connectionA].confirmed.should.equal(true);
          contactsGetRes.body[connectionA].created.should.not.be.empty();
          contactsGetRes.body[connectionA].user.username.should.equal(
            user2.username,
          );
          contactsGetRes.body[connectionA].userFrom.should.equal(
            user2Id.toString(),
          );
          contactsGetRes.body[connectionA].userTo.should.equal(
            user3Id.toString(),
          );

          // Connection C: Users 1+3, confirmed
          contactsGetRes.body[connectionB].confirmed.should.equal(true);
          contactsGetRes.body[connectionB].created.should.not.be.empty();
          contactsGetRes.body[connectionB].user.username.should.equal(
            user1.username,
          );
          contactsGetRes.body[connectionB].userFrom.should.equal(
            user1Id.toString(),
          );
          contactsGetRes.body[connectionB].userTo.should.equal(
            user3Id.toString(),
          );

          // Call the assertion callback
          return done();
        });
    });
    it('should be able to read own contact list and see unconfirmed contacts', function (done) {
      Experience.create([
        {
          userFrom: user1Id,
          userTo: user3Id,
          public: true,
          interactions: { met: true, guest: false, host: false },
          recommend: 'unknown',
        },
        {
          userFrom: user3Id,
          userTo: user1Id,
          public: true,
          interactions: { met: true, guest: false, host: false },
          recommend: 'unknown',
        },
      ]).then(() => {
        // Get contacts from the other user
        agent
          .get('/api/contacts/' + user1Id)
          .expect(200)
          .end(function (contactsGetErr, contactsGetRes) {
            // Handle contact get error
            if (contactsGetErr) return done(contactsGetErr);

            // Set assertions
            contactsGetRes.body.length.should.equal(2);

            // MongoDb returns these in random order as the query isn't sorted
            // figure out order here
            let connectionA = 1;
            let connectionB = 0;
            if (contactsGetRes.body[0].user.username === user2.username) {
              connectionA = 0;
              connectionB = 1;
            }

            // Connection A: Users 1+2, un-confirmed
            contactsGetRes.body[connectionA].confirmed.should.equal(false);
            contactsGetRes.body[connectionA].created.should.not.be.empty();
            contactsGetRes.body[connectionA].user.username.should.equal(
              user2.username,
            );
            contactsGetRes.body[connectionA].userFrom.should.equal(
              user2Id.toString(),
            );
            contactsGetRes.body[connectionA].userTo.should.equal(
              user1Id.toString(),
            );

            // Connection C: Users 1+3, confirmed
            contactsGetRes.body[connectionB].confirmed.should.equal(true);
            contactsGetRes.body[connectionB].created.should.not.be.empty();
            contactsGetRes.body[connectionB].user.username.should.equal(
              user3.username,
            );
            contactsGetRes.body[connectionB].userFrom.should.equal(
              user1Id.toString(),
            );
            contactsGetRes.body[connectionB].userTo.should.equal(
              user3Id.toString(),
            );
            contactsGetRes.body[connectionB].metInRealLife.should.equal(true);
            contactsGetRes.body[connectionA].metInRealLife.should.equal(false);

            // Call the assertion callback
            return done();
          });
      }, done);
    });
    it('should be able to read my own common contacts list', function (done) {
      // Get contacts from the authenticated user
      agent
        .get('/api/contacts/' + user1Id + '/common')
        .expect(200)
        .end(function (contactsGetErr, contactsGetRes) {
          // Handle contact get error
          if (contactsGetErr) return done(contactsGetErr);

          // Set assertions
          contactsGetRes.body.length.should.equal(1);
          contactsGetRes.body[0].userFrom.should.equal(user1Id.toString());
          contactsGetRes.body[0].userTo.should.equal(user3Id.toString());
          contactsGetRes.body[0].user._id.should.equal(user3Id.toString());

          // Call the assertion callback
          return done();
        });
    });
    it('should be able to read common contacts list', function (done) {
      // Get contacts from the other user
      agent
        .get('/api/contacts/' + user2Id + '/common')
        .expect(200)
        .end(function (contactsGetErr, contactsGetRes) {
          // Handle contact get error
          if (contactsGetErr) return done(contactsGetErr);

          // Set assertions
          contactsGetRes.body.length.should.equal(1);
          contactsGetRes.body[0].userFrom.should.equal(user2Id.toString());
          contactsGetRes.body[0].userTo.should.equal(user3Id.toString());
          contactsGetRes.body[0].user._id.should.equal(user3Id.toString());

          // Call the assertion callback
          return done();
        });
    });
    it('should be able to create a new unconfirmed contact', function (done) {
      // Create a contact User1 -> User4
      agent
        .post('/api/contact')
        .send({
          friendUserId: user4Id,
        })
        .expect(200)
        .end(function (contactAddErr, contactAddRes) {
          // Handle contact add error
          if (contactAddErr) return done(contactAddErr);
          contactAddRes.body.message.should.equal(
            'An email was sent to your contact.',
          );

          // Jobs contains sent "confirm contact" email
          jobs.length.should.equal(1);
          jobs[0].data.subject.should.equal('Confirm contact');
          jobs[0].data.to.address.should.equal(user4.email);

          // Get the contact for User4 that we just created
          agent
            .get('/api/contact-by/' + user4Id)
            .expect(200)
            .end(function (contactByErr, contactByRes) {
              // Handle contact by error
              if (contactByErr) return done(contactByErr);
              const contact = contactByRes.body;

              // User4 should be an unconfirmed contact now
              should.exist(contact);
              contact!.confirmed!.should.equal(false);
              contact.created.should.not.be.empty();
              contact.userFrom.username.should.equal(user1.username);
              contact.userTo.username.should.equal(user4.username);

              // Call the assertion callback
              return done();
            });
        });
    });
    it('should not be able to create a duplicate contact', function (done) {
      // Try and create a contact User1 -> User2
      agent
        .post('/api/contact')
        .send({
          friendUserId: user2Id,
        })
        .expect(409)
        .end(function (contactAddErr) {
          // Handle contact add error
          if (contactAddErr) return done(contactAddErr);
          return done();
        });
    });
    it('should be able to confirm a contact', function (done) {
      // Confirm the un-confirmed Contact1 between User1 -> User2
      agent
        .put('/api/contact/' + contact1Id)
        .set('X-Trustroots-Request', '1')
        .expect(200)
        .end(function (contactConfirmErr, contactConfirmRes) {
          // Handle contact confirm error
          if (contactConfirmErr) return done(contactConfirmErr);
          const confirmedContact = contactConfirmRes.body;
          should.exist(confirmedContact);
          confirmedContact.confirmed.should.equal(true);
          confirmedContact.created.should.not.be.empty();
          confirmedContact.userFrom.username.should.equal(user2.username);
          confirmedContact.userTo.username.should.equal(user1.username);

          // Call the assertion callback
          return done();
        });
    });
    it('should be able to delete contact', function (done) {
      agent
        .delete('/api/contact/' + contact1Id)
        .set('X-Trustroots-Request', '1')
        .expect(200)
        .end(function (contactDelErr) {
          // Handle contact del error
          if (contactDelErr) return done(contactDelErr);

          // The contact should be gone now
          agent
            .get('/api/contact-by/' + user2Id)
            .expect(404)
            .end(function (contactByErr, contactByRes) {
              // Handle contact by error
              if (contactByErr) return done(contactByErr);
              contactByRes.body.message.should.equal('Not found.');

              // Call the assertion callback
              return done();
            });
        });
    });
    context('with email sending error', function () {
      type TestAgenda = typeof agenda;
      const agendaWithNow = agenda;
      let originalNow: TestAgenda['now'];
      beforeEach(function () {
        // Set the agenda.now() function to fail
        originalNow = agendaWithNow.now;
        agendaWithNow.now = function () {
          return Promise.reject<never>(new Error('fail!'));
        };
      });
      afterEach(function () {
        agendaWithNow.now = originalNow;
      });
      it('should fail to create contact', function (done) {
        // Try and create a contact User1 -> User4
        agent
          .post('/api/contact')
          .send({
            friendUserId: user4Id,
          })
          .expect(400)
          .end(function (contactAddErr, contactAddRes) {
            // Handle contact add error
            if (contactAddErr) return done(contactAddErr);
            contactAddRes.body.message.should.equal(
              errorService.getErrorMessageByKey('default'),
            );

            // No contact should have been created
            agent
              .get('/api/contact-by/' + user4Id)
              .expect(404)
              .end(done);
          });
      });
    });
  });
  it('refuses over-limit contact requests before storage or email delivery', async () => {
    const sender = request.agent(app);
    await sender
      .post('/api/auth/signin')
      .send({ username: user4.username, password: credentials.password })
      .expect(200);
    const sandbox = sinon.createSandbox();
    try {
      sandbox.useFakeTimers({ now: Date.now() + 60_000, toFake: ['Date'] });
      sandbox.stub(config.targetedRequestLimits, 'contactRequest').value({
        windowMs: 3_600_000,
        ipLimit: 0,
        identityLimit: 1,
      });
      await sender
        .post('/api/contact')
        .send({ friendUserId: user1Id })
        .expect(200);
      const sent = jobs.length;

      await sender
        .post('/api/contact')
        .send({ friendUserId: user2Id })
        .expect('Retry-After', /^[1-9]\d*$/)
        .expect(429);
      should.not.exist(
        await Contact.exists({ userFrom: user4Id, userTo: user2Id }),
      );
      jobs.length.should.equal(sent);
    } finally {
      sandbox.restore();
    }
  });

  it('does not allow an unrelated user to confirm or delete a contact by id', async () => {
    await agent
      .post('/api/auth/signin')
      .send({
        username: credentials.username + '3',
        password: credentials.password,
      })
      .expect(200);

    await agent
      .put('/api/contact/' + contact1Id)
      .set('X-Trustroots-Request', '1')
      .expect(404);
    await agent
      .delete('/api/contact/' + contact1Id)
      .set('X-Trustroots-Request', '1')
      .expect(404);

    const contact = await Contact.findById(contact1Id).exec();
    should.exist(contact);
    contact!.confirmed!.should.equal(false);
    contact!.userFrom.toString().should.equal(user2Id.toString());
    contact!.userTo.toString().should.equal(user1Id.toString());
  });
});
