## ADDED Requirements

### Requirement: Nostroots homepage chat access check

Trustroots SHALL let the Nostroots homepage check the signed-in account’s eligibility for a single room using the same account and membership rules as chat history.

#### Scenario: An eligible visitor opens a room on Nostroots

- **WHEN** the homepage sends a credentialed GET to `/api/tribes/chat/:room/access`
- **THEN** Trustroots returns an empty 204 response for an eligible account
- **AND** only the exact `https://nos.trustroots.org` origin receives credentialed CORS headers

#### Scenario: The account cannot access a room

- **WHEN** a signed-out or ineligible visitor requests room access
- **THEN** the homepage can read the existing 401 or 403 response
- **AND** all access responses use private, no-store caching
