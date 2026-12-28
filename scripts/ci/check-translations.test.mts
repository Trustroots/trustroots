import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { validateChanged, validateTranslation } from './check-translations.mts';

const english = {
  Hello: 'Hello',
  Welcome: 'Welcome {{name}}',
  guests_one: '{{count}} guest',
  guests_other: '{{count}} guests',
};

test('preserves placeholders, formatting and bounded non-empty text', () => {
  for (const [source, translated, error] of [
    ['Hello', 'Hallo', null],
    ['Hi {{name}}', 'Hallo {{name}}', null],
    ['Hi {{name}}', 'Hallo', 'placeholder'],
    ['Hi', '{{name}}', 'placeholder'],
    ['Hi {{name}}', '{{{name}}}', 'placeholder'],
    ['Hi {{name}}', '{{name}} {{name}}', 'placeholder'],
    ['Hi', '  ', 'Enter'],
    ['Hi', 'a'.repeat(10001), 'Enter'],
    ['<0>Hello</0>', 'Hallo', 'formatting'],
    ['<0><1>Hi</1></0>', '<0><1>Hallo</0></1>', 'nested'],
    ['<0>Hello', '<0>Hallo', 'Close'],
    ['<0>Hi</0>', '<0>Hallo</0>', null],
    ['<a href="/about">Hi</a>', '<a href="/other">Hallo</a>', 'formatting'],
  ] as const) {
    const message = validateTranslation(source, translated);
    if (error) assert.ok(message?.includes(error));
    else assert.equal(message, null);
  }
});

test('accepts locale-specific plural forms and checks the right source', () => {
  const values = Object.fromEntries(
    ['zero', 'one', 'two', 'few', 'many', 'other'].map(suffix => [
      'guests_' + suffix,
      suffix === 'one' ? 'One guest' : '{{count}} guests',
    ]),
  );
  const source = { ...english, guests_one: 'One guest' };
  const check = (locale: string) =>
    validateChanged(locale, 'users', {}, values, source);
  assert.deepEqual(check('ar'), []);
  assert.equal(check('de').length, 4);
  assert.equal(check('he_IL').length, 3);
  values.guests_few = 'Missing count';
  assert.match(check('ar')[0], /guests_few: .*placeholder/);
});

test('only skips unchanged text migrated within a plural family', () => {
  const before = {
    nested: { '': 'Existing text' },
    guests: 'Existing singular',
    guests_plural: 'Existing plural',
    guests_2: 'Existing numeric plural',
    unrelated_2: 'Unrelated text',
  };
  const moved = {
    nested: before.nested,
    guests_one: before.guests,
    guests_other: before.guests_plural,
  };
  const check = (after: Record<string, unknown>) =>
    validateChanged('de', 'users', before, after, english);
  assert.deepEqual(check(moved), []);
  assert.deepEqual(check({ ...moved, guests_other: before.guests_2 }), []);
  for (const text of ['Edited without placeholder', before.unrelated_2]) {
    assert.equal(check({ ...moved, guests_other: text }).length, 1);
  }
  assert.equal(
    check({ ...moved, guests_plural: moved.guests_other }).length,
    1,
  );
  assert.match(check({ ...moved, guests_few: before.guests })[0], /Unknown/);
});

test('ignores legacy errors but rejects unknown keys and non-string edits', () => {
  const before = { Welcome: 'old invalid text' };
  const after = { ...before, Hello: 'Hallo' };
  assert.deepEqual(validateChanged('de', 'users', before, after, english), []);
  const errors = validateChanged(
    'de',
    'users',
    before,
    { ...after, Welcome: 'Hallo', Hello: 42, unknown: 'Hallo' },
    english,
  );
  assert.equal(errors.length, 3);
  assert.match(errors.join('\n'), /Welcome: .*placeholder/);
  assert.match(errors.join('\n'), /Hello: Translation must be text/);
  assert.match(errors.join('\n'), /unknown: Unknown translation key/);
});

test('the CLI checks new and edited locale files against the merge base', t => {
  const cwd = mkdtempSync(join(tmpdir(), 'trustroots-i18n-'));
  t.after(() => rmSync(cwd, { force: true, recursive: true }));
  const git = (...args: string[]) =>
    execFileSync('git', args, { cwd, encoding: 'utf8' });
  const write = (locale: string, strings: object) => {
    const dir = join(cwd, 'public/locales', locale);
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'users.json'), JSON.stringify(strings));
  };
  const commit = () => {
    git('add', 'public');
    git(
      '-c',
      'user.name=Test',
      '-c',
      'user.email=test@example.test',
      'commit',
      '--no-gpg-sign',
      '-qm',
      'Translation fixture',
    );
  };
  git('init', '-q');
  write('en', english);
  write('de', { Welcome: 'Legacy issue' });
  commit();
  const base = git('rev-parse', 'HEAD').trim();
  const check = () =>
    execFileSync(
      process.execPath,
      [join(import.meta.dirname, 'check-translations.mts'), base],
      {
        cwd,
        encoding: 'utf8',
        stdio: 'pipe',
      },
    );
  write('de', { Welcome: 'Legacy issue', Hello: 'Hallo' });
  write('fr', { Welcome: 'Bonjour {{name}}' });
  commit();
  assert.equal(check(), '');
  write('de', { Welcome: 'Missing name' });
  write('fr', { Welcome: 'Missing name' });
  commit();
  assert.throws(check, (error: { status: number; stderr: string }) => {
    assert.equal(error.status, 1);
    assert.match(error.stderr, /de\/users.json: Welcome: .*placeholder/);
    assert.match(error.stderr, /fr\/users.json: Welcome: .*placeholder/);
    return true;
  });
});
