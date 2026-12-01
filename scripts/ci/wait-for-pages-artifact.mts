import { setTimeout as delay } from 'node:timers/promises';
import artifactClient from '@actions/artifact';

export async function waitForPagesArtifact(name: string) {
  // deploy-pages queries the runner's artifact service, which can see an
  // upload later than the REST API does.
  for (let attempt = 0; attempt < 12; attempt += 1) {
    if (attempt > 0) await delay(5_000);
    const { artifacts } = await artifactClient.listArtifacts();
    if (artifacts.filter(artifact => artifact.name === name).length === 1)
      return;
  }
  throw new Error(`Pages artifact ${name} did not become available.`);
}
