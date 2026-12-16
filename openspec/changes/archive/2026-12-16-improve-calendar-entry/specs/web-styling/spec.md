## ADDED Requirements

### Requirement: Localised calendar input

Shared web calendars SHALL use the active language, format numeric input progressively, and offer Today within the field’s permitted dates. Diagnostic fields SHALL use UTC and other dates SHALL use the form’s calendar day.

#### Scenario: Correcting a partial timestamp

- **WHEN** an administrator selects a date while correcting a partially typed diagnostic timestamp
- **THEN** the input combines the selected date with a valid trailing time in 24-hour format or midnight if absent or invalid

#### Scenario: An extreme year is entered

- **WHEN** a member opens the picker with an extreme year in the field
- **THEN** calendar navigation remains responsive and the original text stays editable
