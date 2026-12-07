## Why

Trustroots members who use Matrix or Signal need dedicated fields for sharing their contact details on their profiles.

## What Changes

- Add optional Matrix ID and Signal username fields to the Networks editor.
- Link the Matrix ID through matrix.to and show the Signal username as plain text in the profile sidebar.
- Validate both fields locally and apply the existing external-contact visibility rules.

## Capabilities

### Modified Capabilities

- `member-profiles`: Members can save and clear Matrix and Signal contact details.

## Impact

The users module gains two optional profile fields. Existing profiles need no migration and saving requires no external services.
