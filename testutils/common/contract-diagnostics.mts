import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { createFileSystemLayer } from 'typescript/fs';
import { API, flattenDiagnosticMessage } from 'typescript/sync';

interface DiagnosticArguments {
  root: string;
  file?: string;
  before?: string;
  after?: string;
}

export function contractDiagnostics(argument: string, fixedFile?: string) {
  const args = JSON.parse(argument) as DiagnosticArguments;
  const { root, before, after } = args;
  const file = fixedFile ?? args.file;
  const configPath = path.join(root, 'tooling/tsconfig/contracts.json');
  const target = file && path.join(root, file);
  let fileSystem;
  if (target) {
    const source = readFileSync(target, 'utf8');
    assert(
      typeof before === 'string' && typeof after === 'string',
      'A compiler mutation requires before and after text.',
    );
    assert(
      source.includes(before),
      'The compiler mutation must reach real server code.',
    );
    const mutated = source.replace(before, after);
    fileSystem = createFileSystemLayer([[target, mutated]]);
  }

  using api = new API();
  using snapshot = api.createSnapshot({
    openProjects: [configPath],
    fileSystem,
  });
  const project = snapshot.getConfiguredProject(configPath);
  assert(project, 'Expected the contracts project to load.');
  assert.deepEqual(project.parsedCommandLine.errors, []);
  const { program } = project;
  if (target) {
    assert(
      program.getRootFileNames().some(name => name === target),
      'The mutation target must be part of the contracts project.',
    );
  }
  return [
    ...program.getProgramDiagnostics(),
    ...program.getGlobalDiagnostics(),
    ...program.getSyntacticDiagnostics(),
    ...program.getSemanticDiagnostics(),
  ]
    .filter(item => !target || item.fileName === target)
    .map(item => ({
      code: item.code,
      messageText: flattenDiagnosticMessage(item, '\n'),
    }));
}
