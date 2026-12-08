## ADDED Requirements

### Requirement: Room chat message expiry

Circle and volunteering chat posts SHALL carry a Nostr expiration tag exactly 28 days after creation. Chat history SHALL omit messages once they reach that age or their explicit expiration, whichever comes first.

#### Scenario: An older message has no expiration tag

- **WHEN** a relay returns a message created exactly 28 days ago without an expiration tag
- **THEN** the room history excludes it

#### Scenario: A member posts to a chat room

- **WHEN** a member posts to a circle or volunteering chat
- **THEN** the signed event includes the 28-day expiration timestamp
