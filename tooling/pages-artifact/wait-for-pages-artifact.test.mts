import assert from 'node:assert/strict';
import { test } from 'node:test';
import artifactClient from '@actions/artifact';
import { waitForPagesArtifact } from './wait-for-pages-artifact.mts';

const site = { name: 'site', id: 1 };
const other = { name: 'other', id: 2 };
const replacement = { name: 'site', id: 3 };

for (const [scenario, listings] of [
  ['confirms an immediate match', [[site], [site]]],
  ['resets when the upload disappears', [[site], [], [site], [site]]],
  ['resets on duplicates', [[site], [site, replacement], [site], [site]]],
  ['resets on a changed ID', [[site], [replacement], [replacement]]],
  ['ignores unrelated artifacts', [[other], [site, other], [site]]],
] as const) {
  test(scenario, async t => {
    let calls = 0;
    t.mock.method(artifactClient, 'listArtifacts', async () => ({
      artifacts: listings[calls++] ?? [],
    }));
    const delays: number[] = [];
    await waitForPagesArtifact(site.name, async ms => {
      delays.push(ms);
    });
    assert.equal(calls, listings.length);
    assert.deepEqual(delays, Array(listings.length - 1).fill(5_000));
  });
}

test('times out if the Pages artifact is never stable', async t => {
  let calls = 0;
  t.mock.method(artifactClient, 'listArtifacts', async () => ({
    artifacts: ++calls % 2 === 0 ? [site] : [],
  }));
  await assert.rejects(
    waitForPagesArtifact(site.name, async () => {}),
    /Pages artifact site/,
  );
  assert.equal(calls, 12);
});
