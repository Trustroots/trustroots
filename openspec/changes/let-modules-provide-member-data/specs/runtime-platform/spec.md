## ADDED Requirements

### Requirement: Modules provide a member's export and removal

Each server module that stores member data SHALL provide its export section and
its account removal step through its definition. The users module SHALL build
the export and remove an account from the provided steps without reading other
modules' models.

#### Scenario: A member downloads their data

- **WHEN** a member requests their data export
- **THEN** every provided section is read for that member and included under its section name
- **AND** the file is identical to the one built before modules provided the sections

#### Scenario: A member removes their account

- **WHEN** an account is removed
- **THEN** the provided best-effort removal steps run first and their failures are logged
- **AND** the required steps run next; in a self-service removal the first failing one ends the request with an error, while an admin deletion logs it and continues
