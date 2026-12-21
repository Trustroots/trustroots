import assert from 'node:assert/strict';
import { globSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { ServerModule } from '../../modules/core/server/server-module.mts';

/** Every file in the module's `routes/` is registered once, in file order. */
export function assertRegistersEveryRouteFile({
  directory,
}: ServerModule<never>) {
  const source = readFileSync(join(directory, 'index.mts'), 'utf8');
  const registered = Array.from(
    source.matchAll(/await import\(\s*'\.\/routes\/([^']+)'/g),
    ([, file]) => file,
  );
  assert.deepEqual(
    registered,
    globSync('*', { cwd: join(directory, 'routes') }).sort(),
  );
}
