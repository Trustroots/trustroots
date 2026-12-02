## ADDED Requirements

### Requirement: Audit links to admin records

The admin audit log SHALL link recognised entries to existing administration
pages using the recorded request identifiers. The table SHALL show readable
labels and keep the original API route available in expandable details. Entries
without a usable destination SHALL render without a link.

#### Scenario: Open a member conversation

- **WHEN** a Messages audit entry records two valid participant IDs
- **THEN** its link opens the admin Messages view for that pair

#### Scenario: Open a support case or message review

- **WHEN** an audit entry identifies a support case or a message review
- **THEN** its link opens that case or review in its normal admin view
