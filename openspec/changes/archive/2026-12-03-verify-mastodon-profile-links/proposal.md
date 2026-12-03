## Why

A URL can match the Mastodon profile format while leading to an unrelated service
or missing account.

## What Changes

- Confirm new or changed links against the instance's Mastodon software metadata
  and public ActivityPub account data before saving.
- Limit verification to public HTTPS destinations and fixed read-only endpoints,
  with bounded concurrency, duration and response size.
- Preserve the saved link if a check fails. Other edits and clearing a link
  remain independent of instance availability.

## Capabilities

### Modified Capabilities

- `member-profiles`: Verify Mastodon profile destinations when adding links.

## Impact

The users module makes short, unauthenticated requests to public Mastodon hosts.
The profile storage and API shape stay compatible. No data migration is needed.
