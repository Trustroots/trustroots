import { expect } from 'vitest';
import assert from 'assert';
import { spawnSync } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';
import {
  AREA_BY_SPEC,
  DEFINED_AREAS,
  areaForSpec,
  computeAreaCoverage,
} from './../../../../../scripts/e2e/areas.mts';
import {
  annotateFeature,
  featureAnnotation,
  parseFeatureAnnotation,
  summarizeFeatureCoverage,
  validateFeatureManifest,
} from './../../../../../scripts/e2e/feature-coverage-summary.mts';
import {
  featureCoverageIncomplete,
  summarizeReport,
} from './../../../../../scripts/e2e/summarize-results.mts';
import {
  // @ts-expect-error CommonJS script exports are invisible to TypeScript
  buildE2eMetrics,
  // @ts-expect-error CommonJS script exports are invisible to TypeScript
  resolveE2eLaneMessage,
  // @ts-expect-error CommonJS script exports are invisible to TypeScript
  resolveE2eLaneStatus,
} from './../../../../../scripts/coverage/generate-report.cts';
import istanbulCoverage from 'istanbul-lib-coverage';
import { summarizeMap } from './../../../../../scripts/e2e/merge-js-coverage.mts';

const { createCoverageMap } = istanbulCoverage;

type TestAnnotation = { type: string; description?: string };
type TestCase = {
  annotations: TestAnnotation[];
  results: Array<{ status: string; annotations: TestAnnotation[] }>;
};
type TestSpec = {
  file: string;
  title: string;
  annotations?: TestAnnotation[];
  tests: TestCase[];
};

function reportWithSpecs(specs: TestSpec[]) {
  return {
    suites: [
      {
        specs,
        suites: [],
      },
    ],
  } as never;
}

function testCase(
  status: string,
  annotations: TestAnnotation[] = [],
): TestCase {
  return {
    annotations,
    results: [{ status, annotations: [] }],
  };
}

function spec(file: string, title: string, tests: TestCase[]): TestSpec {
  return {
    file,
    title,
    annotations: [],
    tests,
  };
}

function manifest(features: unknown[]) {
  return {
    statuses: {
      active: 'active',
      excluded: 'excluded',
    },
    areas: {
      messages: 'messages',
      publicCore: 'public-core',
    },
    roleDefinitions: {
      member: 'Member',
      visitor: 'Visitor',
    },
    features,
  } as never;
}

const temporaryReportDirectories: string[] = [];

function createTemporaryReportDirectory(): string {
  const directory = fs.mkdtempSync(
    path.join(os.tmpdir(), 'trustroots-e2e-report-'),
  );
  temporaryReportDirectories.push(directory);
  return directory;
}

describe('E2E coverage reporter unit tests', () => {
  describe('areaForSpec', () => {
    function featureSpecFiles(
      dir = path.resolve('tests/e2e/features'),
    ): string[] {
      return fs.readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
        const entryPath = path.join(dir, entry.name);

        if (entry.isDirectory()) {
          return featureSpecFiles(entryPath);
        }

        return entry.name.endsWith('.spec.js') ? [entryPath] : [];
      });
    }

    it('maps every current feature spec to a named area', () => {
      const unmappedSpecs = featureSpecFiles().filter(
        (specPath: string) => !AREA_BY_SPEC[path.basename(specPath)],
      );

      expect(unmappedSpecs).toEqual([]);
    });

    it('maps rendered search map specs to a defined area', () => {
      expect(
        areaForSpec(
          '/repo/tests/e2e/features/search-offers-circles/search-map-rendered.spec.js',
        ),
      ).toBe('Member flows');
    });

    it('maps signup and support limit specs to Authentication', () => {
      expect(
        areaForSpec(
          '/repo/tests/e2e/features/auth-account/signup-and-support-limits.spec.js',
        ),
      ).toBe('Authentication');
    });

    it('maps missing or unknown specs to Other', () => {
      expect(areaForSpec(undefined)).toBe('Other');
      expect(areaForSpec('tests/e2e/features/custom/new-flow.spec.js')).toBe(
        'Other',
      );
    });
  });

  describe('computeAreaCoverage', () => {
    it('counts exercised and green areas separately', () => {
      const summary = computeAreaCoverage({
        Authentication: { total: 2, passed: 2, failed: 0, skipped: 0 },
        Messages: { total: 1, passed: 0, failed: 1, skipped: 0 },
        Other: { total: 1, passed: 1, failed: 0, skipped: 0 },
      });

      expect(summary.defined).toBe(DEFINED_AREAS.length);
      expect(summary.exercised).toBe(2);
      expect(summary.green).toBe(1);
      expect(summary.areaCoverage).toBe(
        Number(((2 / DEFINED_AREAS.length) * 100).toFixed(2)),
      );
      expect(summary.areaPassCoverage).toBe(
        Number(((1 / DEFINED_AREAS.length) * 100).toFixed(2)),
      );
    });
  });

  describe('summarizeReport', () => {
    it('counts setup checks without assigning them to a product area', () => {
      const summary = summarizeReport(
        reportWithSpecs([
          spec('tests/e2e/setup/auth.setup.js', 'authentication setup', [
            testCase('passed'),
            testCase('passed'),
            testCase('passed'),
          ]),
          spec('tests/e2e/features/messages/messages.spec.js', 'inbox', [
            testCase('passed'),
          ]),
        ]),
      );

      expect(summary.total).toBe(4);
      expect(summary.passed).toBe(4);
      expect(summary.byArea).toEqual({
        Messages: { total: 1, passed: 1, failed: 0, skipped: 0 },
      });
      expect(summary.areas).toEqual(['Messages']);
    });
  });

  describe('feature annotations', () => {
    it('creates and parses feature-only annotations', () => {
      const annotation = featureAnnotation('messages.inbox');

      expect(annotation).toEqual({
        type: 'feature',
        description: 'messages.inbox',
      });
      expect(parseFeatureAnnotation(annotation)!).toEqual({
        featureId: 'messages.inbox',
        scenario: null,
      });
    });

    it('creates and parses scenario-level annotations', () => {
      const annotation = featureAnnotation(
        'messages.inbox',
        'Inbox lists seeded conversation.',
      );

      expect(parseFeatureAnnotation(annotation)!).toEqual({
        featureId: 'messages.inbox',
        scenario: 'Inbox lists seeded conversation.',
      });
    });

    it('ignores unrelated or empty annotations', () => {
      assert.strictEqual(parseFeatureAnnotation({ type: 'slow' }), null);
      assert.strictEqual(
        parseFeatureAnnotation({ type: 'feature', description: ' ' }),
        null,
      );
    });

    it('adds multiple scenario annotations to Playwright testInfo', () => {
      const testInfo = { annotations: [] };

      annotateFeature(testInfo, 'messages.read-count-sync', [
        'Unread count changes after opening or marking a thread read.',
        'Message sync endpoint returns deterministic updates.',
      ]);

      expect(testInfo.annotations.map(parseFeatureAnnotation)).toEqual([
        {
          featureId: 'messages.read-count-sync',
          scenario:
            'Unread count changes after opening or marking a thread read.',
        },
        {
          featureId: 'messages.read-count-sync',
          scenario: 'Message sync endpoint returns deterministic updates.',
        },
      ]);
    });
  });

  describe('validateFeatureManifest', () => {
    it('accepts a minimal valid active feature', () => {
      expect(
        validateFeatureManifest(
          manifest([
            {
              id: 'messages.inbox',
              area: 'messages',
              status: 'active',
              roles: ['member'],
              requiredScenarios: ['Inbox lists seeded conversation.'],
              relatedSpecs: [],
            },
          ]),
        ),
      ).toEqual([]);
    });

    it('reports invalid active feature definitions', () => {
      const errors = validateFeatureManifest(
        manifest([
          {
            id: 'messages.inbox',
            area: 'unknown-area',
            status: 'active',
            roles: ['missing-role'],
            requiredScenarios: [],
            relatedSpecs: [{}],
          },
          {
            id: 'messages.inbox',
            area: 'messages',
            status: 'active',
            roles: ['member'],
            requiredScenarios: ['Duplicate id scenario.'],
            relatedSpecs: [],
          },
        ]),
      );

      expect(errors).toContain('Feature id "messages.inbox" is duplicated.');
      expect(errors).toContain(
        'Feature "messages.inbox" has invalid area "unknown-area".',
      );
      expect(errors).toContain(
        'Feature "messages.inbox" has unknown role "missing-role".',
      );
      expect(errors).toContain(
        'Active feature "messages.inbox" has no required scenarios.',
      );
      expect(errors).toContain(
        'Feature "messages.inbox" has a relatedSpec without file/title.',
      );
    });
  });

  describe('summarizeFeatureCoverage', () => {
    it('counts passed scenario annotations as covered feature scenarios', () => {
      const featureManifest = manifest([
        {
          id: 'messages.inbox',
          area: 'messages',
          status: 'active',
          roles: ['member'],
          requiredScenarios: [
            'Inbox lists seeded conversation.',
            'Inbox excludes shadow-hidden conversations.',
          ],
          relatedSpecs: [],
        },
      ]);
      const report = reportWithSpecs([
        spec('tests/e2e/features/messages/messages.spec.js', 'inbox', [
          testCase('passed', [
            featureAnnotation(
              'messages.inbox',
              'Inbox lists seeded conversation.',
            ),
            featureAnnotation(
              'messages.inbox',
              'Inbox excludes shadow-hidden conversations.',
            ),
          ]),
        ]),
      ]);

      const summary = summarizeFeatureCoverage(report, featureManifest);

      expect(summary.coveredFeatureCount).toBe(1);
      expect(summary.greenFeatureCount).toBe(1);
      expect(summary.coveredScenarioCount).toBe(2);
      expect(summary.missingScenarioCount).toBe(0);
      expect(summary.featureCoverage).toBe(100);
      expect(summary.scenarioCoverage).toBe(100);
    });

    it('keeps related specs as touch evidence without covering scenarios', () => {
      const featureManifest = manifest([
        {
          id: 'messages.inbox',
          area: 'messages',
          status: 'active',
          roles: ['member'],
          requiredScenarios: ['Inbox lists seeded conversation.'],
          relatedSpecs: [
            {
              file: 'tests/e2e/features/messages/messages.spec.js',
              title: 'inbox lists the seeded conversation with Portland Host',
            },
          ],
        },
      ]);
      const report = reportWithSpecs([
        spec(
          'tests/e2e/features/messages/messages.spec.js',
          'inbox lists the seeded conversation with Portland Host',
          [testCase('passed')],
        ),
      ]);

      const summary = summarizeFeatureCoverage(report, featureManifest);

      expect(summary.touchedFeatureCount).toBe(1);
      expect(summary.coveredFeatureCount).toBe(0);
      expect(summary.missingByArea.messages[0].relatedPassingSpecs).toEqual([
        {
          file: 'tests/e2e/features/messages/messages.spec.js',
          title: 'inbox lists the seeded conversation with Portland Host',
        },
      ]);
    });

    it('marks covered features as not green when annotated tests fail', () => {
      const featureManifest = manifest([
        {
          id: 'messages.inbox',
          area: 'messages',
          status: 'active',
          roles: ['member'],
          requiredScenarios: ['Inbox lists seeded conversation.'],
          relatedSpecs: [],
        },
      ]);
      const report = reportWithSpecs([
        spec('tests/e2e/features/messages/messages.spec.js', 'inbox', [
          testCase('passed', [
            featureAnnotation(
              'messages.inbox',
              'Inbox lists seeded conversation.',
            ),
          ]),
          testCase('failed', [
            featureAnnotation(
              'messages.inbox',
              'Inbox lists seeded conversation.',
            ),
          ]),
        ]),
      ]);

      const summary = summarizeFeatureCoverage(report, featureManifest);

      expect(summary.coveredFeatureCount).toBe(1);
      expect(summary.greenFeatureCount).toBe(0);
      expect(summary.features[0].green).toBe(false);
    });
  });

  describe('summarize-results status output', () => {
    afterEach(() => {
      temporaryReportDirectories
        .splice(0)
        .forEach(directory =>
          fs.rmSync(directory, { recursive: true, force: true }),
        );
    });

    it('honors TRUSTROOTS_E2E_STATUS_PATH for isolated status writes', () => {
      const directory = createTemporaryReportDirectory();
      const statusPath = path.join(directory, 'status.json');
      const missingResultsPath = path.join(directory, 'results-missing.json');

      const result = spawnSync(
        process.execPath,
        ['scripts/e2e/summarize-results.mts'],
        {
          cwd: path.resolve(import.meta.dirname, '../../../../../'),
          env: {
            ...process.env,
            STATUS: 'passed',
            EXIT_CODE: '0',
            MESSAGE: 'isolated status path test',
            TRUSTROOTS_E2E_STATUS_PATH: statusPath,
            TRUSTROOTS_E2E_COVERAGE_DIR: `${statusPath}.coverage`,
            TRUSTROOTS_E2E_RESULTS_PATH: missingResultsPath,
          },
          encoding: 'utf8',
        },
      );

      expect(result.status!).toBe(0);
      expect(fs.existsSync(statusPath)).toBe(true);
      const status = JSON.parse(fs.readFileSync(statusPath, 'utf8'));
      expect(status.status).toBe('passed');
      expect(status.exitCode).toBe(0);

      fs.unlinkSync(statusPath);
    });

    it('marks incomplete feature coverage as failed', () => {
      expect(
        featureCoverageIncomplete({
          missingScenarioCount: 1,
          featurePassCoverage: 98.98,
        } as never),
      ).toBe(true);
      expect(
        featureCoverageIncomplete({
          missingScenarioCount: 0,
          featurePassCoverage: 100,
        } as never),
      ).toBe(false);
    });

    it('fails status output when required feature scenarios are missing', () => {
      const directory = createTemporaryReportDirectory();
      const statusPath = path.join(directory, 'status.json');
      const resultsPath = path.join(directory, 'results.json');

      const report = reportWithSpecs([
        {
          file: 'tests/e2e/features/messages/messages.spec.js',
          title: 'inbox lists seeded conversation',
          tests: [
            testCase('passed', [
              featureAnnotation(
                'messages.inbox',
                'Inbox lists seeded conversation.',
              ),
            ]),
          ],
        },
      ]);
      fs.writeFileSync(resultsPath, `${JSON.stringify(report)}\n`);

      const result = spawnSync(
        process.execPath,
        ['scripts/e2e/summarize-results.mts'],
        {
          cwd: path.resolve(import.meta.dirname, '../../../../../'),
          env: {
            ...process.env,
            STATUS: 'passed',
            EXIT_CODE: '0',
            MESSAGE: 'End-to-end Playwright tests passed.',
            TRUSTROOTS_E2E_STATUS_PATH: statusPath,
            TRUSTROOTS_E2E_COVERAGE_DIR: `${statusPath}.coverage`,
            TRUSTROOTS_E2E_RESULTS_PATH: resultsPath,
          },
          encoding: 'utf8',
        },
      );

      expect(result.status!).toBe(1);
      const status = JSON.parse(fs.readFileSync(statusPath, 'utf8'));
      expect(status.status).toBe('failed');
      expect(status.exitCode).toBe(1);
      expect(status.message).toMatch(/feature scenarios missing/);
      expect(status.metrics.missingScenarioCount).toBeGreaterThan(0);

      fs.unlinkSync(statusPath);
      fs.unlinkSync(resultsPath);
    });
    for (const [testStatus, testExitCode] of [
      ['passed', '0'],
      ['failed', '1'],
    ]) {
      it(`preserves ${testStatus} results for deliberately partial screenshot runs`, () => {
        const directory = fs.mkdtempSync(
          path.join(os.tmpdir(), 'trustroots-e2e-partial-'),
        );
        const resultsPath = path.join(directory, 'results.json');
        const statusPath = path.join(directory, 'status.json');
        const coverageDirectory = path.join(directory, 'coverage');
        const report = reportWithSpecs([
          {
            file: 'tests/e2e/features/messages/messages.spec.js',
            title: 'inbox lists seeded conversation',
            tests: [testCase(testStatus)],
          },
        ]);
        try {
          fs.writeFileSync(resultsPath, JSON.stringify(report));
          fs.mkdirSync(coverageDirectory);
          fs.writeFileSync(
            path.join(coverageDirectory, 'coverage-summary.json'),
            JSON.stringify({
              total: {
                statements: { pct: 25 },
                branches: { pct: 50 },
                functions: { pct: 75 },
                lines: { pct: 100 },
              },
            }),
          );
          const result = spawnSync(
            process.execPath,
            ['scripts/e2e/summarize-results.mts'],
            {
              cwd: path.resolve(import.meta.dirname, '../../../../../'),
              env: {
                ...process.env,
                STATUS: testStatus,
                EXIT_CODE: testExitCode,
                TRUSTROOTS_E2E_REQUIRE_FULL_FEATURE_COVERAGE: 'false',
                TRUSTROOTS_E2E_STATUS_PATH: statusPath,
                TRUSTROOTS_E2E_COVERAGE_DIR: coverageDirectory,
                TRUSTROOTS_E2E_RESULTS_PATH: resultsPath,
              },
              encoding: 'utf8',
            },
          );
          expect(result.status!).toBe(0);
          const status = JSON.parse(fs.readFileSync(statusPath, 'utf8'));
          expect(status.status).toBe(testStatus);
          expect(status.exitCode).toBe(Number(testExitCode));
          expect(status.metrics.failed).toBe(testStatus === 'failed' ? 1 : 0);
          expect(status.metrics.missingScenarioCount).toBeGreaterThan(0);
          expect(status.metrics.codeCoverage).toEqual({
            statements: 25,
            branches: 50,
            functions: 75,
            lines: 100,
          });
        } finally {
          fs.rmSync(directory, { recursive: true, force: true });
        }
      });
    }
  });

  describe('coverage report e2e lane status', () => {
    it('does not keep a passed lane when feature coverage is incomplete', () => {
      const metrics = buildE2eMetrics(
        {
          total: 174,
          passed: 174,
          failed: 0,
          passRate: 100,
          durationMs: 1000,
          areaCoverage: 100,
          areaPassCoverage: 100,
          featureCoverage: 98.98,
          featurePassCoverage: 98.98,
          scenarioCoverage: 99.6,
          definedAreaCount: 8,
          exercisedAreaCount: 8,
          greenAreaCount: 8,
          activeFeatureCount: 98,
          coveredFeatureCount: 97,
          missingFeatureCount: 1,
          requiredScenarioCount: 247,
          coveredScenarioCount: 246,
          missingScenarioCount: 1,
        },
        {
          tests: 46,
          passRate: 100,
          areaCoverage: 0,
          areaPassCoverage: 0,
          featureCoverage: 100,
          featurePassCoverage: 100,
          scenarioCoverage: 100,
        },
      );

      expect(metrics.passed).toBe(false);
      expect(resolveE2eLaneStatus('passed', metrics)).toBe('failed');
      expect(
        resolveE2eLaneMessage('passed', metrics, 'Playwright passed.'),
      ).toMatch(/feature coverage is below 100%/);
    });
  });
});

describe('raw E2E coverage summary', () => {
  it('summarises file coverage before combining its totals', () => {
    const location = {
      start: { line: 1, column: 0 },
      end: { line: 1, column: 1 },
    };
    const map = createCoverageMap({
      '/anonymous/function.ts': {
        path: '/anonymous/function.ts',
        statementMap: { 0: location },
        fnMap: {
          0: { name: 'handler', decl: location, loc: location, line: 1 },
        },
        branchMap: {
          0: {
            type: 'if',
            loc: location,
            locations: [location, location],
            line: 1,
          },
        },
        s: { 0: 1 },
        f: { 0: 1 },
        b: { 0: [1, 0] },
      },
    });
    const { total } = summarizeMap(map);
    assert.strictEqual(total.statements.pct, 100);
    assert.strictEqual(total.functions.pct, 100);
    assert.strictEqual(total.lines.pct, 100);
    assert.strictEqual(total.branches.pct, 50);
  });
});
