## ADDED Requirements

### Requirement: Administrative chat activity overview

The Nostr administration page SHALL show the number of messages returned by the room reader (up to 200) and latest message time for each configured chat, including volunteering. Only administrators SHALL be able to request this summary. The response SHALL omit message content and author details.

#### Scenario: An administrator checks the rooms

- **WHEN** an administrator opens or refreshes the activity overview
- **THEN** each room displays its recent activity, an empty state, or an unavailable state if its relay query failed
