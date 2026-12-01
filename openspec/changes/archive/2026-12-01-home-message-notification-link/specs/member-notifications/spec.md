## ADDED Requirements

### Requirement: Homepage link to message notification preferences

The signed-in homepage SHALL link to the member's message email preferences above the feed when message emails are off and the member has no active Android message alerts.

#### Scenario: Member has no message alerts

- **WHEN** a signed-in member with both channels off opens the homepage
- **THEN** a link takes them directly to the settings where they can enable message emails

#### Scenario: Member already receives alerts

- **WHEN** a member uses individual message emails, a daily or weekly digest, or an active Android registration
- **THEN** the homepage omits the link

#### Scenario: Signed-out visitor

- **WHEN** a visitor opens the homepage without signing in
- **THEN** the homepage omits the link
