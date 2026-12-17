## ADDED Requirements

### Requirement: Search by profile languages

Map and member search SHALL let members select all their profile languages in one action and match people who speak at least one of them.

#### Scenario: Member selects their languages

- **WHEN** a member enables the shortcut
- **THEN** their profile languages replace the current language selection without changing other filters

#### Scenario: Member edits or clears the selection

- **WHEN** a member edits the language selection manually
- **THEN** the shortcut is checked exactly when the selected languages match their profile languages in any order
- **AND** switching it off clears the language filter

#### Scenario: Profile has no languages

- **WHEN** a member has no profile languages
- **THEN** the manual picker remains available without the shortcut
