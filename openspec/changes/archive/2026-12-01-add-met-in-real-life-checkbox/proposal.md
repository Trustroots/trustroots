# Add a private conversation "Met in real life" checkbox

## Why

Members need a lightweight way to privately keep track of whether they have
met a conversation partner in real life. The existing experiences and
feedback features are public-facing relationship data and are not an
appropriate place for this personal reminder.

## What Changes

- Add a per-member, per-conversation checkbox labelled "Met in real life".
- Persist the checkbox independently for each authenticated member.
- Expose authenticated conversation endpoints to read and update the value.
- Do not expose the other member's value, and do not connect this data to
  experiences, references, or feedback.

## Compatibility and deployment

The new collection is additive and requires no migration. Existing clients
continue to use the current message endpoints unchanged.

## Affected Modules

- `modules/messages` (model, authenticated API, and server tests)
- `openspec/specs/messaging` (living behaviour specification)
