import { spawn, type ChildProcess } from 'node:child_process';
import { watch } from 'node:fs';
import { join, matchesGlob } from 'node:path';
import { createInterface } from 'node:readline';
import assets from '../config/assets/default.mts';

const { allJS, config, views, workerJS } = assets.server;
const serverFiles = [...allJS, config];
const patterns = {
  server: [...serverFiles, views],
  worker: [...serverFiles, ...workerJS],
  lint: [
    '{modules,config,bin}/**/*.{js,mjs,mts,cjs,cts,ts,tsx}',
    'oxlint.config.ts',
  ],
  test: ['{modules,config}/**/*.{js,mjs,mts,cts}', 'server.js'],
};
type Task = keyof typeof patterns;

const ignored =
  /(^|[/\\])(node_modules|coverage|bower_components|\.git|\.nyc_output|\.sass-cache)([/\\]|$)/;

export function watches(task: Task, file: string): boolean {
  if (ignored.test(file)) return false;
  if (
    task === 'test' &&
    matchesGlob(file, 'modules/*/{client,tests/client}/**')
  )
    return false;
  // The server asset glob includes .cts, but neither runtime watches that extension.
  if ((task === 'server' || task === 'worker') && file.endsWith('.cts'))
    return false;
  return patterns[task].some(pattern => matchesGlob(file, pattern));
}

export function command(
  task: Task,
  host = process.env.TRUSTROOTS_NODE_INSPECT_HOST || '127.0.0.1',
): [string, ...string[]] {
  if (task === 'lint') return ['oxlint', '--quiet'];
  if (task === 'test') return [process.execPath, './scripts/test-server.cts'];
  const worker = task === 'worker';
  return [
    process.execPath,
    `--inspect=${host}:${worker ? 5859 : 5858}`,
    worker ? 'worker.mjs' : 'server.js',
  ];
}

function run(task: Task) {
  const [executable, ...args] = command(task);
  const controller = new AbortController();
  let child: ChildProcess | undefined;
  let timer: NodeJS.Timeout | undefined;
  let restarting = false;

  function start() {
    child = spawn(executable, args, { stdio: 'inherit' });
    child.on('error', error => console.error(error.message));
    child.on('close', code => {
      child = undefined;
      if (controller.signal.aborted) return;
      if (restarting) {
        restarting = false;
        start();
      } else if (code !== 0) {
        console.error(`[${task}] Script crashed. Waiting for changes.`);
      }
    });
  }

  function restart() {
    clearTimeout(timer);
    timer = setTimeout(() => {
      if (!child) return start();
      // Wait for the old process to release its ports and database before restarting.
      if (!restarting) {
        restarting = true;
        child.kill();
      }
    }, 100);
  }

  // Watch the root non-recursively so atomic saves of entry files keep working.
  const directories = ['.', 'modules', 'config'];
  if (task === 'lint') directories.push('bin');
  if (task === 'server' || task === 'worker') directories.push('layers/server');
  for (const dir of directories) {
    watch(
      dir,
      { recursive: dir !== '.', ignore: ignored, signal: controller.signal },
      (_, file) => {
        if (file && watches(task, join(dir, file))) restart();
      },
    );
  }

  const input = process.stdin.isTTY
    ? createInterface({ input: process.stdin })
    : undefined;
  input?.on('line', line => {
    if (line.trim() === 'rs') restart();
  });
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) {
    process.once(signal, () => {
      controller.abort();
      input?.close();
      clearTimeout(timer);
      child?.kill(signal);
    });
  }
  start();
}

if (import.meta.main) {
  const task = process.argv[2];
  if (!Object.hasOwn(patterns, task))
    throw new Error(`Unknown watch task: ${task}`);
  run(task as Task);
}
