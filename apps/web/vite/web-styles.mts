import { resolve } from 'node:path';
import { createRequire } from 'node:module';
import { readFile } from 'node:fs/promises';

import tailwindcss from '@tailwindcss/vite';
import type { Plugin, UserConfig } from 'vite';

import clientAliases from '../../../config/client/aliases.mts';

const require = createRequire(import.meta.url);
const { aliases, commonJsAliases } = clientAliases;
const root = aliases['@'];
const bootstrapDir = resolve(root, 'node_modules/bootstrap');

interface LegacyAliasFileManager {
  supports(filename: string): boolean;
  tryAppendExtension(filename: string, extension: string): string;
  loadFile(
    filename: string,
    currentDirectory: string,
    options: { ext: string },
  ): Promise<{ filename: string; contents: string }>;
}

// Client styles still use legacy ~ imports.
const legacyLessImports = {
  install(
    less: { FileManager: new () => LegacyAliasFileManager },
    pluginManager: { addFileManager(manager: LegacyAliasFileManager): void },
  ) {
    class LegacyAliasFileManager extends less.FileManager {
      supports(filename: string): boolean {
        return /^~(?:less|modules|bootstrap)\//.test(filename);
      }

      async loadFile(
        filename: string,
        _currentDirectory: string,
        options: { ext: string },
      ) {
        const match = /^~([^/]+)\/(.*)$/.exec(filename);
        if (!match) throw new Error(`Invalid stylesheet alias "${filename}".`);
        const [, alias, path] = match;
        if (!alias || !path) {
          throw new Error(`Invalid stylesheet alias "${filename}".`);
        }
        const base: Record<string, string> = {
          less: aliases.less,
          modules: aliases.modules,
          bootstrap: bootstrapDir,
        };
        const directory = base[alias];
        if (!directory)
          throw new Error(`No stylesheet directory for "~${alias}/".`);
        const resolved = this.tryAppendExtension(
          resolve(directory, path),
          options.ext,
        );
        return {
          filename: resolved,
          contents: await readFile(resolved, 'utf8'),
        };
      }
    }

    pluginManager.addFileManager(new LegacyAliasFileManager());
  },
};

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
        plugins: [legacyLessImports],
        modifyVars: { 'icon-font-path': '"~bootstrap/fonts/"' },
      },
    },
    postcss: {
      plugins: [require('autoprefixer')()],
    },
  },
});
