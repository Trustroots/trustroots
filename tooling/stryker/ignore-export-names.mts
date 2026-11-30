// Stryker ignorer: skip mutants inside export specifiers. Our CommonJS
// interop exports (`export { x as 'module.exports' }`) use a string name that
// Stryker would mutate, and it cannot place a mutant there.
import { declareValuePlugin, PluginKind } from '@stryker-mutator/api/plugin';
import type { babel } from '@stryker-mutator/core';

export const strykerPlugins = [
  declareValuePlugin(PluginKind.Ignore, 'export-names', {
    shouldIgnore(path: babel.NodePath) {
      if (path.isExportSpecifier() || path.parentPath?.isExportSpecifier()) {
        return 'Export names are not behaviour.';
      }
      return undefined;
    },
  }),
];
