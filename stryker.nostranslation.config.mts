// Mutation testing for the Nostranslation Vitest suite. See docs/mutation-testing.md.
import type { PartialStrykerOptions } from '@stryker-mutator/api/core';
import vitestConfig from './apps/nostranslation/vitest.config.mts';

const { include, exclude }: { include: string[]; exclude: string[] } =
  vitestConfig.test.coverage;

export default {
  testRunner: 'vitest',
  plugins: [
    '@stryker-mutator/vitest-runner',
    './tooling/stryker/ignore-export-names.mts',
  ],
  ignorers: ['export-names'],
  vitest: {
    configFile: 'apps/nostranslation/vitest.config.mts',
    related: true,
  },
  mutate: [...include, ...exclude.map(glob => `!${glob}`)],
  ignorePatterns: [
    '/.stryker-tmp',
    '/.prune-tmp',
    '/.stryker-work',
    '/reports',
    '/coverage',
  ],
  coverageAnalysis: 'perTest',
  // See stryker.client.config.mts for why bail stays on.
  disableBail: false,
  ignoreStatic: true,
  concurrency: 5,
  timeoutMS: 10000,
  dryRunTimeoutMinutes: 60,
  incremental: true,
  incrementalFile: 'reports/stryker/nostranslation-incremental.json',
  tempDirName: '.stryker-tmp/nostranslation',
  reporters: ['clear-text', 'json', 'html', 'dots'],
  jsonReporter: { fileName: 'reports/stryker/nostranslation.json' },
  htmlReporter: { fileName: 'reports/stryker/nostranslation.html' },
  clearTextReporter: { reportTests: false, reportMutants: false },
  thresholds: { high: 80, low: 60, break: null },
} satisfies PartialStrykerOptions;
