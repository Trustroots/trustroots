import type { StorybookConfig } from '@storybook/react-vite';
import { mergeConfig } from 'vite';

import { webStyles } from '../../../apps/web/vite/web-styles.mts';

// Stories render with the app's Less options, path aliases and Tailwind, so a
// component looks the same here as on the site.
const config: StorybookConfig = {
  framework: '@storybook/react-vite',
  stories: ['../src/**/*.stories.tsx'],
  addons: ['@storybook/addon-a11y', '@storybook/addon-vitest'],
  core: { disableTelemetry: true },
  viteFinal: storybookConfig => mergeConfig(storybookConfig, webStyles()),
};

export default config;
