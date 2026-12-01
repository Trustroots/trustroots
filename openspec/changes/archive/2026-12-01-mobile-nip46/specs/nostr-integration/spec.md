## ADDED Requirements

### Requirement: Mobile NIP-46 profile linking

Android and iOS SHALL offer members an external NIP-46 signer flow for linking their profile key. Each app SHALL also allow a member to pair a Trustroots profile client and approve its profile proof with their account-scoped local key.

#### Scenario: Member links an externally held key

- **WHEN** a member selects external signer linking and completes the profile challenge with their remote signer
- **THEN** the linked public key is saved through the existing profile proof flow

#### Scenario: Phone approves a profile proof

- **WHEN** the member pairs a Trustroots profile client and approves its fresh challenge for the current server
- **THEN** the phone returns the signed proof to that client
- **AND** a Nostranslation-only pairing retains its review-only permissions
