import { expect } from 'vitest';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
// @ts-expect-error CommonJS script exports are invisible to TypeScript
import { renderReportShell } from './../../../../../scripts/coverage/generate-report.cts';

const analytics = JSON.parse(
  fs.readFileSync(
    path.resolve(
      import.meta.dirname,
      '../../../../../docs/_data/analytics.json',
    ),
    'utf8',
  ),
);
const teamLinks: {
  header: Array<{ href: string; label: string }>;
  repository: { href: string; label: string };
} = JSON.parse(
  fs.readFileSync(
    path.resolve(
      import.meta.dirname,
      '../../../../../docs/_data/team_links.json',
    ),
    'utf8',
  ),
);

describe('Coverage report HTML', () => {
  const metadata = {
    branch: 'main',
    branchUrl: 'https://github.com/Trustroots/trustroots/tree/main',
    commit: '1234567890abcdef',
    commitUrl:
      'https://github.com/Trustroots/trustroots/commit/1234567890abcdef',
    generatedAtDisplay: '2026-07-05 12:00',
    isGitHubActions: true,
    runUrl: 'https://github.com/Trustroots/trustroots/actions/runs/1',
  };

  it('includes the team guide first-party Umami analytics script', () => {
    const html = renderReportShell(metadata, {});

    expect(html).toContain(`src="${analytics.scriptSrc}"`);
    expect(html).toContain(`data-website-id="${analytics.websiteId}"`);
  });

  it('renders team guide links from shared data', () => {
    const html = renderReportShell(metadata, {});

    teamLinks.header.forEach(link => {
      expect(html).toContain(`<a href="${link.href}">${link.label}</a>`);
    });
    expect(html).toContain(`href="${teamLinks.repository.href}"`);
  });

  it('sets intrinsic dimensions on GitHub icons for reader modes', () => {
    const html = renderReportShell(metadata, {});

    expect(html).toMatch(
      /class="github-icon"[\s\S]*?viewBox="0 0 16 16"[\s\S]*?width="16"[\s\S]*?height="16"/,
    );
  });

  it('emits parseable inline JavaScript', () => {
    const html = renderReportShell(metadata, {});
    const scripts = Array.from(
      html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script(?:\s[^>]*)?>/gi),
      ([, source]) => source.trim(),
    ).filter(Boolean);

    expect(scripts).not.to.be.empty;
    for (const script of scripts) {
      execFileSync(process.execPath, ['--check', '--input-type=commonjs'], {
        input: script,
      });
    }
  });

  it('includes the CI timing snapshot in the HTML overview', () => {
    const html = renderReportShell(
      metadata,
      {},
      {
        collectedAt: '2026-01-01T00:01:00Z',
        workflows: [
          {
            name: 'Tests',
            url: 'https://github.com/example/project/actions/runs/1',
            startedAt: '2026-01-01T00:00:00Z',
            jobs: [],
          },
        ],
      },
    );
    expect(html).toContain('<h3>CI timings</h3>');
    expect(html).toContain('Elapsed to snapshot: 1m 00s');
  });
});
