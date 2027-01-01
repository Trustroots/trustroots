import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { command, watches } from './watch.mts';

test('watch tasks retain their own paths, extensions and exclusions', () => {
  const cases: Record<string, string> = {
    'server.js': 'server worker test',
    'worker.mjs': 'worker',
    'layers/server/app.mts': 'server worker',
    'config/env/local.js': 'server worker lint test',
    'config/app.cts': 'lint test',
    'modules/a/server/views/page.html': 'server',
    'modules/a/server/views/nested/page.html': '',
    'modules/a/server/jobs/job.mts': 'server worker lint test',
    'modules/a/server/lib.cjs': 'server worker lint',
    'modules/a/server/lib.cts': 'lint test',
    'modules/a/client/api.mts': 'lint',
    'modules/a/tests/client/api.mts': 'lint',
    'modules/a/tests/server/api.mts': 'lint test',
    'modules/a/node_modules/pkg/x.js': '',
    'modules/a/client/App.tsx': 'lint',
    'bin/tool.mts': 'lint',
    'oxlint.config.ts': 'lint',
    'scripts/other.mts': '',
  };
  const tasks = ['server', 'worker', 'lint', 'test'] as const;
  for (const [file, expected] of Object.entries(cases)) {
    assert.equal(
      tasks.filter(task => watches(task, file)).join(' '),
      expected,
      file,
    );
  }
  assert.deepEqual(command('server', '127.0.0.1'), [
    process.execPath,
    '--inspect=127.0.0.1:5858',
    'server.js',
  ]);
  assert.deepEqual(command('worker', '0.0.0.0'), [
    process.execPath,
    '--inspect=0.0.0.0:5859',
    'worker.mjs',
  ]);
});

function fixture(t: TestContext, script: string, ...args: string[]) {
  const cwd = mkdtempSync(join(tmpdir(), 'trustroots-watch-'));
  t.after(() => rmSync(cwd, { force: true, recursive: true }));
  const file = (name: string) => join(cwd, name);
  function run() {
    const child = spawn(
      process.execPath,
      [join(import.meta.dirname, script), ...args],
      { cwd, stdio: 'ignore' },
    );
    const exited = once(child, 'exit');
    t.after(async () => {
      child.kill();
      await exited;
    });
    return { child, exited };
  }
  return { file, run };
}

test(
  'restarts on a server test edit, waits for shutdown and recovers after failure',
  { skip: process.platform === 'win32' },
  async t => {
    const { file, run } = fixture(t, 'watch.mts', 'test');
    for (const dir of ['modules/a/tests/server', 'config', 'scripts'])
      mkdirSync(file(dir), { recursive: true });
    writeFileSync(
      file('scripts/test-server.cts'),
      `
    const fs = require('node:fs');
    const log = value => fs.appendFileSync('events', value);
    if(!fs.existsSync('events')) { log('failed'); process.exit(1); }
    process.on('SIGTERM', () => setTimeout(() => {log(':stop'); process.exit(0);}, 100));
    setInterval(() => {}, 1000);
    log(':start');
  `,
    );
    const { child, exited } = run();
    const expectEvents = (value: string) =>
      t.waitFor(
        () => assert.equal(readFileSync(file('events'), 'utf8'), value),
        {
          timeout: 10000,
        },
      );
    await expectEvents('failed');
    const source = file('modules/a/tests/server/test.mts');
    writeFileSync(source, 'initial');
    await expectEvents('failed:start');
    writeFileSync(source, 'edit');
    await expectEvents('failed:start:stop:start');
    child.kill();
    await exited;
    await expectEvents('failed:start:stop:start:stop');
  },
);

test(
  'a failed development task shuts down its running sibling through pnpm',
  { skip: process.platform === 'win32' },
  async t => {
    const { file, run } = fixture(t, 'start-development.mts', 'serve', 'fail');
    writeFileSync(
      file('package.json'),
      JSON.stringify({
        scripts: { serve: 'node serve.cjs', fail: 'node fail.cjs' },
      }),
    );
    writeFileSync(
      file('serve.cjs'),
      `
    const fs = require('node:fs');
    process.on('SIGTERM', () => { fs.writeFileSync('stopped',''); process.exit(0); });
    fs.writeFileSync('ready','');
    setTimeout(() => process.exit(2),15000);
  `,
    );
    writeFileSync(
      file('fail.cjs'),
      `
    setInterval(() => { if(require('node:fs').existsSync('ready')) process.exit(1); }, 20);
    setTimeout(() => process.exit(2),15000);
  `,
    );
    const { exited } = run();
    const [code] = await exited;
    assert.equal(code, 1);
    await t.waitFor(() => assert.ok(existsSync(file('stopped'))));
  },
);
