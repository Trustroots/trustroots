import { expect } from 'vitest';
import fs from 'fs';
import os from 'os';
import path from 'path';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import {
  // @ts-expect-error CommonJS script exports are invisible to TypeScript
  areaLabel,
  // @ts-expect-error CommonJS script exports are invisible to TypeScript
  buildMarkdown,
  // @ts-expect-error CommonJS script exports are invisible to TypeScript
  formatDate,
  // @ts-expect-error CommonJS script exports are invisible to TypeScript
  formatDuration,
  // @ts-expect-error CommonJS script exports are invisible to TypeScript
  marker,
  // @ts-expect-error CommonJS script exports are invisible to TypeScript
  readLanes,
  // @ts-expect-error CommonJS script exports are invisible to TypeScript
  renderE2eAreaTable,
  // @ts-expect-error CommonJS script exports are invisible to TypeScript
  renderOverviewTable,
} from './../../../../../scripts/coverage/generate-pr-summary.cts';
import {
  // @ts-expect-error CommonJS script exports are invisible to TypeScript
  summariseNumstat,
  // @ts-expect-error CommonJS script exports are invisible to TypeScript
  updateLineChangesComment,
} from './../../../../../scripts/coverage/line-changes.cts';
// @ts-expect-error CommonJS script exports are invisible to TypeScript
import { summariseDependencies } from './../../../../../scripts/coverage/dependency-changes.cts';

describe('Coverage PR summary unit tests', () => {
  const clientLane = {
    name: 'client',
    label: 'Client',
    kind: 'coverage',
    status: 'passed',
    generatedAt: '2026-07-03T19:29:00.000Z',
    artifactName: 'coverage-client',
    durationMs: 83000,
    metrics: {
      statements: { current: 100 },
      branches: { current: 99.95 },
      functions: { current: 100 },
      lines: { current: 100 },
    },
  };
  const e2eLane = {
    name: 'e2e',
    label: 'End-to-end',
    kind: 'test',
    status: 'passed',
    generatedAt: '2026-07-03T19:23:00.000Z',
    artifactName: 'playwright-report',
    e2eMetrics: {
      testValues: {
        total: { current: 136 },
        passed: { current: 136 },
        passRate: { current: 100 },
      },
      featureValues: {
        featureCoverage: { current: 100 },
        scenarioCoverage: { current: 100 },
      },
      durationMs: 252000,
      byArea: {
        Messages: { total: 6, passed: 6, failed: 0, skipped: 0 },
        Other: { total: 1, passed: 1, failed: 0, skipped: 0 },
      },
      definedAreaCount: 8,
      greenAreaCount: 7,
      activeFeatureCount: 97,
      coveredFeatureCount: 97,
      requiredScenarioCount: 236,
      coveredScenarioCount: 236,
    },
  };

  describe('formatting helpers', () => {
    it('formats UTC dates and durations for markdown', () => {
      expect(formatDate('2026-07-03T19:29:00.000Z')).toBe(
        '2026-07-03 19:29 UTC',
      );
      expect(formatDuration(252000)).toBe('4m 12s');
    });

    it('labels Other as unmapped specs', () => {
      expect(areaLabel('Other')).toBe('Other (unmapped specs)');
      expect(areaLabel('Messages')).toBe('Messages');
    });
  });

  describe('readLanes', () => {
    it('reads available lane JSON files in suite order', () => {
      const dir = fs.mkdtempSync(
        path.join(os.tmpdir(), 'trustroots-pr-summary-'),
      );
      try {
        fs.writeFileSync(
          path.join(dir, 'e2e.json'),
          `${JSON.stringify(e2eLane)}\n`,
        );
        fs.writeFileSync(
          path.join(dir, 'client.json'),
          `${JSON.stringify(clientLane)}\n`,
        );

        expect(
          readLanes(dir).map((lane: { name: string }) => lane.name),
        ).toEqual(['client', 'e2e']);
      } finally {
        fs.rmSync(dir, { recursive: true, force: true });
      }
    });
  });

  describe('renderOverviewTable', () => {
    it('renders coverage and end-to-end lanes', () => {
      const table = renderOverviewTable([clientLane, e2eLane]);

      expect(table).toContain('<table>');
      expect(table).toContain('<th>Result</th>');
      expect(table).toContain('<td>Client</td>');
      expect(table).toContain('<td>✅ Passed</td>');
      expect(table).toContain('2026-07-03 19:29 UTC<br>Duration 1m 23s');
      expect(table).toContain(
        '<pre>Statements  🟢 100.00%\nBranches    🟡 99.95%',
      );
      expect(table).toContain(
        'Functions   🟢 100.00%\nLines       🟢 100.00%</pre>',
      );
      expect(table).toContain(
        '<pre>Tests              🟢 136/136\nPass rate          🟢 100.00%',
      );
      expect(table).toContain('Areas              🟡 7/8');
      expect(table).toContain('Features           🟢 97/97');
      expect(table).toContain('Scenario coverage  🟢 100.00%</pre>');
      expect(table).toContain('2026-07-03 19:23 UTC<br>Duration 4m 12s');
      expect(table).toContain('<code>coverage-client</code>');
    });
  });

  describe('renderE2eAreaTable', () => {
    it('renders mapped areas and unmapped specs', () => {
      const table = renderE2eAreaTable(e2eLane);

      expect(table).toContain('| Messages | ✅ Passed | 6 | 0 | 6 |');
      expect(table).toContain(
        '| Other (unmapped specs) | ✅ Passed | 1 | 0 | 1 |',
      );
      expect(table).toContain('| **Total** |  | **7** | **0** | **7** |');
    });

    it('escapes backslashes and every pipe in area labels', () => {
      const lane = {
        ...e2eLane,
        e2eMetrics: {
          ...e2eLane.e2eMetrics,
          byArea: {
            'API\\|Billing||Alerts': {
              total: 2,
              passed: 2,
              failed: 0,
              skipped: 0,
            },
          },
        },
      };

      expect(renderE2eAreaTable(lane)).toContain(
        '| API\\\\\\|Billing\\|\\|Alerts | ✅ Passed | 2 | 0 | 2 |',
      );
    });
  });

  describe('buildMarkdown', () => {
    it('hides the visible coverage table only when every recorded suite passed', () => {
      const passing = buildMarkdown([clientLane, e2eLane]);
      const visible = passing.slice(0, passing.indexOf('<details>'));
      assert.match(visible, /Coverage status: \*\*✅ Passed\*\*/);
      assert.doesNotMatch(visible, /<table>/);
      assert.match(passing.slice(passing.indexOf('<details>')), /<table>/);
      for (const status of ['failed', 'blocked', 'skipped', 'unknown']) {
        const output = buildMarkdown([clientLane, { ...e2eLane, status }]);
        assert.match(output.slice(0, output.indexOf('<details>')), /<table>/);
      }
      assert.doesNotMatch(
        buildMarkdown([]),
        /Coverage status: \*\*✅ Passed\*\*/,
      );
    });
    it('keeps sections ordered and refreshes changes without breaking folded details', () => {
      const lineChanges = {
        ...summariseNumstat('2\t0\tREADME.md\0'),
        dependencies: summariseDependencies(
          { manifest: {}, lock: {} },
          { manifest: { dependencies: { fictional: '1' } }, lock: {} },
        ),
      };
      const markdown = buildMarkdown([clientLane, e2eLane], {
        lineChanges,
        productionInventory: { packages: [] },
      });
      const headings = [
        'Tests and coverage',
        'Line changes',
        'Dependencies',
        'CI timings',
        'Reports',
      ];
      const positions = headings.map(heading =>
        markdown.search(new RegExp(`(?:### |<h3>)${heading}`)),
      );
      assert.ok(
        positions.every(
          (position, index) =>
            position >= 0 && (!index || position > positions[index - 1]),
        ),
      );
      const refreshed = updateLineChangesComment(
        updateLineChangesComment(markdown, lineChanges),
        lineChanges,
      );
      assert.equal(refreshed, markdown);
      assert.equal(
        (refreshed.match(/<details>/g) || []).length,
        (refreshed.match(/<\/details>/g) || []).length,
      );
      assert.equal((refreshed.match(/### Dependencies/g) || []).length, 1);
      assert.match(
        refreshed,
        /<summary>Production image dependencies<\/summary>/,
      );
      assert.match(refreshed, /<summary>End-to-end areas<\/summary>/);
    });

    it('keeps problems visible outside disclosures and escapes diagnostic text', () => {
      for (const status of ['failed', 'blocked', 'skipped', 'unknown']) {
        const markdown = buildMarkdown([
          { ...clientLane, status, message: 'Example <failure> & details' },
        ]);
        const visible = markdown.slice(0, markdown.indexOf('<details>'));
        assert.match(visible, /Example &lt;failure&gt; &amp; details/);
        assert.ok(
          visible.includes(status.charAt(0).toUpperCase() + status.slice(1)),
        );
      }
      assert.match(buildMarkdown([]), /Coverage status: \*\*Unavailable\*\*/);
      const missing = renderOverviewTable(
        [{ name: 'e2e', kind: 'test' }],
        true,
      );
      assert.match(missing, /Metrics unavailable/);
      const docs = buildMarkdown([], { includeCoverage: false });
      assert.match(docs, /Coverage was not requested/);
      assert.doesNotMatch(docs, /Coverage status: \*\*Passing/);
      assert.match(docs, /Installed inventory unavailable/);
    });

    it('runs reporting and full coverage enforcement without installed dependencies', () => {
      const directory = fs.mkdtempSync(
        path.join(os.tmpdir(), 'fictional-reports-'),
      );
      try {
        fs.cpSync(
          path.resolve(import.meta.dirname, '../../../../../scripts/coverage'),
          path.join(directory, 'scripts/coverage'),
          { recursive: true },
        );
        fs.cpSync(
          path.resolve(import.meta.dirname, '../../../../../docs/_data'),
          path.join(directory, 'docs/_data'),
          { recursive: true },
        );
        fs.cpSync(
          path.resolve(import.meta.dirname, '../../../../../tooling/baselines'),
          path.join(directory, 'tooling/baselines'),
          { recursive: true },
        );
        for (const suite of ['client', 'server']) {
          const dir = path.join(directory, 'coverage', suite);
          fs.mkdirSync(dir, { recursive: true });
          fs.writeFileSync(
            path.join(dir, 'coverage-summary.json'),
            JSON.stringify({
              total: Object.fromEntries(
                ['statements', 'branches', 'functions', 'lines'].map(metric => [
                  metric,
                  { pct: 100 },
                ]),
              ),
            }),
          );
        }
        const run = (script: string, ...args: string[]) =>
          execFileSync(
            process.execPath,
            [
              path.join(directory, 'scripts/coverage', `${script}.cts`),
              ...args,
            ],
            {
              cwd: directory,
              encoding: 'utf8',
              env: {
                ...process.env,
                // Exercise the dependency-free CI path without preloading the
                // application's instrumenter into each reporting process.
                NODE_OPTIONS: '',
                NODE_PATH: '',
                PR_BASE_SHA: '',
                PR_HEAD_SHA: '',
              },
            },
          );
        run('generate-report');
        const markdown = run('generate-pr-summary');
        assert.ok(markdown.startsWith(`${marker}\n## Pull request overview`));
        assert.doesNotMatch(
          markdown,
          /Unsupported engine|Already up to date|Done in/,
        );
        assert.ok(
          fs.existsSync(path.join(directory, 'coverage-report/index.html')),
        );
        run('check-coverage', '--require-full');
      } finally {
        fs.rmSync(directory, { recursive: true, force: true });
      }
    });

    it('renders a sticky-comment friendly markdown summary', () => {
      const markdown = buildMarkdown([clientLane, e2eLane], {
        runUrl: 'https://github.com/Trustroots/trustroots/actions/runs/1',
      });

      expect(markdown.startsWith(marker)).toBe(true);
      expect(markdown).toContain('## Pull request overview');
      expect(markdown).toContain('Coverage status: **✅ Passed**');
      expect(markdown).toContain('[this workflow run]');
      expect(markdown).toContain('coverage-report');
    });

    it('marks blocked lanes as needing attention', () => {
      const markdown = buildMarkdown([
        clientLane,
        {
          ...e2eLane,
          status: 'blocked',
          message: 'End-to-end tests blocked by network permission.',
        },
      ]);

      expect(markdown).toContain('Coverage status: **Needs attention**');
    });

    it('marks failed feature coverage as needing attention', () => {
      const markdown = buildMarkdown([
        clientLane,
        {
          ...e2eLane,
          status: 'failed',
          message:
            'End-to-end feature coverage is below 100%: 246/247 scenarios covered.',
          e2eMetrics: {
            ...e2eLane.e2eMetrics,
            coveredFeatureCount: 97,
            activeFeatureCount: 98,
            coveredScenarioCount: 246,
            requiredScenarioCount: 247,
            featureValues: {
              featureCoverage: { current: 98.98 },
              scenarioCoverage: { current: 99.6 },
            },
          },
        },
      ]);

      expect(markdown).toContain('Coverage status: **Needs attention**');
      expect(markdown).toContain('<td>✗ Failed</td>');
      expect(markdown).toContain('Features           🟡 97/98');
      expect(markdown).toContain('Scenario coverage  🟡 99.60%');
    });
  });
});
