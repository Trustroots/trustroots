## ADDED Requirements

### Requirement: Oldest completed Agenda run in daily storage

Daily Agenda storage snapshots SHALL include the oldest completed run per available collection when readable at capture time.

#### Scenario: An administrator reviews daily storage

- **WHEN** the administrator opens the daily Agenda storage table
- **THEN** each collection row shows the oldest completed run in UTC for that capture when available
- **AND** snapshots captured before this measurement show that the value is unavailable
