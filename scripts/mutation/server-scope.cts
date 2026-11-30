#!/usr/bin/env node

// Decides which server source a mutation run should mutate, split into one
// shard per module (large modules into several) so CI can run them in
// parallel.
//
// Pull requests are mapped from their changed files:
//
// - A changed server source file is mutated itself.
// - A changed, added or deleted server test file (anything under
//   modules/<name>/tests/server/) mutates every server source file of
//   <name>, plus any server source file in another module or package that
//   the test imports directly, in its old or new version. Tests reach
//   most of the code they check over HTTP and the job queue, so the
//   module directory is the main mapping and the imports catch the
//   cross-module unit tests. Deleting or weakening a test therefore re-runs
//   the mutants it used to kill.
// - A change to shared test infrastructure (testutils/server, the Vitest or
//   Stryker server configs, this script, the mutation floors) can affect
//   any test, so it mutates the whole server.
//
// Everything else, and anything the mapping misses (a test in one module
// that only reaches another module over HTTP), is covered by the full run:
// the mutation workflow mutates the whole server every week and on demand.
// The logger and analytics packages run only there (see weeklyShardTests).
//
//   node scripts/mutation/server-scope.cts --base=<sha> [--head=HEAD]
//   node scripts/mutation/server-scope.cts --full
//
// prints a JSON array of shards: { name, files, reasons, tests? }.

const { execFileSync } =
  require('child_process') as typeof import('node:child_process');
const path = require('path') as typeof import('node:path');

// These account files were covered by Vitest before the rename and were
// outside Stryker's `.mts` glob. Keep the same mutation scope in this migration.
const unmutatedAccountFiles = new Set([
  'modules/users/server/controllers/users.mfa.server.controller.mts',
  'modules/users/server/controllers/users.passkeys.server.controller.mts',
  'modules/users/server/middleware/mfa-session.server.middleware.mts',
  'modules/users/server/services/mfa.server.service.mts',
  'modules/users/server/services/passkey.server.service.mts',
]);

// Mutate exactly what the server coverage report measures, minus the files
// stryker.server.config.mts explains.
const mutatePatterns = [
  'modules/*/server/**/*.mts',
  'packages/analytics/server/**/*.mts',
  'packages/emails/src/**/*.{ts,tsx}',
  'packages/logger/**/*.mts',
  '!modules/*/tests/**',
  '!**/node_modules/**',
  '!modules/*/server/**/*.model.mts',
  '!modules/*/server/models/**',
  '!modules/users/server/services/avatar-processing.server.child.mts',
  ...[...unmutatedAccountFiles].map(file => `!${file}`),
  '!modules/users/server/jobs/user-welcome-sequence-*.server.job.mts',
  // Its guard stops rm -rf on the working directory. With the guard mutated
  // away, its own test deletes the Stryker sandbox and breaks every worker.
  '!modules/core/server/services/file-removal.server.service.mts',
];

const included = [
  /^modules\/[^/]+\/server\/.*\.mts$/,
  /^packages\/analytics\/server\/.*\.mts$/,
  /^packages\/emails\/src\/.*\.tsx?$/,
  /^packages\/logger\/.*\.mts$/,
];
const excluded = [
  /^modules\/[^/]+\/tests\//,
  /(^|\/)node_modules\//,
  /^modules\/[^/]+\/server\/.*\.model\.mts$/,
  /^modules\/[^/]+\/server\/models\//,
  /^modules\/users\/server\/services\/avatar-processing\.server\.child\.mts$/,
  /^modules\/users\/server\/jobs\/user-welcome-sequence-[^/]*\.server\.job\.mts$/,
  /^modules\/core\/server\/services\/file-removal\.server\.service\.mts$/,
];

// Changes here can change the outcome of any server test.
const sharedInfrastructure = [
  /^testutils\/server\//,
  /^vitest\.server\.config\.mts$/,
  /^vitest\.stryker\.server\.config\.mts$/,
  /^stryker\.server\.config\.mts$/,
  /^scripts\/mutation\//,
  /^tooling\/stryker\//,
  /^tooling\/baselines\/mutation\.json$/,
];

type Status = 'A' | 'C' | 'D' | 'M' | 'R' | 'T';

interface Change {
  status: Status;
  path: string;
  // The path before a rename or copy.
  oldPath?: string;
}

interface Shard {
  name: string;
  files: string[];
  reasons: string[];
  // Only these test files run, instead of every test covering a mutant.
  tests?: string[];
}

// Almost every server test reaches the logger and analytics, so each of their
// mutants ran thousands of tests and their shards never finished within the
// CI time limit. They run only in the full (weekly and manual) run, against
// the tests that check them directly, which cover all of their code.
const weeklyShardTests: Record<string, string[]> = {
  'package-analytics': [
    'modules/core/tests/server/analytics.server.unit.tests.mts',
    'modules/core/tests/server/controllers/analytics.server.controller.tests.mts',
  ],
  'package-logger': [
    'modules/core/tests/server/log-redaction.unit.tests.mts',
    'modules/users/tests/server/user-block.server.routes.tests.mts',
  ],
};

// Sources slow enough to need a CI job of their own: every password-hashing
// mutant runs scrypt-backed tests, which took its shard close to the limit.
const ownShardSources = new Map([
  [
    'modules/users/server/services/password-hashing.server.service.mts',
    'users-password-hashing',
  ],
]);

interface ScopeInput {
  changes: Change[];
  // Every tracked file at the head commit.
  files: string[];
  // A file's content at the base (`base`) or head (`head`) commit, or
  // undefined if it doesn't exist there.
  read: (version: 'base' | 'head', file: string) => string | undefined;
}

function isMutable(file: string): boolean {
  return (
    included.some(pattern => pattern.test(file)) &&
    !unmutatedAccountFiles.has(file) &&
    !excluded.some(pattern => pattern.test(file))
  );
}

// The shard a source file belongs to: its module, or the package name.
function shardOf(file: string): string {
  const [root, name] = file.split('/');
  return root === 'packages' ? `package-${name}` : name;
}

function serverTestModule(file: string): string | undefined {
  return /^modules\/([^/]+)\/tests\/server\//.exec(file)?.[1];
}

// Relative import, require and dynamic import specifiers in a source file.
function relativeImports(source: string): string[] {
  const specifiers = new Set<string>();
  const patterns = [
    /\brequire\(\s*['"](\.{1,2}\/[^'"]+)['"]\s*\)/g,
    /\bimport\(\s*['"](\.{1,2}\/[^'"]+)['"]\s*\)/g,
    /\bfrom\s+['"](\.{1,2}\/[^'"]+)['"]/g,
    /^\s*import\s+['"](\.{1,2}\/[^'"]+)['"]/gm,
  ];
  for (const pattern of patterns) {
    for (const match of source.matchAll(pattern)) specifiers.add(match[1]);
  }
  return [...specifiers];
}

function importedSources(
  testFile: string,
  source: string,
  mutable: Set<string>,
): string[] {
  const found: string[] = [];
  for (const specifier of relativeImports(source)) {
    const resolved = path.posix.normalize(
      path.posix.join(path.posix.dirname(testFile), specifier),
    );
    const candidate = [resolved, `${resolved}.mts`].find(file =>
      mutable.has(file),
    );
    if (candidate) found.push(candidate);
  }
  return found;
}

// A CI job has a time limit, and Stryker only saves its incremental results
// when a run finishes, so a module whose run takes longer than the limit would
// never get a result. Large modules are split into shards of at most this many
// source files.
const MAX_SOURCES_PER_SHARD = 4;

function splitShard(shard: Shard): Shard[] {
  const sources: string[] = [];
  const own: Shard[] = [];
  for (const file of shard.files) {
    const ownName = ownShardSources.get(file);
    if (ownName) {
      const existing = own.find(part => part.name === ownName);
      if (existing) existing.files.push(file);
      else own.push({ name: ownName, files: [file], reasons: shard.reasons });
      continue;
    }
    sources.push(file);
  }
  const parts: Shard[] = [];
  if (sources.length <= MAX_SOURCES_PER_SHARD) {
    if (sources.length) parts.push({ ...shard, files: sources });
  } else {
    for (
      let start = 0;
      start < sources.length;
      start += MAX_SOURCES_PER_SHARD
    ) {
      parts.push({
        name: `${shard.name}-${parts.length + 1}`,
        files: sources.slice(start, start + MAX_SOURCES_PER_SHARD),
        reasons: shard.reasons,
      });
    }
  }
  return [...parts, ...own];
}

function finish(shards: Shard[]): Shard[] {
  return shards
    .sort((a, b) => a.name.localeCompare(b.name))
    .flatMap(splitShard);
}

// Pull requests never run the weekly-only shards.
function withoutWeeklyShards(shards: Shard[]): Shard[] {
  return shards.filter(shard => !(shard.name in weeklyShardTests));
}

function planFull(files: string[], reason: string): Shard[] {
  const shards = new Map<string, Shard>();
  for (const file of files.filter(isMutable).sort()) {
    const name = shardOf(file);
    const shard = shards.get(name) ?? {
      name,
      files: [],
      reasons: [reason],
      ...(weeklyShardTests[name] && { tests: weeklyShardTests[name] }),
    };
    shard.files.push(file);
    shards.set(name, shard);
  }
  return finish([...shards.values()]);
}

function planScope({ changes, files, read }: ScopeInput): Shard[] {
  const mutable = new Set(files.filter(isMutable));
  const shared = changes.find(change =>
    [change.path, change.oldPath].some(
      file => file && sharedInfrastructure.some(pattern => pattern.test(file)),
    ),
  );
  if (shared) {
    return withoutWeeklyShards(
      planFull(files, `shared test infrastructure changed: ${shared.path}`),
    );
  }

  const shards = new Map<
    string,
    { files: Set<string>; reasons: Set<string> }
  >();
  const add = (file: string, reason: string) => {
    const name = shardOf(file);
    const shard = shards.get(name) ?? { files: new Set(), reasons: new Set() };
    shard.files.add(file);
    shard.reasons.add(reason);
    shards.set(name, shard);
  };

  for (const change of changes) {
    if (change.status !== 'D' && mutable.has(change.path)) {
      add(change.path, `source changed: ${change.path}`);
    }
    for (const file of new Set([change.path, change.oldPath])) {
      if (!file) continue;
      const module = serverTestModule(file);
      if (!module) continue;
      const reason = `server test changed: ${file}`;
      for (const source of mutable) {
        if (source.startsWith(`modules/${module}/server/`)) add(source, reason);
      }
      for (const version of ['base', 'head'] as const) {
        const content = read(version, file);
        if (content === undefined) continue;
        for (const source of importedSources(file, content, mutable)) {
          add(source, reason);
        }
      }
    }
  }

  return withoutWeeklyShards(
    finish(
      [...shards.entries()].map(([name, shard]) => ({
        name,
        files: [...shard.files].sort(),
        reasons: [...shard.reasons].sort(),
      })),
    ),
  );
}

function git(args: string[]): string {
  return execFileSync('git', args, {
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
}

function changesBetween(base: string, head: string): Change[] {
  // -z keeps unusual file names intact; renames list old then new path.
  const fields = git([
    'diff',
    '--name-status',
    '-z',
    '--find-renames',
    `${base}...${head}`,
  ]).split('\0');
  const changes: Change[] = [];
  for (let index = 0; index < fields.length - 1;) {
    const status = fields[index][0] as Status;
    if (status === 'R' || status === 'C') {
      changes.push({
        status,
        oldPath: fields[index + 1],
        path: fields[index + 2],
      });
      index += 3;
    } else {
      changes.push({ status, path: fields[index + 1] });
      index += 2;
    }
  }
  return changes;
}

function main(argv: string[]): void {
  const option = (name: string): string | undefined =>
    argv.find(arg => arg.startsWith(`--${name}=`))?.split('=')[1];
  const head = option('head') ?? 'HEAD';
  const files = git(['ls-tree', '-r', '--name-only', head])
    .split('\n')
    .filter(Boolean);
  const base = option('base');
  let shards: Shard[];
  if (argv.includes('--full')) {
    shards = planFull(files, 'full run');
  } else if (base) {
    const mergeBase = git(['merge-base', base, head]).trim();
    shards = planScope({
      changes: changesBetween(base, head),
      files,
      read: (version, file) => {
        try {
          return git([
            'show',
            `${version === 'base' ? mergeBase : head}:${file}`,
          ]);
        } catch {
          return undefined;
        }
      },
    });
  } else {
    console.error('Pass --base=<sha> or --full.');
    process.exit(1);
  }
  process.stdout.write(`${JSON.stringify(shards)}\n`);
}

if (require.main === module) main(process.argv.slice(2));

module.exports = {
  isMutable,
  mutatePatterns,
  planFull,
  planScope,
  relativeImports,
};
