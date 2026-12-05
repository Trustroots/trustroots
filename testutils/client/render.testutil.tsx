import React from 'react';
import type { RenderOptions } from '@testing-library/react';
import {
  AnalyticsProvider,
  type AnalyticsTracker,
} from '@trustroots/analytics/client';

import {
  AppBootstrapContext,
  type BootstrapData,
} from '@trustroots/core/app-context';
import { AuthProvider } from '@trustroots/core/auth';
import { renderWithQueries } from './query.testutil';

type ProvidersOptions = RenderOptions & {
  bootstrapData?: Partial<BootstrapData>;
  analyticsTracker?: AnalyticsTracker;
};

/** Render inside the app's bootstrap, analytics, query and auth providers. */
export function renderWithProviders(
  ui: React.ReactElement,
  { bootstrapData, analyticsTracker, ...options }: ProvidersOptions = {},
) {
  const value: BootstrapData = {
    env: 'test',
    isNativeMobileApp: false,
    settings: {},
    title: 'Trustroots',
    user: null,
    ...bootstrapData,
  };

  return renderWithQueries(ui, {
    ...options,
    wrapper: ({ children }) => (
      <AppBootstrapContext.Provider value={value}>
        <AnalyticsProvider tracker={analyticsTracker}>
          <AuthProvider initialUser={value.user}>{children}</AuthProvider>
        </AnalyticsProvider>
      </AppBootstrapContext.Provider>
    ),
  });
}
