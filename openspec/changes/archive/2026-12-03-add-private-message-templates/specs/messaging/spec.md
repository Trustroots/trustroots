## ADDED Requirements

### Requirement: Private message templates

The system SHALL let a member save and clear a plain-text hosting welcome
template and traveller contact template. The saved templates SHALL be accessible
through messaging only to the account that owns them.

#### Scenario: Save templates for later

- **WHEN** a member saves their templates
- **THEN** the templates are available to that member in subsequent conversations
- **AND** other members cannot retrieve the saved text

#### Scenario: Insert a template in a conversation

- **WHEN** a member inserts a saved template in the web composer
- **THEN** the composer appends its text and preserves its line breaks
- **AND** the member can edit the resulting draft before choosing to send it
