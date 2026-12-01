## ADDED Requirements

### Requirement: One-time meeting confirmation

The conversation SHALL offer a one-tap private meeting confirmation. Once a member confirms, the system SHALL reject attempts to clear that confirmation. A visible Experience recording a meeting, hosting or being hosted SHALL also qualify the pair for the read-only indicator.

#### Scenario: Member recognises a contact

- **WHEN** a member confirms a meeting in an existing conversation
- **THEN** the conversation and their own contact list show a labelled meeting icon
- **AND** opening either surface again preserves the confirmation

#### Scenario: Experience already records a meeting

- **WHEN** the viewer can see an Experience recording a meeting or hosting with that member
- **THEN** the conversation shows the indicator instead of asking the question

#### Scenario: Another member views the relationship

- **WHEN** someone else opens the contact list or conversation
- **THEN** the original viewer’s private confirmation is not disclosed

#### Scenario: Member gives private message feedback

- **WHEN** a conversation is eligible for feedback on message tone
- **THEN** the member can answer or change their answer independently of any meeting confirmation on desktop and mobile
