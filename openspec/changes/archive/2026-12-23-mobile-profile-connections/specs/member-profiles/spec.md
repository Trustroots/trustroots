## MODIFIED Requirements

### Requirement: React profile viewing

The system SHALL render member profile views with the React application shell
with the existing access rules and working links to each section.

#### Scenario: Member opens a profile tab

- **WHEN** an authenticated member opens a profile about, overview,
  accommodation, contacts, circles or experience-history URL
- **THEN** the React shell displays the requested content and profile navigation
- **AND** profile data and privacy rules continue to come from the existing APIs

#### Scenario: Member follows a profile action

- **WHEN** a member follows an edit, message, contact or experience-writing link
  from a profile view
- **THEN** the existing destination URL and access rule are retained

#### Scenario: Member opens an unavailable profile

- **WHEN** an authenticated member opens a profile that does not exist
- **THEN** the profile view displays the missing-member state

#### Scenario: Angular page links to a profile tab

- **WHEN** a member follows a named-state link from an Angular page
- **THEN** the browser opens the corresponding React-owned profile URL

#### Scenario: Member reads a desktop profile

- **WHEN** a member views a full desktop profile
- **THEN** About, Hosting, available Contacts and enabled Experiences share
  one page with the overview in the sidebar
- **AND** the section links stay below the site header during scrolling
- **AND** manual scrolling highlights the visible section without rewriting
  the URL, while selecting a link replaces the current history entry
- **AND** a visible hosting status beside the name links to the single offer

#### Scenario: Member has a long list of contacts

- **WHEN** more than twelve contacts match the current desktop search
- **THEN** the first twelve appear in the selected order, pending first
- **AND** the viewer can expand all matches without leaving the profile

#### Scenario: Member reads experiences on desktop

- **WHEN** the viewer approaches Experiences or opens a direct link
- **THEN** the list loads with the existing visibility rules and filters
- **AND** a link to a visible entry brings it below the sticky navigation
- **AND** a failed request can be retried and writing uses the separate form

#### Scenario: Member opens another profile layout

- **WHEN** a member uses an embedded preview or a mobile profile with
  Experiences disabled
- **THEN** the existing layout and navigation remain available

#### Scenario: Member opens a mobile profile

- **WHEN** a member uses a full mobile profile with Experiences enabled
- **THEN** Connections in the bottom bar jumps to All after Hosting
- **AND** the Overview count opens Experiences in the same scroll
- **AND** embedded previews and writing an experience retain their own views

#### Scenario: A contact also shared an experience

- **WHEN** a contact and experience author are the same member
- **THEN** All shows them once with both sets of permitted details
- **AND** experiences come first followed by the remaining contacts
- **AND** each filter shows every matching person without a preview limit
- **AND** removing a contact leaves the experience intact

#### Scenario: Member follows an existing mobile section link

- **WHEN** a member opens a link to Contacts, Experiences or an experience card
- **THEN** the matching filter opens and the target is visible below the bars
- **AND** changing filters does not add browser history entries
- **AND** private feedback, pending actions and retries keep their access rules
