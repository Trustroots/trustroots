const assert: typeof import('node:assert/strict') = require('node:assert/strict');
const { readFileSync } = require('node:fs') as typeof import('node:fs');
const { stripTypeScriptTypes } =
  require('node:module') as typeof import('node:module');
const { setImmediate: nextTurn } =
  require('node:timers/promises') as typeof import('node:timers/promises');
const { runInNewContext } = require('node:vm') as typeof import('node:vm');
const { test } = require('node:test') as typeof import('node:test');

test('experience seeding keeps at most 100 saves active and drains failures before disconnecting', async () => {
  const { API, ModuleKind, ScriptTarget } = await import('typescript/sync');
  using api = new API();
  const pending: Array<() => void> = [];
  let active = 0;
  let peak = 0;
  let saved = 0;
  let disconnected = false;
  const users = Array.from({ length: 40 }, (_, i) => ({
    _id: i,
    username: `member${i}`,
  }));
  class Experience {
    static findOne = async () => null;
    save() {
      peak = Math.max(peak, ++active);
      return new Promise<void>((resolve, reject) =>
        pending.push(() => {
          active--;
          saved++;
          if (saved === 1) reject(new Error('save failed'));
          else resolve();
        }),
      );
    }
  }
  const helper = {
    connect: (done: () => void) => done(),
    loadModels: (done: () => void) => done(),
    disconnect: () => {
      disconnected = true;
    },
  };
  const code = api.transpileModule(
    readFileSync('bin/fillTestData/Experiences.mts', 'utf8'),
    {
      compilerOptions: {
        module: ModuleKind.CommonJS,
        target: ScriptTarget.ES2022,
        esModuleInterop: true,
      },
      fileName: 'seed.ts',
    },
  ).outputText;
  runInNewContext(code, {
    exports: {},
    Math: Object.assign(Object.create(Math), { random: () => 0.25 }),
    require: (name: string) => {
      if (name.includes('config/lib/mongoose')) return helper;
      if (name.includes('config/config')) return { db: {} };
      if (name === './seed-args.mts') {
        return require('../bin/fillTestData/seed-args.mts');
      }
      if (name === 'mongoose')
        return {
          model: (name: string) =>
            name === 'Experience'
              ? Experience
              : { find: () => ({ sort: async () => users }) },
        };
      return require(name);
    },
    process: { argv: ['node', 'Experiences.mts', '20', '1'] },
    console: { log() {}, error() {} },
    setInterval: () => 1,
    clearInterval() {},
  });
  await nextTurn();
  assert.equal(active, 100);
  assert.equal(disconnected, false);
  while (pending.length) {
    const finish = pending.shift();
    assert.ok(finish);
    finish();
    await nextTurn();
  }
  assert.equal(peak, 100);
  assert.ok(saved > 100);
  assert.equal(disconnected, true);
});

test('seed arguments preserve variadic admin names and boolean flags', () => {
  const { parseSeedArgs } =
    require('../bin/fillTestData/seed-args.mts') as typeof import('../bin/fillTestData/seed-args.mts');
  const config = {
    description: 'Seed users',
    positionals: ['numberOfUsers'],
    flags: { limit: 'Use requested count as a cap' },
    example: '100 --userNames admin1 admin2',
    acceptsUserNames: true,
  };
  const { operands, values, userNames } = parseSeedArgs(
    [
      '100',
      '--userNames',
      'admin1',
      'admin2',
      '--user-names=admin3',
      '--limit',
      '--debug=false',
    ],
    config,
  );
  assert.deepEqual(operands, ['100']);
  assert.deepEqual(userNames, ['admin1', 'admin2', 'admin3']);
  assert.equal(values.limit, true);
  assert.equal(values.debug, false);
  assert.deepEqual(
    parseSeedArgs(['--userNames', 'admin1', 'admin2', '--', '100'], config)
      .operands,
    ['100'],
  );
  assert.throws(() => parseSeedArgs(['100', '--unknown'], config), {
    code: 'ERR_PARSE_ARGS_UNKNOWN_OPTION',
  });
  assert.throws(() => parseSeedArgs(['100', '200'], config), /Usage:/);
});

test('mass mail waits for delivery, records success and delays before fetching the next group', async () => {
  const events: string[] = [];
  const deliveries: Array<(error: Error | null, result?: object) => void> = [];
  let queries = 0;
  class Store {
    find() {
      events.push('find');
      return {
        limit: () => ({
          exec: (
            done: (error: null, records: Array<{ _id: number }>) => void,
          ) => done(null, queries++ < 2 ? [{ _id: queries }] : []),
        }),
      };
    }
    update(query: { _id: number }, changes: { $set: { sentBatchId: string } }) {
      assert.equal(query._id, 1);
      assert.equal(changes.$set.sentBatchId, 'fictional-batch');
      events.push('update');
    }
  }
  class SparkPost {
    transmissions = {
      send: (_: unknown, done: (typeof deliveries)[number]) => {
        events.push('send');
        deliveries.push(done);
      },
    };
  }
  runInNewContext(
    stripTypeScriptTypes(
      readFileSync('scripts/mass-email/sendMassMail.cts', 'utf8'),
    ),
    {
      require: (name: string) => {
        if (name === './mail-store.cts') return new Store();
        if (name === 'sparkpost') return SparkPost;
        if (name === 'node:crypto')
          return { randomUUID: () => 'fictional-batch' };
        return require(name);
      },
      console: { log() {} },
      setTimeout: (done: () => void) => {
        events.push('delay');
        done();
      },
    },
  );
  await nextTurn();
  assert.deepEqual(events, ['find', 'send']);
  const firstDelivery = deliveries.shift();
  assert.ok(firstDelivery);
  firstDelivery(null, {});
  await nextTurn();
  assert.deepEqual(events, ['find', 'send', 'update', 'delay', 'find', 'send']);
  const secondDelivery = deliveries.shift();
  assert.ok(secondDelivery);
  secondDelivery(new Error('delivery failed'));
  await nextTurn();
  assert.equal(queries, 2);
  assert.equal(events.filter(event => event === 'update').length, 1);
});

test('duplicate contact cleanup reports a final count failure as a non-zero exit', async () => {
  const exits: number[] = [];
  let counts = 0;
  const model = {
    countDocuments: async () => {
      if (++counts === 2) throw new Error('count failed');
      return 2;
    },
    aggregate: async () => [{ ids: ['original', 'duplicate'], count: 2 }],
    findByIdAndDelete: async () => {},
  };
  runInNewContext(
    stripTypeScriptTypes(
      readFileSync(
        'scripts/db-maintenance/remove-duplicate-contacts.cts',
        'utf8',
      ),
    ),
    {
      require: (name: string) => {
        if (name === 'mongoose')
          return { model: () => model, set() {}, connect: async () => {} };
        return { default: { db: { uri: 'mongodb://example.invalid/test' } } };
      },
      console: { log() {}, error() {} },
      process: { exit: (code: number) => exits.push(code) },
    },
  );
  await nextTurn();
  assert.equal(counts, 2);
  assert.deepEqual(exits, [1]);
});
