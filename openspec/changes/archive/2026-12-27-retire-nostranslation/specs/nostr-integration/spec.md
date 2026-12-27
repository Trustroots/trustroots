## REMOVED Requirements

### Requirement: Shared policy for Nostranslation signing approvals

**Reason**: Weblate handles translation contributions.
**Migration**: Use Weblate for translations and retain profile-only signing in Trustroots.

### Requirement: Android Nostranslation pairing wire adapter

**Reason**: Weblate handles translation contributions.
**Migration**: Use Weblate for translations and retain profile-only signing in Trustroots.

## MODIFIED Requirements

### Requirement: Mobile NIP-46 profile linking

Android and iOS SHALL offer members an external NIP-46 signer flow for linking their profile key. Each app SHALL also allow a member to pair a Trustroots profile client and approve its profile proof with their account-scoped local key.

#### Scenario: Member links an externally held key

- **WHEN** a member selects external signer linking and completes the profile challenge with their remote signer
- **THEN** the linked public key is saved through the existing profile proof flow

#### Scenario: Phone approves a profile proof

- **WHEN** the member pairs a Trustroots profile client and approves its fresh challenge for the current server
- **THEN** the phone returns the signed proof to that client
- **AND** legacy translation-only pairings cannot authorise profile proofs

## ADDED Requirements

### Requirement: Shared policy for profile signing approvals

The shared native policy SHALL accept a signing request for review only from the
authenticated peer of an approved pairing owned by the active account. A
reviewable event SHALL be kind `27235`, have empty content, and contain exactly
one destination, method and profile challenge tag. The policy SHALL restrict it to
the active server’s `/api/users` endpoint and method PUT. The event's
timestamp SHALL be within 60 seconds of the current time, both at review and
approval. The approval SHALL be usable once and SHALL expire when the native
signing session or pairing is invalidated.

#### Scenario: Approved client requests a profile signature

- **WHEN** the authenticated peer submits a current profile proof PUT event
- **THEN** the shared policy prepares a review showing the destination
- **AND** the event can be handed to the signer once after explicit approval

#### Scenario: Request changes or expires before approval

- **WHEN** the event is stale or the native account, key or pairing changes before approval
- **THEN** the shared policy rejects the approval

#### Scenario: An unrelated event is requested

- **WHEN** the request comes from a different peer or targets another operation or endpoint
- **THEN** the shared policy offers no approval

### Requirement: Android profile pairing wire adapter

The Android wire adapter SHALL accept Trustroots profile client links for the
Trustroots relay and the profile signing permission. It SHALL acknowledge
a user-approved connection with an encrypted kind `24133` response and a
separate transport key. Before decrypting a request it SHALL verify the event
ID, sender signature, paired peer and transport recipient. The adapter SHALL
expose only the connection, public-key and event signing RPC methods to the
native caller. Event signing still requires the shared approval policy.

#### Scenario: An approved link receives its handshake

- **WHEN** the native caller confirms a valid profile connection link
- **THEN** the adapter can produce an encrypted reply containing its pairing secret

#### Scenario: An incoming request is altered or addressed elsewhere

- **WHEN** the event signature, author or recipient differs from the approved pairing
- **THEN** the adapter rejects the event before interpreting its content
