## MODIFIED Requirements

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
- **AND** after successful verification and saving, the URL persists and appears in the member's profile sidebar

#### Scenario: Check an instance and account before saving

- **WHEN** a member adds or changes a Mastodon URL
- **THEN** the system checks the host's public Mastodon software metadata and matches the public WebFinger profile link to the submitted profile URL
- **AND** the requests use fixed HTTPS endpoints on a public destination, with limits on redirects, time, size and concurrency

#### Scenario: Preserve the saved profile on verification failure

- **WHEN** the instance or profile cannot be confirmed
- **THEN** the system explains that it could not verify the Mastodon profile and preserves the saved link
- **AND** an omitted or unchanged link requires no remote check during other edits

#### Scenario: Clear a Mastodon profile link

- **WHEN** a member saves an empty Mastodon field
- **THEN** the Mastodon link is removed from the sidebar without a remote check

#### Scenario: Reject invalid profile URLs

- **WHEN** an update contains a Mastodon value outside the supported URL format
- **THEN** the update is rejected without changing the saved link

#### Scenario: Hide external contact details

- **WHEN** the existing profile visibility rules hide external contact details
- **THEN** the Mastodon URL is omitted from the profile response
