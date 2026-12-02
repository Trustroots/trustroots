## Why

Android and iOS currently send administrators to the website to complete a second factor. Native sign-in can keep this step in the app and use the operating system's passkey prompt.

## What Changes

- Let Android and iOS submit an authenticator or recovery code in the app after password verification.
- Let both apps use the operating system to verify a passkey registered on the website.
- Bind native verification to a short-lived sign-in attempt, and issue mobile credentials after the second factor succeeds.
- Keep the browser handoff available for older clients and keep enrolment and passkey management on the website.

## Capabilities

### Modified Capabilities

- `account-access` adds native mobile second-factor verification.

## Impact

Mobile authentication API, Android sign-in, iOS sign-in, and website passkey domain associations.
