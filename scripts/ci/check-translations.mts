import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import i18next from 'i18next';

type Strings = Record<string, unknown>;

const plurals = i18next.createInstance();
void plurals.init({ fallbackLng: 'en', initAsync: false });

/** Match the plural forms offered by i18next, including Weblate locale aliases. */
function englishForLocale(locale: string, english: Strings) {
  const sources = new Map<string, string>();
  const suffixes = plurals.services.pluralResolver.getSuffixes(
    locale.replaceAll('_', '-'),
  );
  for (const [key, source] of Object.entries(english)) {
    if (typeof source !== 'string') continue;
    if (
      key.endsWith('_other') &&
      Object.hasOwn(english, key.slice(0, -6) + '_one')
    ) {
      continue;
    }
    const stem = key.slice(0, -4);
    const other = english[stem + '_other'];
    if (key.endsWith('_one') && typeof other === 'string') {
      for (const suffix of suffixes) {
        sources.set(stem + suffix, suffix === '_one' ? source : other);
      }
    } else {
      sources.set(key, source);
    }
  }
  return sources;
}

/** Validate text without ever interpreting contributed markup as HTML. */
export function validateTranslation(
  source: string,
  value: string,
): string | null {
  if (!value.trim() || value.length > 10000) {
    return 'Enter a translation of at most 10,000 characters.';
  }
  const placeholders = (text: string) =>
    [...text.matchAll(/\{\{[^{}]+\}\}/g)].map(match => match[0]).sort();
  if (
    /\{\{\{|\}\}\}/.test(value) ||
    JSON.stringify(placeholders(source)) !==
      JSON.stringify(placeholders(value)) ||
    /\{\{|\}\}/.test(value.replace(/\{\{[^{}]+\}\}/g, ''))
  ) {
    return 'Keep every {{placeholder}} exactly as in the English text.';
  }
  const tags = (text: string) => text.match(/<\/?[A-Za-z0-9][^>]*>/g) ?? [];
  if (
    JSON.stringify(tags(source).sort()) !== JSON.stringify(tags(value).sort())
  ) {
    return 'Keep the formatting tags from the English text.';
  }
  const stack: string[] = [];
  for (const tag of value.match(/<\/?\d+>/g) ?? []) {
    const name = tag.replace(/\D/g, '');
    if (tag.startsWith('</')) {
      if (stack.pop() !== name) return 'Keep formatting tags correctly nested.';
    } else stack.push(name);
  }
  return stack.length ? 'Close every formatting tag.' : null;
}

/** A plural migration can move existing text without editing it. */
function movedPlural(
  key: string,
  value: string,
  before: Strings,
  after: Strings,
) {
  const plural = /^(.*)_(zero|one|two|few|many|other)$/.exec(key);
  if (!plural) return false;
  const stem = plural[1];
  return Object.entries(before).some(
    ([oldKey, oldValue]) =>
      oldValue === value &&
      !Object.hasOwn(after, oldKey) &&
      (oldKey === stem ||
        oldKey === stem + '_plural' ||
        (/_\d+$/.test(oldKey) && oldKey.replace(/_\d+$/, '') === stem)),
  );
}

export function validateChanged(
  locale: string,
  namespace: string,
  before: Strings,
  after: Strings,
  english: Strings,
) {
  const sources = englishForLocale(locale, english);
  const errors: string[] = [];
  for (const [key, value] of Object.entries(after)) {
    if (JSON.stringify(before[key]) === JSON.stringify(value)) continue;
    const source = sources.get(key);
    const label = `${locale}/${namespace}.json: ${key}: `;
    if (source === undefined) {
      errors.push(label + 'Unknown translation key or plural form.');
    } else if (typeof value !== 'string') {
      errors.push(label + 'Translation must be text.');
    } else if (!movedPlural(key, value, before, after)) {
      const error = validateTranslation(source, value);
      if (error) errors.push(label + error);
    }
  }
  return errors;
}

function strings(json: string, path: string): Strings {
  const parsed: unknown = JSON.parse(json);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error(path + ' must contain a JSON object.');
  }
  return parsed as Strings;
}

export function checkChanges(base: string, cwd = process.cwd()) {
  const git = (...args: string[]) =>
    execFileSync('git', args, { cwd, encoding: 'utf8' });
  const start = git('merge-base', base, 'HEAD').trim();
  const changes = git(
    'diff',
    '--name-status',
    '--no-renames',
    '--diff-filter=AM',
    '-z',
    start,
    'HEAD',
    '--',
    'public/locales',
  ).split('\0');
  const read = (file: string) =>
    strings(readFileSync(join(cwd, file), 'utf8'), file);
  const errors: string[] = [];
  for (let index = 0; index + 1 < changes.length; index += 2) {
    const file = changes[index + 1];
    const match =
      /^public\/locales\/([A-Za-z0-9_-]+)\/([A-Za-z0-9_-]+)\.json$/.exec(file);
    if (!match || match[1] === 'en') continue;
    const [, locale, namespace] = match;
    const before =
      changes[index] === 'A'
        ? {}
        : strings(git('show', start + ':' + file), file);
    const english = read('public/locales/en/' + namespace + '.json');
    errors.push(
      ...validateChanged(locale, namespace, before, read(file), english),
    );
  }
  return errors;
}

if (import.meta.main) {
  const errors = checkChanges(process.argv[2] ?? 'origin/main');
  if (errors.length) {
    process.stderr.write(errors.join('\n') + '\n');
    process.exitCode = 1;
  }
}
