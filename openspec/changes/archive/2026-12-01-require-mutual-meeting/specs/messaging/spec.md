## MODIFIED Requirements

### Requirement: One-time meeting confirmation

The conversation SHALL accept a permanent confirmation from each participant independently. A published, non-removed Experience recording meeting, hosting or being hosted SHALL count for its author. The conversation and each participant's own contact list SHALL show the meeting badge only once both have confirmed.

#### Scenario: Experience already records a meeting

- **WHEN** exactly one participant has confirmed by checkbox or published Experience
- **THEN** the author sees a waiting status and the other participant can confirm in the conversation without writing an Experience

#### Scenario: Member recognises a contact

- **WHEN** each participant has confirmed using either method
- **THEN** both see the read-only meeting badge

#### Scenario: Member gives private message feedback

- **WHEN** either member gives feedback on message tone
- **THEN** their answer remains private and independent of meeting confirmation

#### Scenario: Non-participant access

- **WHEN** a member without a conversation requests or updates the confirmation for that pair
- **THEN** the API rejects the request

#### Scenario: Another member views the relationship

- **WHEN** a third party opens a participant’s contact list
- **THEN** the meeting status is hidden

#### Scenario: Another member's Experience is private or removed

- **WHEN** a meeting Experience is unpublished or removed
- **THEN** it does not count towards either participant’s confirmation
