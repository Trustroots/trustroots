## ADDED Requirements

### Requirement: Conversation member location

The desktop conversation summary SHALL show the other member's profile location
where they live, when available, and omit it when blank.

#### Scenario: Other member has a profile location

- **WHEN** a member opens a conversation on desktop and the other member has
  specified where they live on their profile
- **THEN** the conversation summary displays the other member's location

#### Scenario: Other member has no profile location

- **WHEN** a member opens a conversation on desktop and the other member has
  left their living location blank
- **THEN** the conversation summary omits the location
