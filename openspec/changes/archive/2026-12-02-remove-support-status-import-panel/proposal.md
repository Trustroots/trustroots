## Why

Retire the historical Zendesk status importer and remove its controls from
the support inbox.

## What Changes

- Remove the manifest picker, matching-window control, and preview and apply
  interface from the support inbox.
- Remove the administrator-only import endpoints, matching and preview
  code, and manifest preparation command.
- Preserve stored support statuses and the ability to search by existing
  Zendesk ticket IDs.

## Capabilities

### Modified Capabilities

- `admin-moderation`: Retire historical status imports and keep the support
  inbox's ordinary triage and status filters.

## Impact

The admin and support modules, Express configuration, maintenance commands
and support operations guide change. Existing support data requires no
migration.
