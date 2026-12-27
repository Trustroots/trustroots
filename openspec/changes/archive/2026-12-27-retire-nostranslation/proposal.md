# Retire Nostranslation

## Why

Weblate access has been restored. Maintaining a second editor, generation worker, signing path and notification service duplicates the translation workflow.

## What Changes

- **BREAKING** Remove the standalone app, its publishing pipeline, review alerts, and native translation pairing. Preserve ordinary Nostr profile signing and message notifications. Never grant a translation pairing permission to sign profile proofs.
- Keep changed-string and plural checks in a standalone command and pull request workflow. Keep locale files, Weblate integration and existing translations intact.

## Impact

Remove repository support for the API, worker and notification routes. Deployments can stop the retired services and retain their data under their normal retention policy. No data migration or credential deletion is part of this source change.
