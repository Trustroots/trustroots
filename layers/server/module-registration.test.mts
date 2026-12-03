import assert from 'node:assert/strict';
import { globSync } from 'node:fs';
import { dirname } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  getModelFiles,
  modules,
  routeModules,
} from './module-registration.mts';

const root = new URL('../../', import.meta.url);

function discover(pattern: string) {
  return globSync(pattern, { cwd: fileURLToPath(root) })
    .sort()
    .map(file => fileURLToPath(new URL(file, root)));
}

test('registers every server module definition', () => {
  assert.deepEqual(
    modules.map(({ directory }) => directory),
    discover('modules/*/server/index.mts').map(file => dirname(file)),
  );
});

test('loads every model file in startup order', () => {
  assert.deepEqual(
    getModelFiles(),
    discover('modules/*/server/models/**/*.{cjs,cts,mts}'),
  );
});

test('registers catch-all routes after every other module', () => {
  assert.deepEqual(
    routeModules.map(({ directory }) => directory),
    [
      ...discover('modules/!(core)/server/index.mts'),
      ...discover('modules/core/server/index.mts'),
    ].map(file => dirname(file)),
  );
});
