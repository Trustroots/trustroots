import { setTimeout as delay } from 'node:timers/promises';
import artifactClient from '@actions/artifact';

export async function waitForPagesArtifact(
  name: string,
  sleep: (ms: number) => Promise<void> = delay,
) {
  // The runner can list a new upload and then omit it on the next read.
  // Confirm the same unique match before deploy-pages does its own lookup.
  let previousId: number | undefined;
  for (let attempt = 0; attempt < 12; attempt += 1) {
    if (attempt > 0) await sleep(5_000);
    const { artifacts } = await artifactClient.listArtifacts();
    const matches = artifacts.filter(artifact => artifact.name === name);
    const id = matches.length === 1 ? matches[0].id : undefined;
    if (id !== undefined && id === previousId) return;
    previousId = id;
  }
  throw new Error(
    `Pages artifact ${name} was not visible in two consecutive checks.`,
  );
}
