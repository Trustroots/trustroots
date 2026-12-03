## Why

Members can share links to several networks on their Trustroots profile. Mastodon members need a dedicated field that works across instances.

## What Changes

- Let members save and clear a Mastodon profile URL in the Networks editor and open the entered link before saving.
- Display the link on member profiles under the existing external-contact visibility rules.
- Validate the profile URL format without contacting the instance.

## Capabilities

### Modified Capabilities

- `member-profiles`: Add optional Mastodon profile links.

## Impact

The users module gains an optional field on the existing profile API and user model. Existing profiles and clients require no migration. No external service or deployment configuration is required.
