## MODIFIED Requirements

### Requirement: Member session controls and expiry

The system SHALL let an authenticated member list their own active sessions
using opaque identifiers and identify the current session. Session controls
SHALL expose no browser fingerprint or precise location. Individual revocation
and account-wide sign-out SHALL require the member's current password. The
system SHALL enforce a seven-day idle and 28-day absolute lifetime for every
signed-in member, including administrators and welcome-team greeters. Privileged
admin tooling SHALL use a separate confirmation window that can begin at a
completed browser sign-in with verified MFA or at a successful admin confirmation. Revoked records SHALL remain as tombstones until absolute expiry so
concurrent requests cannot recreate revoked sessions. Session-control responses
SHALL not be cached, and mutations SHALL use a dedicated shared request limit.
Deployments SHALL create the MemberSession TTL index because production disables
automatic index creation.

#### Scenario: Member reviews active sessions

- **WHEN** a member opens session controls
- **THEN** they see active sessions for their own account, including which one
  is current
- **AND** the response does not expose browser fingerprints or precise location

#### Scenario: Member revokes one session

- **WHEN** a member submits the current password to revoke one of their sessions
- **THEN** that session cannot access authenticated routes again
- **AND** other sessions remain active

#### Scenario: Member signs out everywhere

- **WHEN** a member submits the current password to sign out everywhere
- **THEN** the account authentication version increments
- **AND** every existing session requires sign-in again

#### Scenario: Session reaches an idle or absolute lifetime

- **WHEN** a member session reaches its idle or absolute lifetime
- **THEN** the server destroys the session and requires sign-in again
