## ADDED Requirements

### Requirement: Unanswered messages on the search map

The search map SHALL distinguish offers where the signed-in viewer sent the latest message in the conversation with the offer owner.

#### Scenario: Viewer is waiting for a reply

- **WHEN** the latest message was sent by the viewer to an offer owner
- **THEN** the owner’s unselected pins appear grey and remain selectable regardless of read status

#### Scenario: Owner replies

- **WHEN** the owner replies and the map reloads offers
- **THEN** the pins return to their usual offer colours

#### Scenario: Another viewer opens the map

- **WHEN** another viewer has never messaged the same owner
- **THEN** the map shows the usual colours and discloses no conversation information about other members
