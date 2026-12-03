import { resolve } from 'node:path';
import { createRequire } from 'node:module';

import tailwindcss from '@tailwindcss/vite';
import type { Plugin, UserConfig } from 'vite';

import clientAliases from '../../../config/client/aliases.mts';

const require = createRequire(import.meta.url);
const { aliases, commonJsAliases } = clientAliases;
const root = aliases['@'];
const bootstrapDir = resolve(root, 'node_modules/bootstrap');

const legacyCssImports: Plugin = {
  name: 'trustroots-legacy-css-imports',
  enforce: 'pre',
  transform(code: string, id: string) {
    if (!id.endsWith('.less')) return null;

    const transformed = code.replace(
      /@import ['"]~([^/'"]+)\/([^'"]+\.css)['"];/g,
      (_, alias, path) => {
        // `modules` is the source tree. Other `~name/*.css` imports are npm
        // packages. `less` is both a source alias and a package, so it must
        // not be taken from the shared alias map here.
        const base =
          alias === 'modules'
            ? aliases.modules
            : resolve(root, 'node_modules', alias);
        const filename = resolve(base, path);
        return `@import (inline) '${filename}';`;
      },
    );
    if (transformed === code) return null;

    return {
      code: transformed,
      map: { mappings: '' },
    };
  },
};

/** The web client's stylesheet setup, shared by the app, Vitest and Storybook. */
export const webStyles = (): UserConfig => ({
  plugins: [legacyCssImports, tailwindcss()],
  resolve: {
    alias: {
      ...aliases,
      '~less': aliases.less,
      '~img': aliases.img,
      '~modules': aliases.modules,
      '~bootstrap': bootstrapDir,
      ...commonJsAliases,
    },
  },
  css: {
    preprocessorOptions: {
      less: {
        // Preserve the unparenthesised division used by our Less 3 styles.
        math: 'always',
        modifyVars: { 'icon-font-path': '"~bootstrap/fonts/"' },
      },
    },
    postcss: {
      plugins: [require('autoprefixer')()],
    },
  },
});
