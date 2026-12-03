## ADDED Requirements

### Requirement: Member activity on a selected map offer

The selected map offer SHALL display the member's last-seen information and reply rate from their profile, when available, below any age and gender information.

#### Scenario: Member opens a pin with profile activity

- **WHEN** a signed-in member opens an offer pin whose profile includes last-seen information and a reply rate
- **THEN** the offer details show both values below any age and gender information

#### Scenario: Profile activity is unavailable

- **WHEN** a selected offer's profile or one of its activity values is unavailable
- **THEN** the offer details remain visible and omit the unavailable activity values
