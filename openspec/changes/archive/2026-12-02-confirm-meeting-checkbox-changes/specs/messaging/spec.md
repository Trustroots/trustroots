## ADDED Requirements

### Requirement: Confirm meeting checkbox changes

The web conversation SHALL ask members to confirm a change when they check or uncheck the meeting checkbox. It SHALL retain the existing answer until the member confirms the change.

#### Scenario: Member checks or unchecks the meeting checkbox

- **WHEN** a member toggles the meeting checkbox
- **THEN** a dialog asks them to confirm the proposed change
- **AND** the conversation saves the change only if the member confirms

#### Scenario: Member dismisses the meeting dialog

- **WHEN** a member cancels or dismisses the confirmation dialog
- **THEN** the checkbox retains its previous value and no change is saved

#### Scenario: Only one member has confirmed

- **WHEN** a member has confirmed and the other participant has yet to confirm
- **THEN** the conversation tells the confirming member that it is awaiting the other participant’s confirmation
