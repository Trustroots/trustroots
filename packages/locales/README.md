# Supported locales

The locales currently supported by the app are specified in [locales.json](./locales.json). Add a language there if you want to support a new translation.

To expose locale in production, set `production:true`. Threshold for publishing is ~50% translated status. Do not unpublish translations from production because members might be using those locales.

Find the allowed language names, codes and pluralization suffixes at [a little utility](https://jsfiddle.net/jamuhl/3sL01fn0/#tabs=result).

Look for language codes in [iana.org registry](https://www.iana.org/assignments/language-subtag-registry/language-subtag-registry).

## Checking Weblate contributions

Run `pnpm run i18n:check-translations origin/main` from the repository root to check committed changes against the merge base. Pull requests run the same check automatically. It checks added and edited translations against English keys, locale-specific plural forms, placeholders and formatting tags. Unchanged legacy text is ignored.

Run `pnpm run test:translations` for the validator tests. The separate `pnpm run i18n:check-placeholders` command still scans existing locale files.
