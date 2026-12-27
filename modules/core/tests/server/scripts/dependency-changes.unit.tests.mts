import assert from 'assert';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { execFileSync } from 'child_process';
import {
  // @ts-expect-error CommonJS script exports are invisible to TypeScript
  summariseDependencies,
  // @ts-expect-error CommonJS script exports are invisible to TypeScript
  collectDependencyChanges,
  // @ts-expect-error CommonJS script exports are invisible to TypeScript
  renderDependencyChanges,
  // @ts-expect-error CommonJS script exports are invisible to TypeScript
  renderProductionInventory,
} from './../../../../../scripts/coverage/dependency-changes.cts';
// @ts-expect-error CommonJS script exports are invisible to TypeScript
import { collectInstalledPackages } from './../../../../../scripts/ci/production-dependencies.cts';
import {
  // @ts-expect-error CommonJS script exports are invisible to TypeScript
  renderLineChanges,
  // @ts-expect-error CommonJS script exports are invisible to TypeScript
  summariseNumstat,
  // @ts-expect-error CommonJS script exports are invisible to TypeScript
  updateLineChangesComment,
} from './../../../../../scripts/coverage/line-changes.cts';
// @ts-expect-error CommonJS script exports are invisible to TypeScript
import { buildMarkdown } from './../../../../../scripts/coverage/generate-pr-summary.cts';
import { parse as parseYaml } from 'yaml';
import type {} from 'node:assert';

interface DependencyChange {
  name: string;
  before: string | undefined;
  after: string | undefined;
}

interface DependencyGroup {
  added: number;
  removed: number;
  changed: number;
  net: number;
  changes: DependencyChange[];
}

interface WorkflowStep {
  name?: string;
  run?: string;
  with?: Record<string, string>;
}

interface WorkflowJob {
  needs: string[];
  steps: WorkflowStep[];
}

/**
 * Creates a Git repository holding one commit per entry (a `null` file
 * content deletes the file) and returns the commit SHAs in order. A single
 * fast-import run keeps this to two Git processes: spawning one per commit
 * step made these tests slow enough to time out on busy CI runners.
 */
function fixtureRepository(commits: Record<string, string | null>[]) {
  const directory = fs.mkdtempSync(
    path.join(os.tmpdir(), 'fictional-dependency-git-'),
  );
  const marks = path.join(directory, '.git', 'fixture-marks');
  const git = (args: string[], input?: string) =>
    execFileSync('git', args, {
      cwd: directory,
      input,
      env: {
        ...process.env,
        GIT_CONFIG_GLOBAL: os.devNull,
        GIT_CONFIG_NOSYSTEM: '1',
      },
    });
  try {
    git(['init', '-q', '-b', 'main']);
    git(
      ['fast-import', '--quiet', `--export-marks=${marks}`],
      commits
        .map(
          (files, index) =>
            `commit refs/heads/main\nmark :${index + 1}\n` +
            'committer Fixture Member <fixture@example.test> 1780000000 +0000\n' +
            'data 7\nFixture\n' +
            Object.entries(files)
              .map(([name, content]) =>
                content === null
                  ? `D ${name}\n`
                  : `M 100644 inline ${name}\ndata ${Buffer.byteLength(content)}\n${content}\n`,
              )
              .join('') +
            '\n',
        )
        .join(''),
    );
    const shas = Object.fromEntries(
      fs
        .readFileSync(marks, 'utf8')
        .trim()
        .split('\n')
        .map(line => line.split(' ')),
    );
    return {
      directory,
      shas: commits.map((_files, index) => shas[`:${index + 1}`] as string),
    };
  } catch (error) {
    fs.rmSync(directory, { recursive: true, force: true });
    throw error;
  }
}

describe('PR dependency summaries', () => {
  const before = {
    manifest: {
      dependencies: { fictional: '^1', removed: '1' },
      devDependencies: { builder: '1' },
    },
    lock: {
      packages: {
        '': { version: '1' },
        'node_modules/fictional': { version: '1' },
        'node_modules/removed': { version: '1' },
      },
    },
  };
  const after = {
    manifest: { dependencies: { fictional: '^2', added: '1' } },
    lock: {
      packages: {
        'node_modules/fictional': { version: '2' },
        'node_modules/added': { version: '1' },
        'node_modules/linked': { link: true },
      },
    },
  };
  it('separates additions, removals and updates without counting the project root', () => {
    const groups = summariseDependencies(before, after) as DependencyGroup[];
    assert.deepStrictEqual(
      groups.map(({ added, removed, changed, net }) => [
        added,
        removed,
        changed,
        net,
      ]),
      [
        [1, 1, 1, 0],
        [0, 1, 0, -1],
        [1, 1, 1, 0],
      ],
    );
    const text = renderDependencyChanges(groups);
    assert.match(
      text,
      /Direct development dependencies \| ⚪ 0 \| 🟢 −1 \| ⚪ 0 \| \*\*🟢 −1\*\*/,
    );
    assert.match(
      text,
      /Direct runtime dependencies \| 🔵 \+1 \| 🟢 −1 \| 🟡 1 \| \*\*⚪ 0\*\*/,
    );
    assert.match(text, /Colours indicate change types, not dependency quality/);
    assert.match(text, /fictional \| \^1 \| \^2/);
    assert.match(text, /node_modules\/fictional \| 1 \| 2/);
    assert.match(text, /must not be added together/);
    assert.match(text, /do not measure production Docker pruning/);
  });
  it('handles empty inventories, additions and hostile Markdown as data', () => {
    const empty = { manifest: {}, lock: {} };
    assert.match(
      renderDependencyChanges(summariseDependencies(empty, empty)),
      /No dependency changes/,
    );
    const text = renderDependencyChanges(
      summariseDependencies(empty, {
        manifest: { dependencies: { '<script>|`\n': '1' } },
        lock: {},
      }),
    );
    assert.match(text, /\+1/);
    assert.match(text, /\*\*🔵 \+1\*\*/);
    assert.ok(text.includes('&#60;script&#62;&#124;&#96;&#10;'));
    assert.throws(
      () => collectDependencyChanges('invalid', 'head'),
      /commit SHAs/,
    );
    const many = Object.fromEntries(
      Array.from({ length: 101 }, (_, index) => [`fictional-${index}`, '1']),
    );
    assert.match(
      renderDependencyChanges(
        summariseDependencies(empty, {
          manifest: { dependencies: many },
          lock: {},
        }),
      ),
      /first 100 of 101/,
    );
  });
  it('omits zero-change tables and clears stale details on refresh', () => {
    const dependencies = summariseDependencies(before, before);
    const text = renderDependencyChanges(dependencies);
    assert.strictEqual(text, '### Dependencies\n\nNo dependency changes.');
    assert.doesNotMatch(text, /\| Category|<details>|Dependency details/);
    const initial = updateLineChangesComment('Coverage: 100%\n', {
      ...summariseNumstat(''),
      dependencies: summariseDependencies(before, after),
    });
    const refreshed = updateLineChangesComment(initial, {
      ...summariseNumstat(''),
      dependencies,
    });
    assert.match(refreshed, /Coverage: 100%/);
    assert.match(refreshed, /No dependency changes/);
    assert.doesNotMatch(
      refreshed,
      /\| Category \| Added \| Removed \| Updated|Dependency details/,
    );
    assert.strictEqual(refreshed.split('### Dependencies').length, 2);
  });
  it('refreshes the existing section without duplicating it or losing coverage', () => {
    const summary = {
      ...summariseNumstat(''),
      dependencies: summariseDependencies(before, after),
    };
    const first = updateLineChangesComment('Coverage: 100%\n', summary);
    const second = updateLineChangesComment(first, summary);
    assert.strictEqual(second.split('### Dependencies').length, 2);
    assert.match(second, /Coverage: 100%/);
    assert.match(renderLineChanges(summary), /Dependency details/);
    // The trusted workflow still uses main's older line-only renderer until
    // this PR merges. Its refresh must leave the new dependency section intact.
    const legacyRefresh = second.replace(
      /<!-- trustroots-line-changes:start -->[\s\S]*?<!-- trustroots-line-changes:end -->/,
      renderLineChanges(summariseNumstat('')),
    );
    assert.match(legacyRefresh, /Dependency details/);
    const refreshed = updateLineChangesComment(legacyRefresh, summary);
    assert.strictEqual(refreshed.split('### Dependencies').length, 2);
    assert.match(refreshed, /Coverage: 100%/);
    for (const includeCoverage of [true, false]) {
      const output = buildMarkdown([], {
        lineChanges: summary,
        includeCoverage,
      });
      assert.match(output, /### Dependencies/);
      assert.match(output, /Installed inventory unavailable/);
    }
  });
  it('compares commits with missing manifest and lockfile inventories', () => {
    const { directory, shas } = fixtureRepository([
      { 'README.md': 'Fixture repository\n' },
      {
        'package.json': JSON.stringify({ dependencies: { fictional: '1' } }),
        'package-lock.json': JSON.stringify({
          packages: { 'node_modules/fictional': { version: '1' } },
        }),
      },
      { 'package.json': null, 'package-lock.json': null },
    ]);
    const [base, head, removed] = shas;
    try {
      assert.strictEqual(
        collectDependencyChanges(base, head, directory)[0].added,
        1,
      );
      assert.strictEqual(
        collectDependencyChanges(head, removed, directory)[2].removed,
        1,
      );
      assert.throws(
        () => collectDependencyChanges(undefined, head, directory),
        /commit SHAs/,
      );
    } finally {
      fs.rmSync(directory, { recursive: true, force: true });
    }
  });
  it('connects the actual image inventory to the summary artifact download', () => {
    const root = path.resolve(import.meta.dirname, '../../../../..');
    const workflow = parseYaml(
      fs.readFileSync(path.join(root, '.github/workflows/test.yml'), 'utf8'),
    ) as { jobs: Record<string, WorkflowJob> };
    const image = workflow.jobs['build-production-image'];
    const summary = workflow.jobs['coverage-summary'];
    assert.ok(summary.needs.includes('build-production-image'));
    const inventoryStep = image.steps.find(
      (step: WorkflowStep) =>
        step.name === 'Inventory installed production dependencies',
    );
    assert.ok(inventoryStep?.run);
    assert.match(
      inventoryStep.run,
      /docker run --rm -i --network none --entrypoint node trustroots:pr/,
    );
    assert.match(
      inventoryStep.run,
      /< scripts\/ci\/production-dependencies.cts > coverage\/production\/dependencies.json/,
    );
    assert.match(
      inventoryStep.run,
      /--input-type=commonjs-typescript - --inventory-stdin </,
    );
    assert.ok(
      image.steps.find(
        (step: WorkflowStep) =>
          step.with && step.with.name === 'production-dependencies',
      ),
    );
    assert.ok(
      summary.steps.find(
        (step: WorkflowStep) =>
          step.with &&
          step.with.name === 'production-dependencies' &&
          step.with.path === 'coverage/production',
      ),
    );
  });
  it('reads resolved entries from a pnpm lockfile and treats version changes as updates', () => {
    const lockfile = (packages: string) =>
      `lockfileVersion: '9.0'\n\nimporters:\n\n  .:\n    dependencies:\n      fictional:\n        specifier: 1.0.0\n        version: 1.0.0\n\npackages:\n\n${packages}\nsnapshots:\n\n  fictional@1.0.0: {}\n`;
    const { directory, shas } = fixtureRepository([
      {
        'pnpm-lock.yaml': lockfile(
          "  fictional@1.0.0:\n    resolution: {integrity: sha512-x}\n\n  '@example/scoped@2.0.0':\n    resolution: {integrity: sha512-y}\n",
        ),
      },
      {
        'pnpm-lock.yaml': lockfile(
          "  fictional@1.0.0:\n    resolution: {integrity: sha512-x}\n\n  fictional@2.0.0:\n    resolution: {integrity: sha512-z}\n\n  '@example/scoped@2.0.0':\n    resolution: {integrity: sha512-y}\n\n  added@1.0.0:\n    resolution: {integrity: sha512-w}\n",
        ),
      },
    ]);
    try {
      const [, , resolved] = collectDependencyChanges(
        shas[0],
        shas[1],
        directory,
      ) as DependencyGroup[];
      assert.deepStrictEqual(
        resolved.changes.map(({ name, before, after }) => [
          name,
          before,
          after,
        ]),
        [
          ['added', undefined, '1.0.0'],
          ['fictional', '1.0.0', '1.0.0, 2.0.0'],
        ],
      );
    } finally {
      fs.rmSync(directory, { recursive: true, force: true });
    }
  });
  it('inventories the real packages in a pnpm virtual store once, ignoring symlinks', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'fictional-pnpm-'));
    try {
      for (const [location, name, version] of [
        [
          'node_modules/.pnpm/fictional@1.0.0/node_modules/fictional',
          'fictional',
          '1.0.0',
        ],
        [
          'node_modules/.pnpm/@example+scoped@2.0.0/node_modules/@example/scoped',
          '@example/scoped',
          '2.0.0',
        ],
      ] as [string, string, string][]) {
        fs.mkdirSync(path.join(root, location), { recursive: true });
        fs.writeFileSync(
          path.join(root, location, 'package.json'),
          JSON.stringify({ name, version }),
        );
      }
      fs.symlinkSync(
        '.pnpm/fictional@1.0.0/node_modules/fictional',
        path.join(root, 'node_modules/fictional'),
      );
      fs.symlinkSync(
        '../../@example+scoped@2.0.0/node_modules/@example/scoped',
        path.join(
          root,
          'node_modules/.pnpm/fictional@1.0.0/node_modules/scoped',
        ),
      );
      assert.deepStrictEqual(
        collectInstalledPackages(root).map(
          ({ name, version }: { name: string; version: string }) => [
            name,
            version,
          ],
        ),
        [
          ['@example/scoped', '2.0.0'],
          ['fictional', '1.0.0'],
        ],
      );
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it('inventories actual nested and scoped installations, including duplicate versions', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'fictional-installed-'));
    try {
      assert.deepStrictEqual(collectInstalledPackages(root), []);
      for (const [location, name, version] of [
        ['node_modules/fictional', 'fictional', '1'],
        ['node_modules/@example/scoped', '@example/scoped', '2'],
        [
          'node_modules/@example/scoped/node_modules/fictional',
          'fictional',
          '1',
        ],
      ] as [string, string, string][]) {
        fs.mkdirSync(path.join(root, location), { recursive: true });
        fs.writeFileSync(
          path.join(root, location, 'package.json'),
          JSON.stringify({ name, version }),
        );
      }
      fs.mkdirSync(path.join(root, 'node_modules/.bin'));
      fs.writeFileSync(path.join(root, 'node_modules/README'), 'ignored');
      fs.writeFileSync(
        path.join(root, 'node_modules/.package-lock.json'),
        '{}',
      );
      const inventory = { packages: collectInstalledPackages(root) };
      assert.strictEqual(inventory.packages.length, 3);
      const output = renderProductionInventory(inventory);
      assert.match(output, /package paths \| 3/);
      assert.match(output, /name\/version pairs \| 2/);
      assert.match(output, /No previous-image comparison/);
      const script = path.resolve(
        import.meta.dirname,
        '../../../../../scripts/ci/production-dependencies.cts',
      );
      // These subprocesses test the executable's plain Node CLI modes. Avoid
      // inheriting preloaded modules so each child starts quickly.
      const childEnv = { ...process.env, NODE_OPTIONS: '' };
      assert.deepStrictEqual(
        JSON.parse(
          execFileSync(process.execPath, [script], {
            cwd: root,
            encoding: 'utf8',
            env: childEnv,
          }),
        ),
        inventory,
      );
      assert.deepStrictEqual(
        JSON.parse(
          execFileSync(process.execPath, ['-', '--inventory-stdin'], {
            cwd: root,
            input: fs.readFileSync(script, 'utf8'),
            encoding: 'utf8',
            env: childEnv,
          }),
        ),
        inventory,
      );
      assert.deepStrictEqual(
        JSON.parse(
          execFileSync(
            process.execPath,
            ['--input-type=commonjs-typescript', '-', '--inventory-stdin'],
            {
              cwd: root,
              input: fs.readFileSync(script, 'utf8'),
              encoding: 'utf8',
              env: childEnv,
            },
          ),
        ),
        inventory,
      );
      assert.match(
        buildMarkdown([], {
          includeCoverage: false,
          lineChanges: summariseNumstat(''),
          productionInventory: inventory,
        }),
        /package paths \| 3/,
      );
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });
});
