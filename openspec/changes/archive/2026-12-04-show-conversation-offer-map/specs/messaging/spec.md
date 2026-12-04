## ADDED Requirements

### Requirement: Conversation member offer map

The desktop conversation summary SHALL show the same approximate hosting or meeting area as the other member's profile when available to the viewer.

#### Scenario: An offer area is available

- **WHEN** a member with a public profile opens a desktop conversation with another member they have not blocked
- **AND** the other member's offer provides a location and allows hosting or meeting
- **THEN** the summary displays the profile offer map with the appropriate approximate location label

#### Scenario: An offer area is unavailable

- **WHEN** the other member's offer provides no visible hosting or meeting area
- **THEN** the summary omits the map and continues to display any living-location text
