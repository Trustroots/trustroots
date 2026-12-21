import { expect, vi, type Mock } from 'vitest';
import {
  matchesCalls,
  stubMethod,
  restoreMocks,
} from '../../../../testutils/server/mocks.mts';
import type { Agenda } from 'agenda';
import { MongoClient } from 'mongodb';
import agendaModule from './../../../../config/lib/agenda.mts';
import workerModule from './../../../../config/lib/worker.mts';
import experiences from '../../../experiences/server/worker-entry.mts';
import mockModule from './../../../../testutils/server/mock-module.mts';

describe('Worker tests', function () {
  interface AgendaDouble {
    start(): Promise<void>;
    stop(): Promise<void>;
    drain(timeout: number): Promise<{ timedOut: boolean; running?: number }>;
    on(name: string, fn: (...args: never[]) => void): unknown;
    define(name: string, fn: unknown, options: object): unknown;
    every(repeat: string, name: string): Promise<void>;
  }
  interface WorkerDouble {
    start(
      options: typeof workerOptions,
      callback?: (error?: Error) => void,
    ): Promise<void>;
    unlockAgendaJobs(callback: (error?: Error) => void): void;
    removeExitListeners(): void;
    gracefulExit(): Promise<void>;
  }
  const agenda = agendaModule as unknown as AgendaDouble;
  const worker = workerModule as unknown as WorkerDouble;

  interface WorkerJob {
    attrs: {
      _id: string;
      name: string;
      failCount: number;
      nextRunAt?: Date;
    };
    schedule(time: Date): WorkerJob;
  }
  type JobFailureHandler = (error: Error, job: WorkerJob) => void;
  interface DefinedJob {
    name: string;
    options: object;
    fn: unknown;
  }
  interface ScheduledJob {
    repeat: string;
    name: string;
  }

  const workerOptions = {
    maxAttempts: 3,
    retryDelaySeconds: 3,
  };

  let failHandler: JobFailureHandler;
  let startStub: Mock;
  let stopStub: Mock;
  let drainStub: Mock;
  let everyStub: Mock;
  const definedJobs: DefinedJob[] = [];
  const scheduledJobs: ScheduledJob[] = [];

  beforeEach(function () {
    // Reset

    definedJobs.length = 0;
    scheduledJobs.length = 0;

    // Stub out all of agendas functionality as we are not testing agenda

    startStub = stubMethod(agenda, 'start').mockResolvedValue(undefined);
    stopStub = stubMethod(agenda, 'stop').mockResolvedValue(undefined);
    drainStub = stubMethod(agenda, 'drain').mockResolvedValue({
      timedOut: false,
    });

    // Save handler for agenda.on('fail')

    stubMethod(agenda, 'on').mockImplementation(function (name, fn) {
      if (name === 'fail') {
        failHandler = fn as JobFailureHandler;
      }
    });

    // Collect calls to agenda.define() and agenda.every()

    stubMethod(agenda, 'define').mockImplementation(
      function (name, fn, options) {
        definedJobs.push({ name, options, fn });
      },
    );

    everyStub = stubMethod(agenda, 'every').mockImplementation(
      function (repeat, name) {
        scheduledJobs.push({ repeat, name });
        return Promise.resolve();
      },
    );
    // Allow for easily maths for nextRunAt calculations

    vi.useFakeTimers();
  });

  afterEach(function () {
    restoreMocks();
    worker.removeExitListeners();
  });

  beforeEach(function (done) {
    worker.start(workerOptions, done);
  });

  it('registers and schedules Experience reply reminders', function () {
    const jobNames = definedJobs.map(job => job.name);
    expect(jobNames).toContain('queue experience reply reminders');
    expect(jobNames).toContain('send experience reply reminder');
    expect(scheduledJobs).toContainEqual({
      name: 'queue experience reply reminders',
      repeat: '30 minutes',
    });
  });

  it('will not retry with a non-network error', function () {
    const job: WorkerJob = {
      attrs: {
        _id: 'jobid',
        name: 'jobname',
        failCount: 0,
      },
      schedule(time) {
        this.attrs.nextRunAt = time;
        return this;
      },
    };
    const err = new Error('some regular error');
    const schedule = vi.spyOn(job, 'schedule');
    failHandler(err, job);
    expect(schedule).toHaveBeenCalledTimes(0);
  });

  it('registers Agenda delivery retention every 15 minutes', function () {
    const name = 'prune agenda delivery jobs';
    expect(definedJobs.map(job => job.name)).toContain(name);
    expect(scheduledJobs).toContainEqual({
      name,
      repeat: '*/15 * * * *',
    });
  });

  it('schedules unread-message digests', function () {
    expect(scheduledJobs).toContainEqual({
      name: 'queue unread message digests',
      repeat: '5 minutes',
    });
  });

  for (const name of [
    'send email',
    'check unread messages',
    'daily statistics',
    'send signup reminders',
    'reactivate hosts',
    'welcome sequence first',
    'welcome sequence second',
    'welcome sequence third',
    'publish expired experiences',
  ])
    it(`defines [${name}] job`, function () {
      expect(definedJobs.map(job => job.name)).toContain(name);
    });

  it('defines right number of repeating jobs', function () {
    expect(scheduledJobs.length).toBe(13);
    expect(scheduledJobs).toContainEqual({
      name: 'capture agenda storage',
      repeat: '0 3 * * *',
    });
  });

  it('starts Agenda before scheduling recurring jobs', function () {
    expect(
      startStub.mock.invocationCallOrder[0] <
        everyStub.mock.invocationCallOrder[0],
    ).toBe(true);
  });

  it('drains running jobs before stopping on a worker signal', async function () {
    const exit = stubMethod(process, 'exit').mockReturnValue(
      undefined as never,
    );
    await worker.gracefulExit();

    expect(drainStub).toHaveBeenCalledExactlyOnceWith(30_000);
    expect(stopStub).toHaveBeenCalledTimes(1);
    expect(exit).toHaveBeenCalledExactlyOnceWith(0);
  });

  it('exits unsuccessfully when graceful worker shutdown times out', async function () {
    drainStub.mockResolvedValue({ timedOut: true, running: 1 });
    const error = stubMethod(console, 'error');
    const exit = stubMethod(process, 'exit').mockReturnValue(
      undefined as never,
    );
    await worker.gracefulExit();

    expect(drainStub).toHaveBeenCalledExactlyOnceWith(30_000);
    expect(stopStub).toHaveBeenCalledTimes(1);
    expect(
      matchesCalls(error, 'calledWith', [
        '[Worker] Agenda drain timed out with %d running job(s).',
        1,
      ]),
    ).toBe(true);
    expect(exit).toHaveBeenCalledExactlyOnceWith(1);
  });

  it('reports recurring scheduling failures during worker startup', async function () {
    const scheduleError = new Error('Recurring job could not be scheduled');
    everyStub.mockRejectedValue(scheduleError);

    try {
      await new Promise<void>(function (resolve, reject) {
        worker
          .start(workerOptions, function (err?: Error) {
            if (err !== scheduleError) {
              reject(err || new Error('Expected the scheduling failure'));
            } else {
              resolve();
            }
          })
          .catch(function () {});
      });
      expect(startStub).toHaveBeenCalledTimes(2);
    } finally {
      worker.removeExitListeners();
    }
  });

  it('keeps worker registrations in their original order', function () {
    expect(definedJobs.map(job => job.name)).toEqual([
      'prune agenda delivery jobs',
      'capture agenda storage',
      'send email',
      'send deployment notification email',
      'deliver signup reminder',
      'recover interrupted email delivery',
      'send Android message notification',
      'send Android test notification',
      'queue unread message digests',
      'check unread messages',
      'daily statistics',
      'send signup reminders',
      'reactivate hosts',
      'welcome sequence first',
      'welcome sequence second',
      'welcome sequence third',
      'publish expired experiences',
      'queue experience reply reminders',
      'send experience reply reminder',
      'send support message',
      'poll support mailbox',
      'recover support messages',
    ]);
  });

  it('removes completed signup reminder deliveries', function () {
    expect(
      definedJobs.find(job => job.name === 'deliver signup reminder')!.options,
    ).toEqual({
      priority: 'high',
      concurrency: 10,
      removeOnComplete: true,
    });
  });

  it('only schedules defined jobs', function () {
    const jobNames = definedJobs.map(job => job.name);
    scheduledJobs.forEach(function (job) {
      expect(job.name).toBeOneOf(jobNames);
    });
  });

  it('refuses to start when a job module has no handler', async function () {
    const { registerWorkerJobs } = await mockModule<
      typeof import('../../../../layers/server/worker-jobs.mts')
    >(new URL('../../../../layers/server/worker-jobs.mts', import.meta.url), {
      '../../modules/experiences/server/worker-entry.mts': {
        ...experiences,
        publishExperiences: async () => ({}),
      },
    });
    await expect(
      registerWorkerJobs(agenda as unknown as Agenda),
    ).rejects.toHaveProperty(
      'message',
      'Agenda job "publish expired experiences" has no handler',
    );
  });

  it('unlocks unfinished Agenda jobs through the direct MongoDB connection', function (done) {
    const updateMany = vi.fn().mockImplementation(function (
      filter: { lockedAt: { $lte: Date }; lastFinishedAt: null },
      update: { $unset: Record<string, string>; $set: { nextRunAt: Date } },
    ) {
      expect(filter.lockedAt.$lte).toBeInstanceOf(Date);
      expect(
        Math.abs(
          filter.lockedAt.$lte.getTime() - (Date.now() - 10 * 60 * 1000),
        ),
      ).toBeLessThan(1000);
      expect(filter).toHaveProperty('lastFinishedAt', null);
      expect(update.$unset).toEqual({
        lockedAt: '',
        lastModifiedBy: '',
        lastRunAt: '',
      });
      expect(update.$set.nextRunAt).toBeInstanceOf(Date);
      return Promise.resolve({ modifiedCount: 2 });
    });
    const close = vi.fn().mockResolvedValue(undefined);

    stubMethod(MongoClient, 'connect').mockResolvedValue({
      close,
      db() {
        return {
          collection(name: string) {
            expect(name).toBe('agendaJobs');
            return { updateMany };
          },
        };
      },
    } as never);

    worker.unlockAgendaJobs(function (err?: Error) {
      if (err) return done(err);
      expect(updateMany).toHaveBeenCalledTimes(1);
      expect(close).toHaveBeenCalledTimes(1);
      done();
    });
  });

  it('reports MongoDB connection failures while unlocking jobs', function (done) {
    const connectionError = new Error('connection failed');
    stubMethod(console, 'error');
    stubMethod(MongoClient, 'connect').mockRejectedValue(connectionError);

    worker.unlockAgendaJobs(function (err?: Error) {
      if (!err) return done(new Error('Expected the connection error'));
      expect(err).toBe(connectionError);
      done();
    });
  });

  it('closes MongoDB and reports update failures while unlocking jobs', function (done) {
    const updateError = new Error('update failed');
    const close = vi.fn().mockResolvedValue(undefined);
    stubMethod(console, 'error');
    stubMethod(MongoClient, 'connect').mockResolvedValue({
      close,
      db() {
        return {
          collection() {
            return {
              updateMany() {
                return Promise.reject(updateError);
              },
            };
          },
        };
      },
    } as never);

    worker.unlockAgendaJobs(function (err?: Error) {
      if (!err) return done(new Error('Expected the update error'));
      expect(err).toBe(updateError);
      expect(close).toHaveBeenCalledTimes(1);
      done();
    });
  });
});
