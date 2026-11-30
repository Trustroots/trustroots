import assert from 'node:assert/strict';
import { createNativeThumbnails } from './avatar-processing.server.image.mts';

assert.ok(process.send && process.disconnect, 'Avatar worker requires IPC.');
const disconnect = process.disconnect.bind(process);

const [sourcePath, stageDir] = process.argv.slice(2);
try {
  await createNativeThumbnails(sourcePath, stageDir);
  disconnect();
} catch (error) {
  process.exitCode = 1;
  const message =
    error instanceof Error ? error.message : 'Avatar processing failed.';
  process.send(message, disconnect);
}
