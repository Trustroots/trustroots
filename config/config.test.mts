import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import './lib/mail-safety.test.mts';
import defaultConfig from './env/default.mts';
import { securityHeaders } from './lib/security-headers.mts';
import { RASTER_TILES } from '../modules/core/client/components/Map/constants.ts';

const root = fileURLToPath(new URL('..', import.meta.url));

test('production allows Leaflet to load its raster tile images', () => {
  const policy = securityHeaders('test', 'production')[
    'Content-Security-Policy'
  ];
  const images = policy.split('; ').find(rule => rule.startsWith('img-src '));
  assert.ok(images?.split(' ').includes(new URL(RASTER_TILES.url).origin));
});

function load(
  environment: string,
  local?: string,
  skipLocal = false,
  overrides: Record<string, string | undefined> = {},
) {
  const directory = mkdtempSync(join(tmpdir(), 'trustroots-config-'));
  try {
    const configDirectory = join(directory, 'config');
    mkdirSync(configDirectory);
    mkdirSync(join(configDirectory, 'lib'));
    cpSync(
      join(root, 'config/lib/mail-safety.mts'),
      join(configDirectory, 'lib/mail-safety.mts'),
    );
    for (const name of ['config.mts', 'env', 'package.json']) {
      cpSync(join(root, 'config', name), join(configDirectory, name), {
        recursive: true,
        filter: source => !source.endsWith('/local.js'),
      });
    }
    symlinkSync(
      join(root, 'node_modules'),
      join(directory, 'node_modules'),
      'dir',
    );
    if (local) writeFileSync(join(configDirectory, 'env/local.js'), local);
    const result = spawnSync(
      process.execPath,
      [
        '--input-type=module',
        '-e',
        `import config, { validateSessionSecret } from './config/config.mts';
        validateSessionSecret();
        const { app, port, mailer, db, targetedRequestLimits } = config;
        console.log('CONFIG_RESULT=' + JSON.stringify({
          environment: process.env.NODE_ENV,
          config: { app, port, mailer, db, targetedRequestLimits },
          paths: config.utils.getGlobbedPaths([
            'https://example.org/file',
            'https://example.org/file',
          ]),
        }));`,
      ],
      {
        cwd: directory,
        env: {
          ...process.env,
          NODE_ENV: environment,
          TRUSTROOTS_SKIP_LOCAL_CONFIG: skipLocal ? 'true' : '',
          TRUSTROOTS_SERVER_TEST_DATABASE: undefined,
          TRUSTROOTS_DEPLOYMENT_TIER: undefined,
          TRUSTROOTS_MAIL_MODE: undefined,
          TRUSTROOTS_MAIL_RECIPIENT_ALLOWLIST: undefined,
          TRUSTROOTS_SUPPORT_TEST_MAILBOX: undefined,
          TRUSTROOTS_SESSION_SECRET: undefined,
          ...overrides,
        },
        encoding: 'utf8',
      },
    );
    assert.equal(result.status, 0, result.stderr);
    const output = result.stdout
      .split('\n')
      .find(line => line.startsWith('CONFIG_RESULT='));
    assert.ok(output, result.stdout);
    const parsed = JSON.parse(output.slice('CONFIG_RESULT='.length)) as {
      environment: string;
      config: {
        app: { title: string; description: string };
        port: number;
        mailer: {
          options: { jsonTransport?: boolean; service?: string | false };
        };
        db: { uri: string };
        targetedRequestLimits: typeof defaultConfig.targetedRequestLimits;
      };
      paths: string[];
    };
    return {
      ...parsed,
      mailStatus: result.stdout
        .split('\n')
        .find(line => line.startsWith('[Mail]')),
    };
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

test('runtime configuration loads the test environment and deduplicates glob inputs', () => {
  const result = load('test');
  assert.equal(result.environment, 'test');
  assert.match(result.config.db.uri, /trustroots-test/);
  assert.deepEqual(result.paths, ['https://example.org/file']);
});

test('CommonJS local configuration deep-merges nested environment settings', () => {
  const original = load('development');
  const result = load(
    'development',
    "module.exports = { app: { title: 'Example community' }, port: 4321 };",
  );
  assert.equal(result.config.app.title, 'Example community');
  assert.equal(result.config.app.description, original.config.app.description);
  assert.equal(result.config.port, 4321);
});

test('local configuration can be skipped and unknown environments use development', () => {
  const original = load('development');
  const result = load(
    'unknown-environment',
    'module.exports = { port: 4321 };',
    true,
  );
  assert.equal(result.environment, 'development');
  assert.equal(result.config.port, original.config.port);
});

test('environment configuration replaces nested defaults before local merging', () => {
  const result = load('development');
  assert.deepEqual(result.config.mailer.options, { jsonTransport: true });
});

test('production inherits all default request limits before local overrides', () => {
  const environment = {
    TRUSTROOTS_SESSION_SECRET: 'fictional-environment-value',
  };
  const expected = defaultConfig.targetedRequestLimits;
  const production = load('production', undefined, true, environment);
  assert.deepEqual(production.config.targetedRequestLimits, expected);

  const local =
    'module.exports = { targetedRequestLimits: { signup: { ipLimit: 7 } } };';
  const overridden = load('production', local, false, environment);
  assert.deepEqual(overridden.config.targetedRequestLimits, {
    ...expected,
    signup: { ...expected.signup, ipLimit: 7 },
  });
});

test('production services require an explicit session setting', () => {
  const message = /Set a production sessionSecret/;
  assert.throws(() => load('production', undefined, true), message);
  for (const sessionSecret of [null, 123, '', '  ', 'MEAN', ' MEAN ']) {
    const local = `module.exports = ${JSON.stringify({ sessionSecret })};`;
    assert.throws(
      () =>
        load('production', local, false, {
          TRUSTROOTS_SESSION_SECRET: 'fictional-environment-value',
        }),
      message,
    );
  }
});

test('production services accept local and environment settings', () => {
  const local = "module.exports = { sessionSecret: 'fictional-local-value' };";
  assert.equal(load('production', local).environment, 'production');
  const result = load('production', undefined, true, {
    TRUSTROOTS_SESSION_SECRET: 'fictional-environment-value',
  });
  assert.equal(result.environment, 'production');
});

test('startup reports effective live mode after local SMTP overrides without logging credentials', () => {
  const local =
    "module.exports = { domain: 'www.trustroots.org', mailer: { options: { host: 'smtp.example.test', auth: { user: 'fictional-user', pass: 'fictional-secret' } } } };";
  for (const mailEnvironment of [
    {},
    { TRUSTROOTS_DEPLOYMENT_TIER: 'production', TRUSTROOTS_MAIL_MODE: 'live' },
  ]) {
    const result = load('production', local, false, {
      TRUSTROOTS_SESSION_SECRET: 'fictional-environment-value',
      ...mailEnvironment,
    });
    assert.equal(result.mailStatus, '[Mail] mode=live');
  }
});

test('startup makes intentional production capture visible and replaces inherited SMTP settings', () => {
  const result = load(
    'production',
    "module.exports = { domain: 'www.trustroots.org', mailer: { options: { host: 'smtp.example.test' } } };",
    false,
    {
      TRUSTROOTS_DEPLOYMENT_TIER: 'production',
      TRUSTROOTS_MAIL_MODE: 'capture',
      TRUSTROOTS_SESSION_SECRET: 'fictional-environment-value',
    },
  );
  assert.equal(
    result.mailStatus,
    '[Mail] mode=capture; outgoing delivery disabled',
  );
  assert.deepEqual(result.config.mailer.options, { jsonTransport: true });
});
