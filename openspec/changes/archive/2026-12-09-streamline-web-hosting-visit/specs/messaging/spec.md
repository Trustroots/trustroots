## ADDED Requirements

### Requirement: Arrival and duration in the web hosting composer

The web hosting composer SHALL accept an arrival date in `dd-mm-yyyy` format and
a positive whole number of days. A new hosting draft SHALL prefill arrival with
the member's local calendar date two days ahead.

#### Scenario: Dated visit

- **WHEN** a member enters a valid arrival date and stay length
- **THEN** the message includes the arrival date and a departure date that many calendar days later

#### Scenario: Undated visit

- **WHEN** a member leaves both arrival and stay length empty
- **THEN** the message can be sent without dates

#### Scenario: Invalid visit dates

- **WHEN** a member enters an invalid date or duration, leaves just one field empty, or specifies a departure beyond the supported calendar
- **THEN** the composer shows guidance and prevents sending the hosting message

### Requirement: Long descriptions in the web hosting composer

The web hosting composer SHALL provide a bounded scroll area for the host's
description and keep the acknowledgement and visit fields outside that area.

#### Scenario: A long description on a phone

- **WHEN** a member opens hosting mode with a description longer than the reading area
- **THEN** the member can scroll to the end of the description independently
- **AND** the member can reach the date fields, acknowledgement, editor and send control

### Requirement: Sent hosting message summary

The system SHALL store explicit description acknowledgements with their hosting
message. The web conversation SHALL show both participants the arrival date in
`dd-mm-yyyy` format and the duration in calendar days for dated hosting messages,
and indicate when the sender acknowledged reading the description.

#### Scenario: An acknowledged message is reopened

- **WHEN** a participant opens a conversation containing an acknowledged hosting message
- **THEN** the message still shows the acknowledgement

#### Scenario: No recorded acknowledgement

- **WHEN** a message has no recorded acknowledgement
- **THEN** the conversation does not claim the sender read the description

### Requirement: Conversation safety note disclosure

The web conversation SHALL show a compact Safety note control with its
guidance collapsed initially.

#### Scenario: A member opens the safety note

- **WHEN** a member activates Safety note
- **THEN** the conversation shows the full safety guidance
- **AND** the member can collapse it using the same control
