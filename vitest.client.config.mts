import react from '@vitejs/plugin-react';
import { defineConfig, mergeConfig } from 'vitest/config';

import { webStyles } from './apps/web/vite/web-styles.mts';

export default mergeConfig(
  webStyles(),
  defineConfig({
    plugins: [react()],
    test: {
      include: [
        'modules/*/tests/client/**/*.tests.{js,jsx,ts,tsx}',
        'apps/web/tests/**/*.tests.{ts,tsx}',
      ],
      environment: 'jsdom',
      // Match the Jest default the tests were written against.
      environmentOptions: { jsdom: { url: 'http://localhost/' } },
      globals: true,
      setupFiles: ['./testutils/client/vitest.setup.ts'],
      coverage: {
        provider: 'v8',
        include: [
          'modules/*/client/**/*.{ts,tsx}',
          'apps/web/src/**/*.{ts,tsx}',
          'packages/analytics/client/**/*.{ts,tsx}',
          'packages/relative-time/*.mts',
          'packages/ui/src/**/*.{ts,tsx}',
        ],
        exclude: [
          'apps/web/src/react-main.tsx',
          'apps/web/src/load-*styles.ts',
          'packages/ui/src/**/*.stories.tsx',
          'modules/core/client/types.d.ts',
          'modules/*/tests/**',
          'modules/*/client/**/*.d.ts',
          'modules/*/client/**/views/**',
          'modules/*/client/**/less/**',
        ],
        reportsDirectory: 'coverage/client',
        reporter: ['text-summary', 'html', 'json-summary', 'lcov'],
      },
    },
  }),
);
