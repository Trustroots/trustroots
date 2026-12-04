# Messaging: private real-life meeting checkbox

## Requirements

### Requirement: Members can privately record meeting a conversation partner

An authenticated participant in a conversation MUST be able to read and set a
boolean `metInRealLife` value for that conversation. The value MUST be stored
for the requesting member and partner pair, independently of the partner's
value.

#### Scenario: Read an unset value

- **WHEN** a participant requests the checkbox for an existing conversation
- **THEN** the API returns `{ "metInRealLife": false }`

#### Scenario: Update and read a value

- **WHEN** a participant sets `metInRealLife` to `true`
- **THEN** subsequent reads by that participant return `true`
- **AND** the other participant's read remains independent

#### Scenario: Non-participant access is rejected

- **WHEN** a member who has no conversation with the target requests or updates
  the checkbox
- **THEN** the API rejects the request

### Requirement: Checkbox data remains private and separate

The API MUST return only the requesting member's checkbox value. The value MUST
not be stored in or derived from experiences, references, or feedback data.
