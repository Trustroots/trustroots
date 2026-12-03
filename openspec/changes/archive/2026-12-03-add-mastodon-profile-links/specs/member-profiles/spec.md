## ADDED Requirements

### Requirement: Mastodon profile links

Members SHALL be able to save or clear one optional Mastodon profile URL in the
Networks editor. The system SHALL accept absolute HTTPS URLs with a single
`/@username` path and optional trailing slash, across Mastodon instances. The
username SHALL contain only ASCII letters, digits and underscores. URLs
containing credentials, a query or a fragment SHALL be rejected. Links SHALL
follow the existing visibility rules for external contact details.

#### Scenario: Save and view a Mastodon profile link

- **WHEN** a member enters a supported Mastodon profile URL
- **THEN** the editor offers a link to open the entered profile
- **AND** after saving, the URL persists and appears in the member's profile sidebar

#### Scenario: Clear a Mastodon profile link

- **WHEN** a member saves an empty Mastodon field
- **THEN** the Mastodon link is removed from the sidebar

#### Scenario: Reject invalid profile URLs

- **WHEN** an update contains a Mastodon value outside the supported URL format
- **THEN** the update is rejected without changing the saved link

#### Scenario: Hide external contact details

- **WHEN** the existing profile visibility rules hide external contact details
- **THEN** the Mastodon URL is omitted from the profile response
