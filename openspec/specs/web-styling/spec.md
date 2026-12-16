# web-styling Specification

## Purpose

Define the web client styling conventions and preserve presentation and directionality as legacy runtime styling is removed.

## Requirements

### Requirement: Style web components without runtime-injected styled-components

New and migrated web components SHALL use shared UI components where appropriate and Tailwind utilities for static component styles. They SHALL NOT introduce component-scoped stylesheets or CSS Modules. Data-dependent values such as an avatar's size or colour MAY be applied through React style props. Migrations SHALL preserve existing semantic HTML, class behaviour, responsive layouts, interaction states, and direction-sensitive presentation.

#### Scenario: Existing component styling is migrated

- **WHEN** a web component is migrated from styled-components
- **THEN** it retains its existing HTML semantics and visual behaviour
- **AND** its styling uses shared UI, Tailwind utilities, or React style props for data-dependent values

#### Scenario: New static component styling is added

- **WHEN** a contributor adds static styling to a new or migrated component
- **THEN** they use Tailwind utilities or existing shared UI component props
- **AND** they do not add a component-scoped stylesheet

#### Scenario: Production dependency is removed

- **WHEN** the web styling migration is complete
- **THEN** application production source contains no styled-components imports
- **AND** styled-components is absent from the application manifest and lockfile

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

### Requirement: Direct calendar navigation

The shared web calendar SHALL show a month grid with labelled month and year selectors and previous and next month buttons. Navigating SHALL preserve the entered value until the member selects a day.

#### Scenario: Jump to a distant date

- **WHEN** a member selects a year and month in the calendar
- **THEN** the grid shows that month and honours the field’s date limits
- **AND** closing the calendar without selecting a day preserves the original value

### Requirement: Localised calendar input

Shared web calendars SHALL use the active language, format numeric input progressively, and offer Today within the field’s permitted dates. Diagnostic fields SHALL use UTC and other dates SHALL use the form’s calendar day.

#### Scenario: Correcting a partial timestamp

- **WHEN** an administrator selects a date while correcting a partially typed diagnostic timestamp
- **THEN** the input combines the selected date with a valid trailing time in 24-hour format or midnight if absent or invalid

#### Scenario: An extreme year is entered

- **WHEN** a member opens the picker with an extreme year in the field
- **THEN** calendar navigation remains responsive and the original text stays editable
