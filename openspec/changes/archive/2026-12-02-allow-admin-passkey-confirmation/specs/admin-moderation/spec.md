## MODIFIED Requirements

### Requirement: Recent authentication for administration APIs

The system SHALL keep ordinary member session lifetimes for staff. Protected administration APIs SHALL require a recent completed browser sign-in with verified MFA or an explicit confirmation stored on the current session. The configured window SHALL start at the successful sign-in or confirmation. An authorised staff member SHALL be able to confirm with their current password or, when eligible, a registered passkey. Missing or expired confirmation SHALL return a dedicated response so the client can prompt and retry.

#### Scenario: An authorised staff member signs in with MFA

- **WHEN** an authorised staff member completes browser sign-in with a valid second factor
- **THEN** protected administration APIs are available for the configured window without an additional confirmation

#### Scenario: Administrator unlocks admin tools

- **WHEN** an authorised staff member confirms with their current password or a valid registered passkey
- **THEN** protected administration APIs are available for a new confirmation window
- **AND** ordinary member access continues on the same session

#### Scenario: Administration API is requested without elevation

- **WHEN** an authorised staff member requests a protected administration API without a valid window
- **THEN** the system returns the dedicated confirmation-required response

## ADDED Requirements

### Requirement: Passkey confirmation for administration APIs

The system SHALL verify admin passkey confirmations for the current MFA-verified account. A challenge SHALL be bound to the session, account, authentication version and admin confirmation purpose, expire within five minutes and be atomically single-use. Verification SHALL require the configured origin and relying-party ID, credential ownership, a valid signature and user verification.

#### Scenario: A staff member completes an admin passkey challenge

- **WHEN** the current MFA-verified staff member completes a valid admin passkey challenge
- **THEN** the existing browser session receives a fresh admin confirmation window

#### Scenario: A challenge is used for a different purpose

- **WHEN** a sign-in passkey challenge is submitted for admin confirmation or an admin passkey challenge is submitted for sign-in
- **THEN** the verification fails

## RENAMED Requirements

- FROM: `### Requirement: Password step-up for administration APIs`
- TO: `### Requirement: Recent authentication for administration APIs`
