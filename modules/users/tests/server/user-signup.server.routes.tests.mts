import { expect } from 'vitest';
import mongoose from 'mongoose';
import request from 'supertest';
import express from './../../../../config/lib/express.mts';
import * as testutils from '../../../../testutils/server/server.testutil.mts';
import * as dataUtils from '../../../../testutils/server/data.server.testutil.mts';
import type { CapturedJob } from '../../../../testutils/server/server.testutil.mts';
import type {
  UserModel,
  UserModelDocument,
  UserRecord,
} from '../../../../testutils/server/model-contracts.mts';

type UserDocument = UserModelDocument;
const User = mongoose.model<UserRecord, UserModel>('User');
/**
 * Globals
 */
let app: Awaited<ReturnType<typeof express.init>>;
let agent: ReturnType<typeof request.agent>;
let confirmedCredentials: {
  username: string;
  password: string;
};
let confirmedUser: UserDocument;
let _confirmedUser: Partial<UserRecord> &
  Pick<
    UserRecord,
    'firstName' | 'lastName' | 'email' | 'username' | 'password' | 'provider'
  >;
let unConfirmedCredentials: {
  username: string;
  password: string;
};
let unConfirmedUser: UserDocument;
let _unConfirmedUser: Partial<UserRecord> &
  Pick<
    UserRecord,
    'firstName' | 'lastName' | 'email' | 'username' | 'password' | 'provider'
  >;
interface EmailJobData {
  subject: string;
  text: string;
  to: {
    address: string;
  };
}
function emailJobData(job: CapturedJob): EmailJobData {
  const { data } = job;
  if (
    typeof data !== 'object' ||
    data === null ||
    !('subject' in data) ||
    typeof data.subject !== 'string' ||
    !('text' in data) ||
    typeof data.text !== 'string' ||
    !('to' in data) ||
    typeof data.to !== 'object' ||
    data.to === null ||
    !('address' in data.to) ||
    typeof data.to.address !== 'string'
  ) {
    throw new Error('Expected a captured email job');
  }
  return {
    subject: data.subject,
    text: data.text,
    to: { address: data.to.address },
  };
}
function assertPresent<T>(value: T | null | undefined): asserts value is T {
  expect(value).to.exist;
  if (value === null || value === undefined) {
    throw new Error('Expected a value to be present');
  }
}
function present<T>(value: T | null | undefined): T {
  assertPresent(value);
  return value;
}
/**
 * User routes tests
 */
describe('User signup and authentication CRUD tests', function () {
  const jobs = testutils.catchJobs();
  const emails = testutils.catchEmails();
  before(function (done) {
    (async () => {
      // Get application
      app = await express.init(mongoose.connection);
      agent = request.agent(app);
      done();
    })().catch(done);
  });
  // Create an user
  beforeEach(function (done) {
    // Create user credentials
    confirmedCredentials = {
      username: 'TRusername',
      password: 'TR-I$Aw3$0m4',
    };
    // Create a new user
    _confirmedUser = {
      public: true,
      firstName: 'Full',
      lastName: 'Name',
      displayName: 'Full Name',
      email: 'test@example.org',
      emailToken: 'initial email token',
      username: confirmedCredentials.username.toLowerCase(),
      password: confirmedCredentials.password,
      provider: 'local',
    };
    confirmedUser = new User(_confirmedUser);
    // Save a user to the test db
    confirmedUser
      .save()
      .then(() => done())
      .catch(done);
  });
  // Create an unconfirmed user
  beforeEach(function (done) {
    unConfirmedCredentials = {
      username: 'TRusernameunconfirmed',
      password: 'TR-I$Aw3$0m4',
    };
    _unConfirmedUser = {
      firstName: 'Full',
      lastName: 'Name',
      displayName: 'Full Name',
      email: 'unconfirmed-test@example.org',
      emailTemporary: 'unconfirmed-test@example.org',
      // unconfirmed users have this set
      emailToken: 'initial email token',
      username: unConfirmedCredentials.username.toLowerCase(),
      password: unConfirmedCredentials.password,
      provider: 'local',
      acquisitionStory: 'A fish told me...',
    };
    unConfirmedUser = new User(_unConfirmedUser);
    // Save a user to the test db
    unConfirmedUser
      .save()
      .then(() => done())
      .catch(done);
  });
  afterEach(dataUtils.clearDatabase);
  for (const ageConfirmed of [
    undefined,
    false,
    null,
    'true',
    1,
    [],
    {},
    ['true'],
  ]) {
    it(
      'rejects unconfirmed adult status: ' + JSON.stringify(ageConfirmed),
      async function () {
        const response = await agent
          .post('/api/auth/signup')
          .send({
            firstName: 'Amina',
            lastName: 'Vale',
            username: 'adultmember',
            email: 'adult-member@example.test',
            password: 'Password123!',
            ageConfirmed,
          })
          .expect(400);
        expect(present(response.body.message)).toBe(
          'You must confirm that you are 18 years old or older to sign up.',
        );
        expect(await User.findOne({ username: 'adultmember' })).not.to.exist;
        expect(emails).toHaveLength(0);
        expect(jobs.length).toBe(0);
      },
    );
  }

  it('explains underscore rejection without creating an account', async function () {
    const response = await agent
      .post('/api/auth/signup')
      .send({
        ageConfirmed: true,
        firstName: 'Amina',
        lastName: 'Vale',
        username: 'sample_member',
        email: 'sample-member@example.org',
        password: 'password123',
      })
      .expect(400);
    expect(present(response.body.message)).toBe(
      'Use 3–34 letters and numbers, including at least one letter.',
    );
    expect(
      await User.findOne({
        username: 'sample_member',
      }),
    ).not.to.exist;
  });
  for (const username of ['SampleMember', 'samplemember1']) {
    it('preserves signup support for ' + username, async function () {
      const response = await agent
        .post('/api/auth/signup')
        .send({
          ageConfirmed: true,
          firstName: 'Amina',
          lastName: 'Vale',
          username,
          email: 'sample-member@example.org',
          password: 'password123',
        })
        .expect(200);
      expect(present(response.body.username)).toBe(username.toLowerCase());
    });
  }
  it('allows signup without a surname and builds a clean display name', async function () {
    await agent
      .post('/api/auth/signup')
      .send({
        ageConfirmed: true,
        firstName: 'Amina',
        username: 'singlemember',
        email: 'single-member@example.test',
        password: 'Password123!',
      })
      .expect(200);
    const stored = await User.findOne({ username: 'singlemember' });
    assertPresent(stored);
    expect(stored.lastName).not.to.exist;
    expect(present(stored.displayName)).toBe('Amina');
  });
  it('allows an empty surname on signup', async function () {
    await agent
      .post('/api/auth/signup')
      .send({
        ageConfirmed: true,
        firstName: 'Amina',
        lastName: '',
        username: 'emptysurname',
        email: 'empty-surname@example.test',
        password: 'Password123!',
      })
      .expect(200);
    const stored = await User.findOne({ username: 'emptysurname' });
    assertPresent(stored);
    expect(present(stored.displayName)).toBe('Amina');
  });
  for (const [index, lastName] of [null, 42, {}, []].entries()) {
    it(
      'rejects a non-string surname on signup: ' + JSON.stringify(lastName),
      async function () {
        await agent
          .post('/api/auth/signup')
          .send({
            ageConfirmed: true,
            firstName: 'Amina',
            lastName,
            username: `invalidsurname${index}`,
            email: `invalid-surname-${index}@example.test`,
            password: 'Password123!',
          })
          .expect(400);
        expect(await User.findOne({ username: `invalidsurname${index}` })).not
          .to.exist;
        expect(emails).toHaveLength(0);
        expect(jobs.length).toBe(0);
      },
    );
  }
  for (const firstName of [undefined, '']) {
    it(
      'still requires a first name on signup: ' + String(firstName),
      async function () {
        const username =
          firstName === undefined ? 'missingfirstname' : 'emptyfirstname';
        const payload: Record<string, unknown> = {
          ageConfirmed: true,
          lastName: '',
          username,
          email:
            firstName === undefined
              ? 'missing-first-name@example.test'
              : 'empty-first-name@example.test',
          password: 'Password123!',
        };
        if (firstName !== undefined) payload.firstName = firstName;
        await agent.post('/api/auth/signup').send(payload).expect(400);
        expect(await User.findOne({ username })).not.to.exist;
        expect(emails).toHaveLength(0);
        expect(jobs.length).toBe(0);
      },
    );
  }
  it('initialises only the supported signup fields', async function () {
    const payload = {
      firstName: 'Sample',
      lastName: 'Member',
      username: 'payloadmember',
      password: 'ExamplePassword123!',
      email: 'payload-member@example.test',
      newsletter: true,
      acquisitionStory: 'A fictional invitation',
      locale: 'en',
      authVersion: 99,
      roles: ['admin'],
      avatarVersion: 'unexpected-avatar',
      avatarUploaded: true,
      blocked: ['000000000000000000000001'],
      additionalProvidersData: { github: { id: 'unexpected-provider' } },
      resetPasswordToken: 'unexpected-token',
    };
    const response = await agent
      .post('/api/auth/signup')
      .send({ ...payload, ageConfirmed: true })
      .expect(200);
    const stored = await User.findOne({ username: payload.username });
    assertPresent(stored);
    expect(present(stored.authVersion)).toBe(0);
    expect(present(stored.roles)).toEqual(['user']);
    expect(present(stored.newsletter)).toBe(true);
    expect(Object.hasOwn(stored.toObject(), 'ageConfirmed')).toBe(false);
    expect(Object.hasOwn(response.body, 'ageConfirmed')).toBe(false);
    expect(present(stored.locale)).toBe('en');
    expect(present(stored.acquisitionStory)).toBe(payload.acquisitionStory);
    expect(present(stored.avatarUploaded)).toBe(false);
    expect(present(stored.blocked)).toHaveLength(0);
    expect(stored.avatarVersion).not.to.exist;
    expect(stored.resetPasswordToken).not.to.exist;
    expect(stored.additionalProvidersData?.github).not.to.exist;
    expect(present(response.body.username)).toBe(payload.username);
  });
  it('rejects structured required fields and malformed signup preferences', async function () {
    const payload = {
      firstName: 'Sample',
      lastName: 'Member',
      username: 'typedmember',
      password: 'ExamplePassword123!',
      email: 'typed-member@example.test',
    };
    for (const field of [
      'firstName',
      'lastName',
      'username',
      'password',
      'email',
    ]) {
      const response = await agent
        .post('/api/auth/signup')
        .send({ ...payload, ageConfirmed: true, [field]: { value: null } })
        .expect(400);
      expect(present(response.body.message)).toBe(
        'Please provide required fields.',
      );
    }
    for (const field of ['locale', 'acquisitionStory', 'newsletter']) {
      const response = await agent
        .post('/api/auth/signup')
        .send({ ...payload, ageConfirmed: true, [field]: { value: null } })
        .expect(400);
      expect(present(response.body.message)).toBe(
        'Please provide valid signup preferences.',
      );
    }
    expect(await User.findOne({ username: payload.username })).not.to.exist;
  });

  for (const [hostingExperience, stayingExperience] of [
    ['none', 'few'],
    ['once', undefined],
    [undefined, 'many'],
    [undefined, undefined],
  ]) {
    it(`stores signup experience answers privately (${hostingExperience}, ${stayingExperience})`, async () => {
      const username = 'hospitalitymember';
      const response = await agent
        .post('/api/auth/signup')
        .send({
          ageConfirmed: true,
          firstName: 'Sample',
          username,
          password: 'ExamplePassword123!',
          email: 'hospitality-member@example.test',
          hostingExperience,
          stayingExperience,
        })
        .expect(200);

      const stored = await User.findOne({ username }).select(
        '+hostingExperience +stayingExperience',
      );
      assertPresent(stored);
      expect(stored.get('hostingExperience')).toBe(hostingExperience);
      expect(stored.get('stayingExperience')).toBe(stayingExperience);
      const projected = await User.findOne({ username });
      assertPresent(projected);
      expect(Object.hasOwn(projected.toObject(), 'hostingExperience')).toBe(
        false,
      );
      expect(Object.hasOwn(projected.toObject(), 'stayingExperience')).toBe(
        false,
      );
      expect(Object.hasOwn(response.body, 'hostingExperience')).toBe(false);
      expect(Object.hasOwn(response.body, 'stayingExperience')).toBe(false);
    });
  }

  for (const field of ['hostingExperience', 'stayingExperience']) {
    for (const answer of ['', 'invalid', null, false, 0, ['none']]) {
      it(`rejects invalid ${field} (${JSON.stringify(answer)})`, async () => {
        const username = 'invalidhospitality';
        const response = await agent
          .post('/api/auth/signup')
          .send({
            ageConfirmed: true,
            firstName: 'Sample',
            username,
            password: 'ExamplePassword123!',
            email: 'invalid-hospitality@example.test',
            [field]: answer,
          })
          .expect(400);

        expect(response.body.message).toBe(
          'Please provide valid signup preferences.',
        );
        expect(await User.findOne({ username })).not.to.exist;
      });
    }
  }
  it('should be able to register a new user', function (done) {
    _unConfirmedUser.username = 'RegisterNewUser';
    _unConfirmedUser.email = 'register-new-user@example.org';
    agent
      .post('/api/auth/signup')
      .send({
        ..._unConfirmedUser,
        ageConfirmed: true,
      })
      .expect(200)
      .end(function (signupErr, signupRes) {
        // Handle signup error
        if (signupErr) {
          return done(signupErr);
        }
        expect(present(signupRes.body.username)).toBe(
          _unConfirmedUser.username.toLowerCase(),
        );
        expect(present(signupRes.body.username)).not.toBe(
          _unConfirmedUser.username,
        );
        expect(present(signupRes.body.email)).toBe(_unConfirmedUser.email);
        expect(present(signupRes.body.emailTemporary)).toBe(
          _unConfirmedUser.email,
        );
        expect(present(signupRes.body.provider)).toBe('local');
        expect(present(signupRes.body.public)).toBe(false);
        expect(present(signupRes.body.created)).not.to.be.empty;
        expect(signupRes.body.acquisitionStory).not.to.exist;
        expect(signupRes.body.updated).not.to.exist;
        // Sensitive information should be not sent to the client
        expect(signupRes.body.emailToken).not.to.exist;
        expect(signupRes.body.password).not.to.exist;
        expect(signupRes.body.salt).not.to.exist;
        expect(signupRes.body.roles).not.to.exist;
        expect(jobs.length).toBe(1);
        expect(jobs[0].type).toBe('send email');
        expect(emailJobData(jobs[0]).subject).toBe('Confirm Email');
        expect(emailJobData(jobs[0]).to.address).toBe(_unConfirmedUser.email);
        User.findById(present(signupRes.body._id))
          .then((savedUser: UserDocument | null) => {
            assertPresent(savedUser);
            expect(present(savedUser.acquisitionStory)).toBe(
              _unConfirmedUser.acquisitionStory,
            );
            done();
          })
          .catch(done);
      });
  });
  it('should be able to register a new user but not inject additional roles', function (done) {
    _unConfirmedUser.username = 'RegisterNewUser';
    _unConfirmedUser.email = 'register-new-user@example.org';
    _unConfirmedUser.roles = ['user', 'admin'];
    agent
      .post('/api/auth/signup')
      .send({
        ..._unConfirmedUser,
        ageConfirmed: true,
      })
      .expect(200)
      .end(function (err, signupRes) {
        expect(err).not.to.exist;
        expect(signupRes.body.roles).not.to.exist;
        User.findById(present(signupRes.body._id))
          .then((userFindRes: UserDocument | null) => {
            assertPresent(userFindRes);
            expect(present(userFindRes.roles)).toBeInstanceOf(Array);
            expect(present(userFindRes.roles)).toHaveLength(1);
            expect(present(userFindRes.roles).indexOf('user')).toBe(0);
            done();
          })
          .catch(done);
      });
  });
  it('should be able to register a new user and confirm email with token and user should become public', function (done) {
    _unConfirmedUser.username = 'RegisterNewUser';
    _unConfirmedUser.email = 'register-new-user@example.org';
    agent
      .post('/api/auth/signup')
      .send({
        ..._unConfirmedUser,
        ageConfirmed: true,
      })
      .expect(200)
      .end(function (signupErr, signupRes) {
        // Handle signup error
        if (signupErr) {
          return done(signupErr);
        }
        expect(present(signupRes.body.public)).toBe(false);
        expect(signupRes.body.emailToken).not.to.exist;
        expect(signupRes.body.password).not.to.exist;
        expect(signupRes.body.salt).not.to.exist;
        expect(present(signupRes.body.emailTemporary)).toBe(
          _unConfirmedUser.email,
        );
        expect(jobs.length).toBe(1);
        expect(jobs[0].type).toBe('send email');
        expect(emailJobData(jobs[0]).subject).toBe('Confirm Email');
        expect(emailJobData(jobs[0]).to.address).toBe(_unConfirmedUser.email);
        User.findOne({
          username: _unConfirmedUser.username.toLowerCase(),
        })
          .then((userRes1: UserDocument | null) => {
            assertPresent(userRes1);
            expect(present(userRes1.public)).toBe(false);
            expect(userRes1.email).not.to.be.empty;
            expect(present(userRes1.emailToken)).not.to.be.empty;
            expect(present(userRes1.emailToken).startsWith('sha256:')).toBe(
              true,
            );
            const tokenMatch = emailJobData(jobs[0]).text.match(
              /\/confirm-email\/([a-f0-9]+)/,
            );
            if (!tokenMatch) throw new Error('Expected a confirmation token');
            const rawToken = tokenMatch[1];
            userRes1.emailToken = rawToken;
            // GET should give us redirect
            agent
              .get('/api/auth/confirm-email/' + userRes1.emailToken)
              .expect(302)
              .end(function (confirmEmailPostErr, confirmEmailGetRes) {
                if (confirmEmailPostErr) {
                  return done(confirmEmailPostErr);
                }
                expect(confirmEmailGetRes.text).toBe(
                  'Found. Redirecting to /confirm-email/' + userRes1.emailToken,
                );
                // POST does the actual job
                agent
                  .post('/api/auth/confirm-email/' + userRes1.emailToken)
                  .set('X-Trustroots-Request', '1')
                  .expect(200)
                  .end(function (confirmEmailPostErr, confirmEmailPostRes) {
                    if (confirmEmailPostErr) {
                      return done(confirmEmailPostErr);
                    }
                    expect(jobs.length).toBe(1);
                    expect(jobs[0].type).toBe('send email');
                    // User should now be public
                    expect(
                      present(confirmEmailPostRes.body.profileMadePublic),
                    ).toBe(true);
                    const responseUser = present(confirmEmailPostRes.body.user);
                    expect(present(responseUser.public)).toBe(true);
                    expect(present(responseUser.emailTemporary)).to.be.empty;
                    // Sensitive information should be not sent to the client
                    expect(responseUser.emailToken).not.to.exist;
                    expect(responseUser.password).not.to.exist;
                    expect(responseUser.salt).not.to.exist;
                    return done();
                  });
              });
          })
          .catch(done);
      });
  });
  it('should be able to register a new user and confirming email with wrong token should redirect error and yeld an error and user should not be public', function (done) {
    _unConfirmedUser.username = 'RegisterNewUser';
    _unConfirmedUser.email = 'register-new-user@example.org';
    agent
      .post('/api/auth/signup')
      .send({
        ..._unConfirmedUser,
        ageConfirmed: true,
      })
      .expect(200)
      .end(function (signupErr, signupRes) {
        // Handle signup error
        if (signupErr) {
          return done(signupErr);
        }
        expect(present(signupRes.body.public)).toBe(false);
        expect(signupRes.body.emailToken).not.to.exist;
        expect(signupRes.body.password).not.to.exist;
        expect(signupRes.body.salt).not.to.exist;
        expect(present(signupRes.body.emailTemporary)).toBe(
          _unConfirmedUser.email,
        );
        User.findOne({
          username: _unConfirmedUser.username.toLowerCase(),
        })
          .then((userRes1: UserDocument | null) => {
            assertPresent(userRes1);
            expect(present(userRes1.public)).toBe(false);
            expect(userRes1.email).not.to.be.empty;
            expect(present(userRes1.emailToken)).not.to.be.empty;
            // GET should give us redirect
            agent
              .get('/api/auth/confirm-email/WRONG_TOKEN')
              .expect(302)
              .end(function (confirmEmailPostErr, confirmEmailGetRes) {
                if (confirmEmailPostErr) {
                  return done(confirmEmailPostErr);
                }
                expect(confirmEmailGetRes.text).toBe(
                  'Found. Redirecting to /confirm-email-invalid',
                );
                // POST does the actual job
                agent
                  .post('/api/auth/confirm-email/WRONG_TOKEN')
                  .set('X-Trustroots-Request', '1')
                  .expect(400)
                  .end(function (confirmEmailPostErr, confirmEmailPostRes) {
                    if (confirmEmailPostErr) {
                      return done(confirmEmailPostErr);
                    }
                    expect(present(confirmEmailPostRes.body.message)).toBe(
                      'Email confirm token is invalid or has expired.',
                    );
                    return done();
                  });
              });
          })
          .catch(done);
      });
  });
  it('should reject signin with an unknown username', function (done) {
    agent
      .post('/api/auth/signin')
      .send({
        username: 'nobody-here',
        password: confirmedCredentials.password,
      })
      .expect(400)
      .end(function (signinErr, signinRes) {
        if (signinErr) {
          return done(signinErr);
        }
        expect(present(signinRes.body.message)).toBe(
          'Unknown user or invalid password',
        );
        done();
      });
  });
  it('should reject signin with an invalid password', function (done) {
    agent
      .post('/api/auth/signin')
      .send({
        username: confirmedCredentials.username,
        password: 'definitely-not-the-password',
      })
      .expect(400)
      .end(function (signinErr, signinRes) {
        if (signinErr) {
          return done(signinErr);
        }
        expect(present(signinRes.body.message)).toBe(
          'Unknown user or invalid password',
        );
        done();
      });
  });
  it('should not be able to login successfully if user has "suspended" role', function (done) {
    confirmedUser.roles = ['user', 'suspended'];
    confirmedUser
      .save()
      .then(() => {
        agent
          .post('/api/auth/signin')
          .send(confirmedCredentials)
          .expect(403)
          .end(function (signinErr, signinRes) {
            // Handle signin error
            if (signinErr) {
              return done(signinErr);
            }
            expect(present(signinRes.body.message)).toBe(
              'Your account has been suspended.',
            );
            return done();
          });
      })
      .catch(done);
  });
  it('should invalidate sessions of authenticated user with "suspended" role and return JSON for API requests with a wildcard Accept header', function (done) {
    agent
      .post('/api/auth/signin')
      .send(confirmedCredentials)
      .expect(200)
      .end(function (signinErr) {
        // Handle signin error
        if (signinErr) {
          return done(signinErr);
        }
        // Suspend user
        confirmedUser.roles = ['user', 'suspended'];
        confirmedUser
          .save()
          .then(() => {
            // Load some json from API, get 403 suspended error
            agent
              .get('/api/users/' + confirmedUser.username)
              .set('Accept', '*/*')
              .expect('Content-Type', /json/)
              .expect(403)
              .end(function (err, res) {
                // Handle error
                if (err) {
                  return done(err);
                }
                expect(present(res.body.message)).toBe(
                  'Your account has been suspended.',
                );
                // Load some json from API again,
                // get normal 403 forbidden error since session is now destroyed
                agent
                  .get('/api/users/' + confirmedUser.username)
                  .expect(403)
                  .end(function (err, res) {
                    // Handle error
                    if (err) {
                      return done(err);
                    }
                    expect(present(res.body.message)).toBe('Forbidden.');
                    return done();
                  });
              });
          })
          .catch(done);
      });
  });
  it('should invalidate sessions of authenticated user with "suspended" role and redirect text/html requests to the suspended page', function (done) {
    agent
      .post('/api/auth/signin')
      .send(confirmedCredentials)
      .expect(200)
      .end(function (signinErr) {
        // Handle signin error
        if (signinErr) {
          return done(signinErr);
        }
        // Suspend user
        confirmedUser.roles = ['user', 'suspended'];
        confirmedUser
          .save()
          .then(() => {
            // Load html page
            agent
              .get('/')
              .set('Accept', 'text/html')
              .expect(302)
              .expect('Location', '/suspended')
              .end(function (err) {
                // Handle error
                if (err) {
                  return done(err);
                }
                // Load some html again,
                // get normal 200 since session is now destroyed
                agent
                  .get('/')
                  .set('Accept', 'text/html')
                  .expect(200)
                  .end(function (err) {
                    // Handle error
                    if (err) {
                      return done(err);
                    }
                    return done();
                  });
              });
          })
          .catch(done);
      });
  });
  context('logged in as a confirmed user', function () {
    beforeEach(function (done) {
      agent
        .post('/api/auth/signin')
        .send(confirmedCredentials)
        .expect(200)
        .end(function (err, signinRes) {
          if (err) return done(err);
          // Sanity check they are confirmed
          expect(present(signinRes.body.public)).toBe(true);
          done();
        });
    });
    it('should not resend confirmation token', function (done) {
      agent
        .post('/api/auth/resend-confirmation')
        .set('X-Trustroots-Request', '1')
        .expect(400)
        .end(function (err, resendRes) {
          if (err) return done(err);
          expect(present(resendRes.body.message)).toBe('Already confirmed.');
          done();
        });
    });
    context('with changed email address', function () {
      beforeEach(function (done) {
        confirmedUser.emailTemporary = 'confirmed-test-changed@example.org';
        confirmedUser
          .save()
          .then(() => done())
          .catch(done);
      });
      it('should resend confirmation token for email change', function (done) {
        agent
          .post('/api/auth/resend-confirmation')
          .set('X-Trustroots-Request', '1')
          .expect(200)
          .end(function (err, resendRes) {
            if (err) return done(err);
            expect(present(resendRes.body.message)).toBe(
              'Sent confirmation email.',
            );
            expect(jobs.length).toBe(1);
            expect(jobs[0].type).toBe('send email');
            expect(emailJobData(jobs[0]).subject).toBe('Confirm email change');
            expect(emailJobData(jobs[0]).to.address).toBe(
              'confirmed-test-changed@example.org',
            );
            done();
          });
      });
    });
  });
  context('logged in as un-confirmed user', function () {
    beforeEach(function (done) {
      agent
        .post('/api/auth/signin')
        .send(unConfirmedCredentials)
        .expect(200)
        .end(function (err, signinRes) {
          if (err) return done(err);
          // Sanity check they are unconfirmed
          expect(present(signinRes.body.public)).toBe(false);
          done();
        });
    });
    it('should resend confirmation token', function (done) {
      agent
        .post('/api/auth/resend-confirmation')
        .set('X-Trustroots-Request', '1')
        .expect(200)
        .end(function (err, resendRes) {
          if (err) return done(err);
          expect(present(resendRes.body.message)).toBe(
            'Sent confirmation email.',
          );
          User.findOne(
            {
              username: _unConfirmedUser.username.toLowerCase(),
            },
            'emailToken',
          )
            .then((userRes: UserDocument | null) => {
              assertPresent(userRes);
              assertPresent(userRes.emailToken);
              // Make sure it has changed from the original value
              expect(userRes.emailToken).not.toBe(_unConfirmedUser.emailToken);
              expect(jobs.length).toBe(1);
              expect(jobs[0].type).toBe('send email');
              expect(emailJobData(jobs[0]).subject).toBe('Confirm Email');
              expect(emailJobData(jobs[0]).to.address).toBe(
                _unConfirmedUser.emailTemporary,
              );
              done();
            })
            .catch(done);
        });
    });
  });
});
