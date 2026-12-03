## ADDED Requirements

### Requirement: Update a circle membership reason

A member SHALL be able to add, edit or clear their own reason from the web page of a circle they belong to. The system SHALL apply the same reason validation as when joining.

#### Scenario: An existing member adds a reason

- **WHEN** a member saves a valid reason for a circle they already belong to
- **THEN** the system saves the reason on that membership and preserves the join date and member count

#### Scenario: An existing member clears a reason

- **WHEN** a member saves an empty reason
- **THEN** the system removes the saved reason and retains the membership

#### Scenario: A non-member tries to save a reason

- **WHEN** a signed-in user submits a reason for a circle they do not belong to
- **THEN** the system rejects the request

### Requirement: Show reasons for circles in common

The web profile and conversation views SHALL show a member's saved reasons alongside the relevant circles in Circles in common when the viewer is permitted to see the reasons.

#### Scenario: A member views a shared circle with a reason

- **WHEN** a signed-in member views Circles in common for a member whose reasons they can see
- **THEN** each shared circle with a saved reason displays that member's reason
