## Why

Staff who have just completed MFA are asked for their password again when they open protected admin tools. Registered passkeys also cannot be used when the admin confirmation window expires.

## What Changes

- Count a completed browser sign-in with MFA towards the existing admin confirmation window.
- Let eligible staff confirm admin access with a registered passkey or their current password.
- Reuse the existing WebAuthn configuration and credential records. Admin confirmation challenges are separate from sign-in challenges and need no data migration.

## Capabilities

### Modified Capabilities

- `admin-moderation`: Extend confirmation for protected administration APIs.
- `account-access`: Recognise recent MFA sign-in and registered passkeys for admin confirmation.

## Impact

The admin and users modules change. Roles, member session lifetimes, and passkey enrolment stay as configured today.
