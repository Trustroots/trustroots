import { readFileSync } from 'fs';
import semver from 'semver';

const { engines } = JSON.parse(
  readFileSync(new URL('../package.json', import.meta.url), 'utf8'),
);
const pnpmVersion = /^pnpm\/([^\s]+)(?:\s|$)/.exec(
  process.env.npm_config_user_agent ?? '',
)?.[1];

for (const [name, version, range] of [
  ['Node', process.versions.node, engines.node],
  ['pnpm', pnpmVersion, engines.pnpm],
]) {
  if (!version || !semver.satisfies(version, range)) {
    console.error(
      `${name} version is ${version ?? 'missing'} (required ${range}).`,
    );
    process.exitCode = 1;
  }
}
