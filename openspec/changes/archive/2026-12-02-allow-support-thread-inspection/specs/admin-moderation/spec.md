## MODIFIED Requirements

### Requirement: Conversation and reference inspection

The system SHALL let administrators and Support volunteers list message threads for a selected member and inspect the conversation between two identified members. Reference-thread browsing SHALL be restricted to administrators.

#### Scenario: Administrator inspects messages between members

- **WHEN** an authorised administrator requests messages between two valid members
- **THEN** the system displays the messages available for moderation, including shadow-hidden content

#### Scenario: Administrator inspects member threads

- **WHEN** an authorised administrator queries threads by a member identifier or username
- **THEN** the system returns the matching threads

#### Scenario: Administrator submits an invalid member identifier for inspection

- **WHEN** an authorised administrator submits a malformed member identifier
- **THEN** the system rejects the request with an error response

#### Scenario: Support volunteer reads an unreported member conversation

- **WHEN** a Support volunteer opens a member’s threads from Support member search and selects a conversation
- **THEN** retained messages in both directions, including shadow-hidden content, are available regardless of whether a report exists
- **AND** inspection preserves participant read state
- **AND** thread lists omit recipient email addresses

#### Scenario: Support inspection cannot be audited

- **WHEN** an audit entry for the acting Support volunteer and queried member identifiers cannot be saved
- **THEN** the system returns an error without releasing thread data

### Requirement: Support team access

The `support-team` role SHALL grant current greeter tools, allowlisted member search and details including restricted profiles and account status, internal member notes and internal follow-up flag management, plus audited read-only access to member message threads. Only administrators SHALL grant or remove this role. Support volunteers SHALL be able to apply shadowbans and suspensions from the support member page. Support volunteers SHALL be denied moderation of their own account and administrator accounts, and SHALL be denied replacing a suspension with a shadowban. General role management, exports, and audit browsing SHALL remain restricted.

#### Scenario: Support volunteer investigates an account

- **WHEN** a support volunteer searches for a suspended member
- **THEN** safe account details and status are available without authentication tokens or IP history
- **AND** staff role changes remain denied

#### Scenario: Support volunteer restricts a member

- **WHEN** a support volunteer confirms a shadowban or suspension for an eligible member
- **THEN** the account status updates and the request is recorded in the audit log

#### Scenario: Support team member opens a hidden profile

- **WHEN** a Support team member opens the profile from the Support member page for a hidden account
- **THEN** the profile view displays the available member profile content
- **AND** the full administrator report and its API remain restricted to administrators

#### Scenario: Support team member follows a username report link

- **WHEN** a Support team member opens `/admin/user/:username`
- **THEN** the route displays the allowlisted Support member view
- **AND** an administrator at the same URL sees the full administrator report
