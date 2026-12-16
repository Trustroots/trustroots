## ADDED Requirements

### Requirement: Meetup visibility through a UTC day

The web editor SHALL accept UTC days from today through the configured maximum, including both endpoints. New offers SHALL default to seven days ahead or the configured maximum if sooner. The editor and list SHALL show the expiry in UTC.

#### Scenario: Choosing today

- **WHEN** a member chooses today as the expiry
- **THEN** the meetup expires at 23:59:59.999 UTC today

#### Scenario: Editing another field

- **WHEN** a member edits an existing meetup whose expiry is within the allowed period without changing the expiry
- **THEN** the exact stored expiry is retained even if more than seven days away
