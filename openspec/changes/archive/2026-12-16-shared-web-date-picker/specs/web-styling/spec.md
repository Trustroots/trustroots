## ADDED Requirements

### Requirement: Shared date entry

Web hosting arrival, meetup expiry and diagnostic date fields SHALL offer a keyboard-accessible calendar alongside editable text. Selecting a day SHALL preserve the field's expected format, time and limits.

#### Scenario: Choosing a visit date

- **WHEN** a guest selects a day in the calendar
- **THEN** arrival displays the selected day as dd-mm-yyyy and remains editable
- **AND** clearing the date leaves the arrival blank

#### Scenario: Choosing an expiry

- **WHEN** a member edits meetup expiry
- **THEN** the calendar limits selection to the permitted expiry period

#### Scenario: Choosing a diagnostic day

- **WHEN** an administrator selects another day for a UTC date and time
- **THEN** the field keeps the entered time and existing validation applies
