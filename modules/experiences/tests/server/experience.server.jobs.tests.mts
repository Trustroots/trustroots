import { expect, vi } from 'vitest';
import {
  restoreMocks,
  overrideProperty,
} from '../../../../testutils/server/mocks.mts';
import type {
  ExperienceDocument,
  ExperienceModel,
  ExperienceRecord,
} from '../../../../testutils/server/model-contracts.mts';
import { milliseconds, type Duration } from 'date-fns';
import mongoose from 'mongoose';
import util from 'util';
import config from './../../../../config/config.mts';
import jobPublishExperience from './../../server/jobs/experiences-publish.server.job.mts';
import * as utils from '../../../../testutils/server/data.server.testutil.mts';
const Experience = mongoose.model<ExperienceRecord, ExperienceModel>(
  'Experience',
);

describe('Job: Set experience to public after a given period of time', () => {
  // fake Date
  // stub config.limits.timeToReplyExperience with custom test value
  beforeEach(() => {
    vi.useFakeTimers({
      now: new Date('2018-10-12 11:33:21.312'),
      toFake: ['Date'],
    });
    overrideProperty(config.limits, 'timeToReplyExperience', { days: 7 });
  });

  afterEach(() => {
    restoreMocks();
  });

  // delete experiences after each test
  afterEach(utils.clearDatabase);

  function generateExperienceData() {
    return {
      userFrom: new mongoose.Types.ObjectId(),
      userTo: new mongoose.Types.ObjectId(),
      // here we don't care if all interactions are false
      interactions: {
        met: true,
        guest: false,
        host: true,
      },
      recommend: 'yes',
    };
  }

  async function createExperiences(count: number): Promise<void> {
    const experiences: ExperienceDocument[] = [];

    for (let i = 0; i < count; ++i) {
      experiences.push(new Experience(generateExperienceData()));
    }

    for (const experience of experiences) {
      await experience.save();
    }
  }

  async function countPublicExperiences() {
    const experiences = await Experience.find({ public: true }).exec();
    return experiences.length;
  }

  function wait(duration: Duration): void {
    vi.advanceTimersByTime(milliseconds(duration));
  }

  async function runJobAndExpectPublicExperiences(
    expectedCount: number,
  ): Promise<void> {
    // promisify job and run it
    const runJob = util.promisify(
      jobPublishExperience as unknown as (
        job: null,
        callback: (error: Error | null) => void,
      ) => void,
    );
    await runJob(null);
    // count the experiences which are public
    const actualCount = await countPublicExperiences();
    // test
    expect(actualCount).toEqual(expectedCount);
  }

  it('non-public experiences older than a given period of time become public', async () => {
    // create some non-public experiences
    await createExperiences(7);
    // wait for some time less than the given period
    wait({ days: 3 });
    // create some more experiences
    await createExperiences(4);
    // run the job and see that all the experiences are private
    await runJobAndExpectPublicExperiences(0);
    // wait so the older experiences can become public
    wait({ days: 4, seconds: 1 });
    // run the job and see that the older experiences are public now
    await runJobAndExpectPublicExperiences(7);
    // wait longer
    wait({ days: 3 });
    // run the job and see that all the experiences are public now
    await runJobAndExpectPublicExperiences(11);
  });
});
