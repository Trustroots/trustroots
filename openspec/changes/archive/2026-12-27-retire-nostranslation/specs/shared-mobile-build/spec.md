## REMOVED Requirements

### Requirement: Regular iOS Nostranslation review alert controls use Compose

**Reason**: Weblate handles translation contributions.
**Migration**: Use Weblate for translations and retain profile-only signing in Trustroots.

### Requirement: Shared iOS Nostranslation connected client rows

**Reason**: Weblate handles translation contributions.
**Migration**: Use Weblate for translations and retain profile-only signing in Trustroots.

### Requirement: Shared iOS Nostranslation pending review presentation

**Reason**: Weblate handles translation contributions.
**Migration**: Use Weblate for translations and retain profile-only signing in Trustroots.

## MODIFIED Requirements

### Requirement: Shared iOS Account overview presentation

The regular iOS member Account screen SHALL render its heading, Nostr profile signing entry point and sign-out action with shared Compose. The iOS host SHALL own account loading, signing navigation and session sign-out.

#### Scenario: Viewing Account while the profile loads

- **WHEN** an authenticated member opens Account while their profile is loading
- **THEN** the shared Account heading remains visible while iOS presents the loading indicator
- **AND** the actions appear when the initial loading stage completes

#### Scenario: Opening signing from Account

- **WHEN** a member selects Nostr profile signing
- **THEN** iOS presents the existing Nostr profile signing sheet

#### Scenario: Signing out from Account

- **WHEN** a member selects Sign out
- **THEN** iOS runs the existing session sign-out flow

## ADDED Requirements

### Requirement: Shared iOS profile signing connected client rows

The regular iOS Nostr profile signing sheet SHALL use shared Compose to render each connected client's label and revoke control. Swift SHALL supply only the displayed public-key prefix and handle each callback using the existing account-scoped signer.

#### Scenario: Viewing connected clients

- **WHEN** the member has paired Nostr profile clients for their active account and key
- **THEN** iOS shows the connected-client section with each client's public-key prefix and a corresponding accessible revoke control

#### Scenario: Revoking a connected client

- **WHEN** a member revokes a displayed client
- **THEN** the iOS signer applies its existing account-scoped revocation operation to that client
- **AND** the connected-client section reflects the resulting native client list

#### Scenario: Opening signing with no connected clients

- **WHEN** the member opens the signing sheet without any connected clients for their active account and key
- **THEN** the connected-client section and its revoke controls are hidden

### Requirement: Shared iOS Nostr profile pending review presentation

The regular iOS Nostr profile signing sheet SHALL present its pending profile proof's destination, expiry feedback and decision controls with shared Compose. The iOS host SHALL bind the controls to the displayed native review and use the existing signer to resolve it.

#### Scenario: Approving a displayed review

- **WHEN** a pending review appears in the iOS signing sheet
- **THEN** Compose displays the destination and explicit approval and denial controls
- **AND** selecting approval passes the displayed review to the existing native signer for authorisation

#### Scenario: Viewing an expired review

- **WHEN** the iOS timeline marks the displayed review expired
- **THEN** Compose shows the expiry warning, disables approval and offers dismissal
- **AND** the native signer continues to check the current time when resolving an approval

#### Scenario: Acting on a replaced review

- **WHEN** the displayed review has been removed or replaced before the native decision is handled
- **THEN** the stale action leaves the current review available for its own explicit decision
