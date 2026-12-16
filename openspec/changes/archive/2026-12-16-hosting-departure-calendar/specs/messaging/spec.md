## ADDED Requirements

### Requirement: Departure selection in the web hosting composer

The web hosting composer SHALL accept a departure date in dd-mm-yyyy format as an alternative to entering the stay length. The departure SHALL be later than arrival.

#### Scenario: Choosing a departure

- **WHEN** a member enters arrival and departure dates
- **THEN** the composer shows the number of calendar days between them
- **AND** changing the stay length updates departure

#### Scenario: Changing the arrival

- **WHEN** a member changes arrival after choosing a departure date
- **THEN** the chosen departure stays fixed and the stay length updates
- **AND** a departure on or before arrival prevents sending
