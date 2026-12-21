import { vi } from 'vitest';
import assert from 'assert';
import proxyquire from './../../../../testutils/server/mock-module.mts';
import buildMetadata from './../../../../config/lib/build-metadata.mts';

type BuildMetadataValue =
  import('../../../../config/lib/build-metadata.mts').BuildMetadata;
type BuildMetadataService =
  typeof import('../../../../config/lib/build-metadata.mts').default;

describe('Build metadata helper', () => {
  const buildEnvironmentVariables = [
    'TRUSTROOTS_BUILD_BRANCH',
    'TRUSTROOTS_BUILD_COMMIT',
    'TRUSTROOTS_BUILD_COMMITTED_AT',
  ];
  const originalBuildEnvironment: Record<string, string | undefined> = {};

  beforeEach(() => {
    buildEnvironmentVariables.forEach(variable => {
      originalBuildEnvironment[variable] = process.env[variable];
      delete process.env[variable];
    });
  });

  afterEach(() => {
    buildEnvironmentVariables.forEach(variable => {
      if (originalBuildEnvironment[variable] === undefined) {
        delete process.env[variable];
      } else {
        process.env[variable] = originalBuildEnvironment[variable];
      }
    });
  });

  it('formats dates in UTC', () => {
    const date = new Date('2026-06-21T19:06:12+01:00');

    assert.strictEqual(
      buildMetadata.formatUtcDateTime(date),
      '2026-06-21 18:06',
    );
  });

  it('builds metadata from git log output', () => {
    const metadata = buildMetadata.buildMetadataFromGitLog(
      '7a1d63965692fdb3361d3fd9ad1a6a17fb391b92\n2026-06-21T19:06:12+01:00',
    );

    assert.deepStrictEqual(metadata, {
      commit: '7a1d63965692fdb3361d3fd9ad1a6a17fb391b92',
      shortCommit: '7a1d639',
      committedAt: '2026-06-21 18:06',
      commitUrl:
        'https://github.com/Trustroots/trustroots/commit/7a1d63965692fdb3361d3fd9ad1a6a17fb391b92',
    });
  });

  it('builds metadata with branch information', () => {
    const metadata = buildMetadata.buildMetadataFromGitLog(
      '7a1d63965692fdb3361d3fd9ad1a6a17fb391b92\n2026-06-21T19:06:12+01:00\ncodex/footer-polish',
    );

    assert.ok(metadata);
    assert.strictEqual(metadata.branch, 'codex/footer-polish');
  });

  it('normalizes refs branch information', () => {
    const metadata = buildMetadata.buildMetadataFromGitLog(
      '7a1d63965692fdb3361d3fd9ad1a6a17fb391b92\n2026-06-21T19:06:12+01:00',
      'refs/heads/main',
    );

    assert.ok(metadata);
    assert.strictEqual(metadata.branch, 'main');
  });

  it('builds metadata from the production image environment', () => {
    process.env.TRUSTROOTS_BUILD_COMMIT =
      '7a1d63965692fdb3361d3fd9ad1a6a17fb391b92';
    process.env.TRUSTROOTS_BUILD_COMMITTED_AT = '2026-06-21T19:06:12+01:00';
    process.env.TRUSTROOTS_BUILD_BRANCH = 'refs/heads/main';

    assert.deepStrictEqual(buildMetadata.buildMetadataFromEnvironment(), {
      commit: '7a1d63965692fdb3361d3fd9ad1a6a17fb391b92',
      shortCommit: '7a1d639',
      committedAt: '2026-06-21 18:06',
      commitUrl:
        'https://github.com/Trustroots/trustroots/commit/7a1d63965692fdb3361d3fd9ad1a6a17fb391b92',
      branch: 'main',
    });
  });

  it('uses production image metadata without running git', async () => {
    process.env.TRUSTROOTS_BUILD_COMMIT =
      '7a1d63965692fdb3361d3fd9ad1a6a17fb391b92';
    process.env.TRUSTROOTS_BUILD_COMMITTED_AT = '2026-06-21T19:06:12+01:00';
    const execFile = vi.fn();
    const { default: environmentBuildMetadata } = await proxyquire<{
      default: BuildMetadataService;
    }>(
      new URL('./../../../../config/lib/build-metadata.mts', import.meta.url),
      {
        child_process: { execFile },
      },
    );

    await new Promise<void>(resolve =>
      environmentBuildMetadata.getBuildMetadata(
        (metadata: BuildMetadataValue | false) => {
          assert.ok(metadata);
          assert.strictEqual(metadata.shortCommit, '7a1d639');
          assert.strictEqual(execFile.mock.calls.length > 0, false);
          resolve();
        },
      ),
    );
  });

  it('returns false for incomplete metadata', () => {
    assert.strictEqual(buildMetadata.buildMetadataFromGitLog(''), false);
    assert.strictEqual(
      buildMetadata.buildMetadataFromGitLog('7a1d639\nnot-a-date'),
      false,
    );
    process.env.TRUSTROOTS_BUILD_COMMIT = '7a1d639';
    assert.strictEqual(buildMetadata.buildMetadataFromEnvironment(), false);
  });
});
