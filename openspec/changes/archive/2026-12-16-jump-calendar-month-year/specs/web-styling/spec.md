## ADDED Requirements

### Requirement: Direct calendar navigation

The shared web calendar SHALL show a month grid with labelled month and year selectors and previous and next month buttons. Navigating SHALL preserve the entered value until the member selects a day.

#### Scenario: Jump to a distant date

- **WHEN** a member selects a year and month in the calendar
- **THEN** the grid shows that month and honours the field’s date limits
- **AND** closing the calendar without selecting a day preserves the original value
