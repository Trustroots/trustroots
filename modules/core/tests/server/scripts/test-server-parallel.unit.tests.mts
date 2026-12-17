import { expect, vi, type Mock } from 'vitest';
import { stubMethod } from '../../../../../testutils/server/mocks.mts';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  // @ts-expect-error CommonJS script exports are invisible to TypeScript
  createPlan,
  // @ts-expect-error CommonJS script exports are invisible to TypeScript
  runWorkers,
  // @ts-expect-error CommonJS script exports are invisible to TypeScript
  cleanupDatabases,
} from './../../../../../scripts/test-server-parallel.cts';
import { MongoClient } from 'mongodb';

type Worker = { database: string; files: string[]; size: number };
type SpawnOptions = import('node:child_process').SpawnOptions;
type FakeChild = InstanceType<typeof import('node:events').EventEmitter> & {
  options: SpawnOptions;
  kill: Mock;
};

function serverTestFile(jsPath: string): string {
  const ctsPath = jsPath.replace(/\.js$/, '.cts');
  return existsSync(path.resolve(ctsPath)) ? ctsPath : jsPath;
}

const files = [
  serverTestFile('modules/users/tests/server/user.server.model.tests.mts'),
  serverTestFile(
    'modules/contacts/tests/server/contact-moderation.server.routes.tests.mts',
  ),
  serverTestFile(
    'modules/experiences/tests/server/experience-suggestion.server.routes.tests.mts',
  ),
];
const token = '012345abcdef';

function fakeWorkers(plan: Worker[], options: Record<string, unknown> = {}) {
  const signals = new EventEmitter();
  const children: FakeChild[] = [];
  const cleanup = vi.fn().mockResolvedValue(undefined);
  const spawnProcess = vi.fn(
    (_executable: string, _args: string[], spawnOptions: SpawnOptions) => {
      const child = Object.assign(new EventEmitter(), {
        options: spawnOptions,
        kill: vi.fn((signal: NodeJS.Signals) =>
          child.emit('exit', null, signal),
        ),
      }) as FakeChild;
      children.push(child);
      return child;
    },
  );
  const result = runWorkers(plan, {
    env: {
      DB_1_PORT_27017_TCP_ADDR: '127.0.0.1:27017',
      NODE_OPTIONS: '--import /fictional/coverage-preloader.mjs',
      NYC_CONFIG: '/fictional/coverage-config.json',
    },
    signals,
    cleanup,
    spawnProcess,
    log: () => {},
    ...options,
  });
  return { signals, children, cleanup, spawnProcess, result };
}

describe('Parallel server test orchestration', () => {
  afterEach(() => vi.restoreAllMocks());

  it('balances measured durations and estimates new files without losing any tests', () => {
    const durations = { [files[0]]: 1000, [files[1]]: 10, [files[2]]: 20 };
    const plan: Worker[] = createPlan(files, 2, token, durations);
    assert.deepEqual(plan[0].files, [files[0]]);
    assert.deepEqual(plan[1].files, [files[2], files[1]]);
    assert.deepEqual(
      plan.map(worker => worker.size),
      [1000, 30],
    );
    assert.deepEqual(
      plan,
      createPlan([...files].reverse(), 2, token, durations),
    );
    const partial: Worker[] = createPlan(files, 2, token, { [files[0]]: 1000 });
    assert.deepEqual(
      partial.flatMap(worker => worker.files).sort(),
      [...files].sort(),
    );
    assert.ok(
      partial.every(worker => Number.isFinite(worker.size) && worker.size > 0),
    );
    assert.deepEqual(
      createPlan(files, 2, token, { [files[0]]: NaN, [files[1]]: -1 }),
      createPlan(files, 2, token),
    );
  });

  it('writes each worker timing report to a distinct file', async () => {
    const run = fakeWorkers(createPlan(files, 2, token), {
      env: { SERVER_TEST_TIMINGS_DIR: 'coverage/server-timings' },
    });
    run.children.forEach((child, index) => {
      assert.equal(
        child.options.env?.SERVER_TEST_TIMINGS_OUTPUT,
        path.join('coverage/server-timings', `worker-${index + 1}.json`),
      );
      child.emit('exit', 0, null);
    });
    assert.equal(await run.result, 0);
  });

  it('gives each worker its own coverage directory', async () => {
    const run = fakeWorkers(createPlan(files, 2, token), {
      env: { SERVER_TEST_COVERAGE_DIR: 'coverage/server-workers' },
    });
    run.children.forEach((child, index) => {
      assert.equal(
        child.options.env?.SERVER_TEST_COVERAGE_OUTPUT,
        path.join('coverage/server-workers', `worker-${index + 1}`),
      );
      child.emit('exit', 0, null);
    });
    assert.equal(await run.result, 0);
  });

  it('partitions all selected files exactly once and balances deterministic weights', () => {
    const first: Worker[] = createPlan(
      [...files, files[0], `./${files[0]}`],
      2,
      token,
    );
    assert.deepEqual(first, createPlan([...files].reverse(), 2, token));
    assert.deepEqual(
      first.flatMap(worker => worker.files).sort(),
      [...files].sort(),
    );
    assert.equal(first.length, 2);
    assert.equal(new Set(first.map(worker => worker.database)).size, 2);
    assert.ok(first.every(worker => worker.files.length));
  });

  it('uses different databases for simultaneous invocations and caps workers by file count', () => {
    const first: Worker[] = createPlan(files, 8);
    const second: Worker[] = createPlan(files, 8);
    assert.equal(first.length, files.length);
    assert.ok(
      first.every(
        worker => !second.some(other => other.database === worker.database),
      ),
    );
  });

  it('rejects invalid worker counts, paths, tokens and empty selections', () => {
    for (const count of [0, 9, -1, 'two', '2.5', '']) {
      assert.throws(
        () => createPlan(files, count, token),
        /SERVER_TEST_WORKERS/,
      );
    }
    assert.throws(() => createPlan(files, 2, 'invalid'), /token/);
    assert.throws(
      () => createPlan(['server.js'], 2, token),
      /Not a server test/,
    );
    assert.throws(() => createPlan([], 2, token), /No server test/);
  });

  it('runs workers concurrently with isolated test-only configuration and waits for all', async () => {
    const plan: Worker[] = createPlan(files, 2, token);
    const run = fakeWorkers(plan);
    assert.equal(run.spawnProcess.mock.calls.length, 2);
    run.children.forEach((child, index) => {
      const childEnv = child.options.env;
      assert.ok(childEnv);
      assert.equal(
        childEnv.TRUSTROOTS_SERVER_TEST_DATABASE,
        plan[index].database,
      );
      assert.equal(childEnv.SERVER_TEST_FILES, plan[index].files.join(','));
      assert.equal(childEnv.TRUSTROOTS_SKIP_LOCAL_CONFIG, 'true');
      assert.equal(childEnv.NODE_ENV, 'test');
      assert.equal(
        childEnv.NODE_OPTIONS,
        '--import /fictional/coverage-preloader.mjs',
      );
      assert.equal(childEnv.NYC_CONFIG, '/fictional/coverage-config.json');
    });
    run.children[0].emit('exit', 0, null);
    await Promise.resolve();
    expect(run.cleanup).not.toHaveBeenCalled();
    run.children[1].emit('exit', 0, null);
    assert.equal(await run.result, 0);
    expect(run.cleanup).toHaveBeenCalledTimes(1);
    assert.equal(run.signals.listenerCount('SIGINT'), 0);
    assert.equal(run.signals.listenerCount('SIGTERM'), 0);
  });

  it('reports a failed worker after waiting for its peers and cleaning up', async () => {
    const run = fakeWorkers(createPlan(files, 2, token));
    run.children[0].emit('exit', 1, null);
    run.children[1].emit('exit', 0, null);
    assert.equal(await run.result, 1);
    expect(run.cleanup).toHaveBeenCalledTimes(1);
  });

  it('handles asynchronous and synchronous spawn failures', async () => {
    const plan: Worker[] = createPlan(files, 1, token);
    const run = fakeWorkers(plan);
    run.children[0].emit('error', new Error('unavailable'));
    assert.equal(await run.result, 1);
    expect(run.cleanup).toHaveBeenCalledTimes(1);
    const failed = fakeWorkers(plan, {
      spawnProcess: () => {
        throw new Error('unavailable');
      },
    });
    assert.equal(await failed.result, 1);
    expect(failed.cleanup).toHaveBeenCalledTimes(1);
  });

  for (const [signal, code] of [
    ['SIGINT', 130],
    ['SIGTERM', 143],
  ] as [NodeJS.Signals, number][]) {
    it(`terminates workers and cleans their databases on ${signal}`, async () => {
      const run = fakeWorkers(createPlan(files, 2, token));
      run.signals.emit(signal);
      assert.equal(await run.result, code);
      run.children.forEach(child =>
        expect(child.kill).toHaveBeenCalledExactlyOnceWith(signal),
      );
      expect(run.cleanup).toHaveBeenCalledTimes(1);
    });
  }

  it('reports cleanup failures and still removes signal handlers', async () => {
    const run = fakeWorkers(createPlan(files, 1, token), {
      cleanup: vi.fn().mockRejectedValue(new Error('cleanup failed')),
    });
    run.children[0].emit('exit', 0, null);
    await assert.rejects(run.result, /cleanup failed/);
    assert.equal(run.signals.listenerCount('SIGINT'), 0);
  });

  it('drops only the planned worker databases and closes the MongoDB client', async () => {
    const mockDatabase = new MongoClient('mongodb://127.0.0.1').db('fixture');
    const dropDatabase = stubMethod(
      mockDatabase,
      'dropDatabase',
    ).mockResolvedValue(undefined);
    const database = stubMethod(MongoClient.prototype, 'db').mockReturnValue(
      mockDatabase,
    );
    stubMethod(MongoClient.prototype, 'connect').mockResolvedValue(undefined);
    const close = stubMethod(MongoClient.prototype, 'close').mockResolvedValue(
      undefined,
    );
    const plan: Worker[] = createPlan(files, 2, token);
    await cleanupDatabases(plan, {
      DB_1_PORT_27017_TCP_ADDR: '127.0.0.1:27017',
    });
    assert.deepEqual(
      database.mock.calls.map(([name]) => name ?? ''),
      plan.map(worker => worker.database),
    );
    assert.equal(dropDatabase.mock.calls.length, 2);
    expect(close).toHaveBeenCalledTimes(1);
  });

  it('closes the client when database cleanup fails', async () => {
    const mockDatabase = new MongoClient('mongodb://127.0.0.1').db('fixture');
    stubMethod(mockDatabase, 'dropDatabase').mockRejectedValue(
      new Error('drop failed'),
    );
    stubMethod(MongoClient.prototype, 'connect').mockResolvedValue(undefined);
    stubMethod(MongoClient.prototype, 'db').mockReturnValue(mockDatabase);
    const close = stubMethod(MongoClient.prototype, 'close').mockResolvedValue(
      undefined,
    );
    await assert.rejects(
      cleanupDatabases(createPlan(files, 1, token), {}),
      /drop failed/,
    );
    expect(close).toHaveBeenCalledTimes(1);
  });

  it('accepts only test-worker database names in the test environment', async () => {
    const originalEnvironment = process.env.NODE_ENV;
    const originalDatabase = process.env.TRUSTROOTS_SERVER_TEST_DATABASE;
    const url = pathToFileURL(
      path.resolve(import.meta.dirname, '../../../../../config/env/test.mts'),
    );
    try {
      process.env.NODE_ENV = 'test';
      for (const invalid of [
        'trustroots',
        'trustroots-test',
        '',
        'trustroots-test-worker-bad-1',
      ]) {
        process.env.TRUSTROOTS_SERVER_TEST_DATABASE = invalid;
        await assert.rejects(
          import(`${url}?invalid=${encodeURIComponent(invalid)}`),
          /Invalid TRUSTROOTS_SERVER_TEST_DATABASE/,
        );
      }
      const database = `trustroots-test-worker-${token}-1`;
      process.env.TRUSTROOTS_SERVER_TEST_DATABASE = database;
      assert.ok(
        (await import(`${url}?valid`)).default.db.uri.endsWith(`/${database}`),
      );
      delete process.env.TRUSTROOTS_SERVER_TEST_DATABASE;
      assert.ok(
        (await import(`${url}?serial`)).default.db.uri.endsWith(
          '/trustroots-test',
        ),
      );
      process.env.NODE_ENV = 'production';
      process.env.TRUSTROOTS_SERVER_TEST_DATABASE = 'application-database';
      assert.ok(
        (await import(`${url}?production`)).default.db.uri.endsWith(
          '/trustroots-test',
        ),
      );
    } finally {
      if (originalEnvironment === undefined) delete process.env.NODE_ENV;
      else process.env.NODE_ENV = originalEnvironment;
      if (originalDatabase === undefined)
        delete process.env.TRUSTROOTS_SERVER_TEST_DATABASE;
      else process.env.TRUSTROOTS_SERVER_TEST_DATABASE = originalDatabase;
    }
  });
});
