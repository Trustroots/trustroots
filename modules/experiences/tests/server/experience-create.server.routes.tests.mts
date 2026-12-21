import { expect, vi } from 'vitest';
import { restoreMocks } from '../../../../testutils/server/mocks.mts';
import type {
  ExperienceModel,
  ExperienceRecord,
  TestAgent,
  TestExpressApp,
  UserDocument,
} from '../../../../testutils/server/model-contracts.mts';
import request from 'supertest';
import mongoose from 'mongoose';
import { faker } from '@faker-js/faker';
import * as testutils from '../../../../testutils/server/server.testutil.mts';
import * as utils from '../../../../testutils/server/data.server.testutil.mts';
import express from './../../../../config/lib/express.mts';
import config from './../../../../config/config.mts';
const Experience = mongoose.model<ExperienceRecord, ExperienceModel>(
  'Experience',
);
describe('Create an experience', () => {
  let app: TestExpressApp;
  let agent: TestAgent;
  before(async function () {
    app = await express.init(mongoose.connection);
    agent = request.agent(app);
  });
  // user can leave an experience to anyone
  //  - types of interaction
  //  - recommend
  //  - from whom
  //  - to whom
  // POST /experiences
  // experience can't be modified or removed
  // email notification will be sent to the receiver of the experience
  // the receiver has some time to give an experience, too.
  // after this time the only accepted answers are yes/ignore.
  // after the given time or after both left experience, both experiences become public

  // we'll catch email notifications (push delivery is retired)
  interface ExperienceEmailJobData {
    subject: string;
    to: { address: string };
    text: string;
    html: string;
  }
  const jobs = testutils.catchJobs<ExperienceEmailJobData>();
  let realNow: number;
  let user1: UserDocument;
  let user2: UserDocument;
  const _usersPublic = utils.generateUsersWithSharedPassword(2, {
    public: true,
  });
  const _usersNonpublic = utils.generateUsersWithSharedPassword(1, {
    public: false,
    username: 'nonpublic',
    email: 'nonpublic@example.com',
  });
  const _users = [..._usersPublic, ..._usersNonpublic];
  beforeEach(() => {
    realNow = Date.now();
    vi.useFakeTimers({
      // MongoDB uses real time to expire authentication sessions.
      now: realNow,
      toFake: ['Date'],
    });
  });
  afterEach(() => {
    restoreMocks();
  });
  beforeEach(async () => {
    [user1, user2] = await utils.saveUsersWithCachedPasswords(_users);
  });
  afterEach(utils.clearDatabase);
  context('logged in', () => {
    // Sign in and sign out
    beforeEach(function () {
      return utils.signIn.call(this, _users[0], agent);
    });
    afterEach(function () {
      return utils.signOut.call(this, agent);
    });
    context('valid request', () => {
      context('every experience', () => {
        it('respond with 201 Created and the new experience in body', async () => {
          const feedbackPublic = 'they were very nice and good at cooking';
          const { body } = await agent
            .post('/api/experiences')
            .send({
              userTo: user2._id,
              interactions: {
                met: true,
                guest: true,
                host: true,
              },
              recommend: 'yes',
              feedbackPublic,
            })
            .expect(201);
          expect(body).toMatchObject({
            public: false,
            userFrom: user1._id.toString(),
            userTo: user2._id.toString(),
            created: new Date().toISOString(),
            interactions: {
              met: true,
              guest: true,
              host: true,
            },
            feedbackPublic,
            recommend: 'yes',
            response: null,
            _id: /^[0-9a-f]{24}$/,
          });
        });
        it('save experience to database', async () => {
          // before, experience shouldn't be found in the database
          const beforeExperiences = await Experience.find({
            userFrom: user1._id,
            userTo: user2._id,
          }).exec();
          expect(beforeExperiences).toHaveLength(0);

          // send request
          await agent
            .post('/api/experiences')
            .send({
              userTo: user2._id,
              interactions: {
                met: true,
                guest: true,
                host: true,
              },
              recommend: 'yes',
            })
            .expect(201);

          // after, experience should be found in the database
          const afterExperiences = await Experience.find({
            userFrom: user1._id,
            userTo: user2._id,
          }).exec();
          expect(afterExperiences).toHaveLength(1);
          expect(afterExperiences[0]).toMatchObject({
            userFrom: user1._id,
            userTo: user2._id,
            interactions: {
              met: true,
              guest: true,
              host: true,
            },
          });
        });
        it('[duplicate experience (the same (from, to) combination)] 409 Conflict', async () => {
          // send the first request and expect 201 Created
          await agent
            .post('/api/experiences')
            .send({
              userTo: user2._id,
              interactions: {
                met: true,
                guest: true,
                host: true,
              },
              recommend: 'yes',
            })
            .expect(201);

          // send the second request and expect 409 Conflict
          await agent
            .post('/api/experiences')
            .send({
              userTo: user2._id,
              interactions: {
                met: false,
                guest: true,
                host: false,
              },
              recommend: 'no',
            })
            .expect(409);
        });
        it('[creating an experience for self] 400', async () => {
          const { body } = await agent
            .post('/api/experiences')
            .send({
              userTo: user1._id,
              // the same user as logged in user
              interactions: {
                met: false,
                guest: true,
                host: false,
              },
              recommend: 'no',
            })
            .expect(400);
          expect(body).toMatchObject({
            message: 'Bad request.',
            details: {
              userTo: 'self',
            },
          });
        });
        it('[creating an experience for nonexistent user] 404', async () => {
          const { body } = await agent
            .post('/api/experiences')
            .send({
              userTo: '0'.repeat(24),
              // nonexistent user id
              interactions: {
                met: false,
                guest: true,
                host: false,
              },
              recommend: 'no',
            })
            .expect(404);
          expect(body).toMatchObject({
            message: 'Not found.',
            details: {
              userTo: 'not found',
            },
          });
        });
      });
      context('initial experience', () => {
        it('the experience is saved as private', async () => {
          // send request
          const { body } = await agent
            .post('/api/experiences')
            .send({
              userTo: user2._id,
              interactions: {
                met: true,
                guest: true,
                host: true,
              },
              recommend: 'yes',
            })
            .expect(201);
          expect(body).toHaveProperty('public', false);

          // after, experience should be found in the database
          const experience = await Experience.findOne({
            userFrom: user1._id,
            userTo: user2._id,
          }).exec();
          expect(experience).toHaveProperty('public', false);
        });
        it('send email notification to target user', async () => {
          expect(jobs.length).toBe(0);
          await agent
            .post('/api/experiences')
            .send({
              userTo: user2._id,
              interactions: {
                met: true,
                guest: true,
                host: true,
              },
              recommend: 'yes',
            })
            .expect(201);
          const emailJobs = jobs.filter(job => job.type === 'send email');
          expect(emailJobs.length).toBe(1);
          const [job] = emailJobs;
          expect(job.data.subject).toBe(
            `${user1.displayName} shared their experience with you`,
          );
          expect(job.data.to.address).toBe(user2.email);
          expect(job.data.text).toContain(
            `/profile/${user1.username}/experiences/new`,
          );
          expect(job.data.html).toContain(
            `/profile/${user1.username}/experiences/new`,
          );
          expect(job.data.text).toContain(
            `${config.limits.timeToReplyExperience.days} days`,
          );
          expect(job.data.html).toContain(
            `${config.limits.timeToReplyExperience.days} days`,
          );
        });
        it('does not enqueue a push notification', async () => {
          await agent
            .post('/api/experiences')
            .send({
              userTo: user2._id,
              interactions: {
                met: true,
                guest: true,
                host: true,
              },
              recommend: 'yes',
            })
            .expect(201);

          // Future push: assert delivery job again when experience pushes return
          const pushJobs = jobs.filter(job => job.type === 'send push message');
          expect(pushJobs.length).toBe(0);
        });
      });
      context('reply experience', () => {
        it('set both experiences as public', async () => {
          // first create a non-public experience in the opposite direction
          const experience = new Experience({
            userFrom: user2._id,
            userTo: user1._id,
            met: true,
            recommend: 'no',
            public: false,
          });
          await experience.save();

          // create the opposite direction experience
          const { body } = await agent
            .post('/api/experiences')
            .send({
              userTo: user2._id,
              interactions: {
                met: true,
                guest: true,
                host: true,
              },
              recommend: 'yes',
            })
            .expect(201);
          expect(body).toHaveProperty('public', true);

          // after, both experiences should be found in the database and public
          const experience2To1 = await Experience.findOne({
            userFrom: user2._id,
            userTo: user1._id,
          }).exec();
          expect(experience2To1).toHaveProperty('public', true);
          const experience1To2 = await Experience.findOne({
            userFrom: user1._id,
            userTo: user2._id,
          }).exec();
          expect(experience1To2).toHaveProperty('public', true);
        });
        it('only positive recommendation is allowed when opposite-direction public experience exists', async () => {
          // first create a public experience in the opposite direction
          const experience = new Experience({
            userFrom: user2._id,
            userTo: user1._id,
            met: true,
            recommend: 'no',
            public: true,
          });
          await experience.save();

          // create a response experience with recommend: 'no'
          // should fail
          const { body } = await agent
            .post('/api/experiences')
            .send({
              userTo: user2._id,
              interactions: {
                met: true,
                guest: true,
                host: true,
              },
              recommend: 'no',
            })
            .expect(400);
          expect(body).toMatchObject({
            message: 'Bad request.',
            details: {
              recommend: "'yes' expected - response to public",
            },
          });

          // create a response experience with recommend: 'yes'
          // should succeed
          await agent
            .post('/api/experiences')
            .send({
              userTo: user2._id,
              interactions: {
                met: true,
                guest: true,
                host: true,
              },
              recommend: 'yes',
            })
            .expect(201);
        });
        it('send email notification about the received experience', async () => {
          expect(jobs.length).toBe(0);

          // First, create an experience in the opposite direction
          const experience = new Experience({
            userFrom: user2._id,
            userTo: user1._id,
            met: true,
            recommend: 'no',
          });
          await experience.save();

          // Then respond to that experience
          const { body: experienceResponse } = await agent
            .post('/api/experiences')
            .send({
              userTo: user2._id,
              interactions: {
                met: true,
                guest: true,
                host: true,
              },
              recommend: 'yes',
            })
            .expect(201);
          const emailJobs = jobs.filter(job => job.type === 'send email');
          expect(emailJobs.length).toBe(1);
          const [job] = emailJobs;
          expect(job.data.subject).toBe(
            `${user1.displayName} shared also their experience with you`,
          );
          expect(job.data.to.address).toBe(user2.email);
          expect(job.data.text).toContain(
            `/profile/${user2.username}/experiences#${experienceResponse._id}`,
          );
          expect(job.data.html).toContain(
            `/profile/${user2.username}/experiences?utm_source=transactional-email&amp;utm_medium=email&amp;utm_campaign=experience-notification-second&amp;utm_content=see-experiences#${experienceResponse._id}`,
          );
        });
        it('does not enqueue a push notification', async () => {
          expect(jobs.length).toBe(0);

          // First, create an experience in the opposite direction
          const experience = new Experience({
            userFrom: user2._id,
            userTo: user1._id,
            interaction: {
              met: true,
            },
            recommend: 'no',
          });
          await experience.save();

          // Then respond to that experience
          await agent
            .post('/api/experiences')
            .send({
              userTo: user2._id,
              interactions: {
                met: true,
                guest: true,
                host: true,
              },
              recommend: 'yes',
            })
            .expect(201);

          // Future push: assert delivery job again when experience pushes return
          const pushJobs = jobs.filter(job => job.type === 'send push message');
          expect(pushJobs.length).toBe(0);
        });
      });
    });
    context('invalid request', () => {
      it('[invalid value in interaction types] 400', async () => {
        const { body } = await agent
          .post('/api/experiences')
          .send({
            userTo: user2._id,
            interactions: {
              met: 'met',
              guest: false,
            },
            recommend: 'unknown',
          })
          .expect(400);
        expect(body).toMatchObject({
          message: 'Bad request.',
          details: {
            interactions: {
              met: 'boolean expected',
            },
          },
        });
      });
      it('[invalid recommendation] 400', async () => {
        const { body } = await agent
          .post('/api/experiences')
          .send({
            userTo: user2._id,
            interactions: {
              met: true,
              guest: false,
            },
            recommend: 'invalid',
          })
          .expect(400);
        expect(body).toMatchObject({
          message: 'Bad request.',
          details: {
            recommend: "one of 'yes', 'no', 'unknown' expected",
          },
        });
      });
      it('keeps authentication when MongoDB removes sessions expired by real time', async () => {
        const db = mongoose.connection.db;
        if (!db) throw new Error('Expected the test database connection');
        await db
          .collection(config.sessionCollection)
          .deleteMany({ expires: { $lte: new Date(realNow) } });
        await agent
          .post('/api/experiences')
          .send({
            userTo: 'invalid',
            interactions: { guest: true },
            recommend: 'yes',
          })
          .expect(400);
      });
      it('[invalid userTo] 400', async () => {
        const { body } = await agent
          .post('/api/experiences')
          .send({
            userTo: 'hello',
            interactions: {
              guest: true,
            },
            recommend: 'yes',
          })
          .expect(400);
        expect(body).toMatchObject({
          message: 'Bad request.',
          details: {
            userTo: 'userId expected',
          },
        });
      });
      it('[missing userTo] 400', async () => {
        const { body } = await agent
          .post('/api/experiences')
          .send({
            interactions: {
              guest: true,
            },
            recommend: 'yes',
          })
          .expect(400);
        expect(body).toMatchObject({
          message: 'Bad request.',
          details: {
            userTo: 'missing',
          },
        });
      });
      it('[unexpected fields] 400', async () => {
        const { body } = await agent
          .post('/api/experiences')
          .send({
            userTo: user2._id,
            interactions: {
              guest: true,
            },
            recommend: 'yes',
            foo: 'bar',
          })
          .expect(400);
        expect(body).toMatchObject({
          message: 'Bad request.',
          details: {
            fields: 'unexpected',
          },
        });
      });
      it('[too long public feedback] 400', async () => {
        const { body } = await agent
          .post('/api/experiences')
          .send({
            userTo: user2._id,
            met: false,
            interactions: {
              guest: true,
            },
            recommend: 'yes',
            feedbackPublic: faker.lorem.words(2000), // probably longer than the limit
          })
          .expect(400);
        expect(body).toMatchObject({
          message: 'Bad request.',
          details: {
            feedbackPublic: 'toolong',
          },
        });
      });
      it('[all interaction types false or missing] 400', async () => {
        const { body } = await agent
          .post('/api/experiences')
          .send({
            userTo: user2._id,
            met: false,
            interactions: {
              guest: false,
            },
            recommend: 'yes',
          })
          .expect(400);
        expect(body).toMatchObject({
          message: 'Bad request.',
          details: {
            interactions: {
              any: 'missing',
            },
          },
        });
      });
    });
  });
});
