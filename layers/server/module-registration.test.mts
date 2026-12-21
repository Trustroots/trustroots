import assert from 'node:assert/strict';
import { globSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { getModelFiles, routeModules } from './module-registration.mts';

const root = new URL('../../', import.meta.url);

function discover(pattern: string) {
  return globSync(pattern, { cwd: fileURLToPath(root) })
    .sort()
    .map(file => fileURLToPath(new URL(file, root)));
}

function getRouteFiles() {
  return routeModules.flatMap(({ directory }) =>
    Array.from(
      readFileSync(join(directory, 'index.mts'), 'utf8').matchAll(
        /await import\(\s*'\.\/(routes\/[^']+)'/g,
      ),
      ([, file]) => join(directory, file),
    ),
  );
}

test('server entries include every model file in startup order', () => {
  assert.deepEqual(
    getModelFiles(),
    discover('modules/*/server/models/**/*.{cjs,cts,mts}'),
  );
});

test('server entries include every route registrar and put the core catch-all last', () => {
  assert.deepEqual(getRouteFiles(), [
    ...discover('modules/!(core)/server/routes/**/*.{cjs,cts,mts}'),
    ...discover('modules/core/server/routes/**/*.{cjs,cts,mts}'),
  ]);
});
