import { spawn } from 'node:child_process';

// Give each pnpm script its own process group so its shell and descendants
// receive the same shutdown signal, including when a sibling exits first.
const tasks = process.argv
  .slice(2)
  .map(name =>
    spawn('pnpm', ['run', name], { stdio: 'inherit', detached: true }),
  );

let stopping = false;
function shutdown(code: number) {
  if (stopping) return;
  stopping = true;
  process.exitCode = code;
  for (const task of tasks) {
    if (!task.pid) continue;
    try {
      process.kill(-task.pid, 'SIGTERM');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ESRCH') throw error;
    }
  }
}

for (const task of tasks) {
  task.on('error', error => {
    console.error(error.message);
    shutdown(1);
  });
  task.on('exit', code => shutdown(code ?? 1));
}
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) {
  process.on(signal, () => shutdown(0));
}
