# Member Profiles Specification

## Purpose

Allow members to present themselves to the Trustroots community and manage the
information shown on their profile.

## Requirements

### Requirement: Profile viewing

The system SHALL let signed-in members view their own profile and available
profiles of other members.

#### Scenario: Member views another available profile

- **WHEN** a signed-in member opens another available member's profile
- **THEN** the profile displays that member's public profile information

#### Scenario: Member opens an unavailable profile

- **WHEN** a signed-in member opens a profile that is not available to them
- **THEN** the system shows that the person is not available

### Requirement: Profile completion guidance

The system SHALL guide newly authenticated members to complete their profile.

#### Scenario: New member opens the welcome page

- **WHEN** a newly authenticated member opens the welcome page
- **THEN** the page provides a link to complete their profile

### Requirement: Profile editing

The system SHALL provide signed-in members with editing areas for their profile
description, account details, locations, networks, and profile photo.

#### Scenario: Member opens a profile editing area

- **WHEN** a signed-in member opens one of the supported profile editing areas
- **THEN** the corresponding editing form is available

### Requirement: Profile photo management

The system SHALL accept supported profile-photo uploads and explain when an
upload cannot be used.

The system SHALL keep avatar decoding bounded to the configured input limit (20 MiB by default), one frame,
dimensions no larger than 10,000 by 10,000 pixels, 40 megapixels, bounded
processor resources and time. It SHALL generate and validate all seven
thumbnails in private staging before publishing them in a server-generated
version directory. The server-owned version pointer SHALL change only after
publication succeeds, and a failed upload SHALL preserve the previous pointer
and files. Requests for staging paths SHALL be denied before public static file
serving. Members without a version pointer SHALL continue to use their existing
flat avatar paths.

#### Scenario: Member uploads a supported photo

- **WHEN** a signed-in member uploads a supported profile photo
- **THEN** the system updates their profile photo
- **AND** the profile points to the complete new thumbnail set

#### Scenario: Avatar processing fails during replacement

- **WHEN** processing or saving a new avatar fails
- **THEN** the previous avatar pointer and files remain available
- **AND** temporary input and unpublished output are cleaned up

#### Scenario: Member uploads an unsupported photo

- **WHEN** a signed-in member uploads an unsupported file as a profile photo
- **THEN** the system explains that the file type is not supported

#### Scenario: Image exceeds a processing bound

- **WHEN** a member uploads an image exceeding a configured dimension, frame or
  resource bound
- **THEN** the system rejects the upload and removes private temporary output
- **AND** the previous avatar remains available

#### Scenario: Avatar processing succeeds

- **WHEN** every required thumbnail is generated within the processing bounds
- **THEN** the system publishes the complete processed set with metadata removed

#### Scenario: Processing fails or times out

- **WHEN** thumbnail generation fails or reaches its time budget
- **THEN** the system stops processing and cleans private staging without
  publishing incomplete output

### Requirement: Avatar processing worker lifecycle

The system SHALL run native avatar thumbnail generation in a child process for
each upload.

#### Scenario: The upload deadline expires during processing

- **WHEN** the upload deadline expires while the child process is generating thumbnails
- **THEN** the system SHALL stop the child process and wait for it to exit before
  cleaning the private staging directory and releasing the processing slot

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

### Requirement: Selectable profile languages

The system SHALL identify deprecated catalogue entries and prevent members from adding them as spoken profile languages while retaining existing selections.

#### Scenario: Member searches for a deprecated language

- **WHEN** a member searches the profile language picker for a deprecated entry
- **THEN** the entry is not offered as a new selection

#### Scenario: Member retains or removes an existing deprecated language

- **WHEN** a member already has a deprecated language and saves their profile with that language unchanged or removed
- **THEN** the update succeeds and any retained selection remains legible

#### Scenario: Member submits a new deprecated language directly

- **WHEN** a profile update adds a deprecated language that was not previously selected
- **THEN** the server rejects the update

#### Scenario: Member finds Limburgish

- **WHEN** the language catalogue is shown in English
- **THEN** the `lim` language is labelled Limburgish

### Requirement: Targeted avatar-upload limits

The system SHALL enforce a configurable, shared request limit for authenticated avatar uploads using the account identity and a bounded window.

#### Scenario: Member exceeds the avatar-upload policy

- **WHEN** a member exceeds the configured avatar-upload limit within its window
- **THEN** the request is rejected with HTTP 429 and a `Retry-After` header

### Requirement: Public greeter recognition

The system SHALL derive an allowlisted `isGreeter` profile boolean from the current `welcome-team` role and show a Trustroots greeter badge linking to `/team/greeters`. This badge SHALL be independent of volunteer and alumni badges. It SHALL NOT expose the underlying private role collection.

#### Scenario: Greeter has another volunteer role

- **WHEN** a public greeter profile also qualifies for a volunteer badge
- **THEN** both badges appear with their respective links

#### Scenario: Greeter role is revoked

- **WHEN** the profile is retrieved after removal of `welcome-team`
- **THEN** it no longer displays the greeter badge

### Requirement: Visible profile photo upload limit

The system SHALL show the configured maximum photo file size and supported
formats beside the upload control before selection. It SHALL explain that photos
are resized automatically. The client and server SHALL use the same configured
avatar limit, defaulting to 20 MiB independently of other uploads. Bundled
reverse proxies SHALL allow multipart overhead above that default limit.

#### Scenario: Member prepares to upload a photo

- **WHEN** a member opens photo editing
- **THEN** the upload control describes the supported formats, configured maximum
  file size and automatic resizing

#### Scenario: Member uploads a larger camera photo

- **WHEN** a supported photo exceeds 10 MiB but is within the default 20 MiB limit
  and existing processing bounds
- **THEN** the system accepts it and generates the existing resized JPEG thumbnails
- **AND** the original upload is removed

#### Scenario: Member selects an oversized photo

- **WHEN** a member selects a photo exceeding the configured avatar limit
- **THEN** the client prevents the upload and explains the same limit shown
  beside the control
- **AND** direct uploads exceeding that limit are rejected by the server

### Requirement: Servas profile links

Members SHALL be able to save or clear an optional Servas profile path in the hospitality network editor. Links SHALL use `https://servas.org/` and SHALL follow the existing visibility rules for external contact details.

#### Scenario: Save and view supported Servas paths

- **WHEN** a member saves a `household/fictional-host` or `address/fictional-host` path
- **THEN** the editor preview and profile sidebar link point to that path under `https://servas.org/`
- **AND** the path persists after reloading

#### Scenario: Clear a Servas link

- **WHEN** the member clears and saves the Servas field
- **THEN** the Servas sidebar link is absent

#### Scenario: Reject unsupported paths

- **WHEN** an update supplies a path outside `household/…` or `address/…`, or a path containing whitespace, a query, a fragment or a backslash
- **THEN** the update is rejected

#### Scenario: Hide external contact details

- **WHEN** existing profile visibility rules hide external contact details
- **THEN** the Servas path is omitted alongside other network identifiers

### Requirement: Optional profile language levels

Members SHALL be able to set Basic, Intermediate, Advanced or Native for each selected profile language, or leave its level unspecified. Profiles SHALL display declared levels beside the corresponding language names. Existing language selections SHALL remain unchanged without inferred levels.

#### Scenario: Set and display levels

- **WHEN** a member saves levels for selected languages
- **THEN** those levels persist and appear on their profile and messaging profile summary

#### Scenario: Clear a level or remove a language

- **WHEN** a member clears a level or removes its language
- **THEN** the corresponding level is removed

#### Scenario: Reject invalid level data

- **WHEN** a profile update includes an unsupported level, malformed level map or a level for an unselected language
- **THEN** the server rejects the update

#### Scenario: Preserve existing clients and profiles

- **WHEN** a profile has no declared levels or a client updates other profile fields
- **THEN** existing language selections and any saved levels are preserved
- **AND** removing languages through an existing client removes their saved levels

### Requirement: Gravatar transition

The system SHALL prevent members from starting or resuming Gravatar usage through the UI, profile API or avatar source override. It SHALL preserve existing Gravatar selections and images during the transition, except after a successful local import or when Gravatar confirms the account has no image. The system SHALL allow unrelated profile updates and allow switching to an uploaded photo or no photo. New accounts SHALL default to no photo.

#### Scenario: Member without Gravatar edits their photo

- **WHEN** a member whose current source is not Gravatar opens photo settings
- **THEN** Gravatar is not offered
- **AND** a direct profile API request selecting Gravatar is rejected

#### Scenario: Existing Gravatar member saves their profile

- **WHEN** a current Gravatar member retains that source or saves unrelated changes
- **THEN** the update succeeds and their image is preserved

#### Scenario: Existing Gravatar member switches away

- **WHEN** a current Gravatar member selects no photo or an uploaded photo
- **THEN** the update succeeds
- **AND** Gravatar is no longer offered or accepted by the profile API

#### Scenario: An existing photo is imported automatically

- **WHEN** an authorised request successfully generates every local size and the member still uses the same Gravatar and upload version
- **THEN** the account automatically selects the new local version without a separate consent step
- **AND** failed imports leave the selection unchanged

### Requirement: Circle hashtags in profile descriptions

The web profile's About me section SHALL display a hashtag as a link to
`/circles/{slug}` when its text matches a circle slug in the viewer's circle
directory. Matching SHALL be case-insensitive and support hyphenated slugs.
Unmatched hashtags SHALL remain text, and the existing restrictions on
embedded link destinations SHALL still apply.

#### Scenario: Multiple circles mentioned in a profile description

- **WHEN** a profile description contains `#hackers #hitchhikers and #musicians very welcome.` and all three slugs are visible to the viewer
- **THEN** each of the three hashtags links to its corresponding circle page
- **AND** the surrounding description retains its text and formatting

#### Scenario: Unknown circle hashtag

- **WHEN** a profile description contains a hashtag whose slug is absent from the viewer's circle directory
- **THEN** the hashtag is displayed as plain text

#### Scenario: Long profile description

- **WHEN** a long profile description contains hashtags matching circles visible to the viewer
- **THEN** all matching hashtags link to their corresponding circle pages without any expansion action

### Requirement: Missing Gravatar cleanup on profile view

A successful profile view SHALL trigger a best-effort background check for a profile whose current avatar source is Gravatar. The profile response SHALL NOT wait for the check.

#### Scenario: Gravatar confirms no image exists

- **WHEN** Gravatar returns 404 with its default image disabled
- **THEN** the account switches to no photo only if its Gravatar source, email hash and uploaded avatar version still match the checked account

#### Scenario: No confirmed 404

- **WHEN** the image exists or the request has any other outcome
- **THEN** the account is unchanged

### Requirement: Hitchwiki and Hitchwiki Maps profile links

Members SHALL be able to save or clear separate optional Hitchwiki and Hitchwiki Maps usernames in the web profile network editor. The profile and Test links SHALL use `https://hitchwiki.org/en/User:<username>` for Hitchwiki and `https://maps.hitchwiki.org/account/<username>` for Hitchwiki Maps, encoding each username and opening the link in a new tab. Both usernames SHALL follow the existing visibility rules for external contact details.

#### Scenario: Save or clear a Hitchwiki username

- **WHEN** a member saves a Hitchwiki or Hitchwiki Maps username
- **THEN** the editor and eligible profile viewers can open the corresponding page in a new tab
- **AND** clearing one username removes its profile link independently of the other

#### Scenario: Restrict other-network visibility

- **WHEN** a viewer cannot see a member’s external contact details
- **THEN** the profile response omits the Hitchwiki and Hitchwiki Maps usernames

### Requirement: Profile completion reminders

The member's own profile and the web hosting editor SHALL show independent
reminders linking to the profile editor for a missing About me description or
profile photo.

#### Scenario: Complete a missing profile detail

- **WHEN** a member adds the missing description or profile photo
- **THEN** the reminder for that detail is no longer shown

### Requirement: Full About me description

The web profile SHALL show the complete About me description on initial view, preserving paragraphs and supported rich-text formatting.

#### Scenario: View a long About me description

- **WHEN** a member opens an About me section containing a long, multi-paragraph description
- **THEN** all paragraphs are displayed in order with their supported formatting without any expansion action

### Requirement: Home page profile photo link

The web home page SHALL show a link to the profile photo editor above the member feed for signed-in members who have no configured photo.

#### Scenario: Member without a photo opens the home page

- **WHEN** a signed-in member without a photo follows the link
- **THEN** the profile photo editor opens

#### Scenario: Photo link is unnecessary

- **WHEN** a visitor is signed out or a member has a configured photo
- **THEN** the home page omits the photo editor link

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

### Requirement: Matrix and Signal profile contacts

Members SHALL be able to save or clear one Matrix user ID and one Signal username independently in the Networks editor. Trustroots SHALL validate both formats locally. Both fields SHALL follow the existing visibility rules for external contact details.

#### Scenario: Save a Matrix ID and a Signal username

- **WHEN** a member enters a valid Matrix user ID and Signal username and saves
- **THEN** the profile sidebar displays a matrix.to link for the Matrix ID and the Signal username as plain text

#### Scenario: Clear a contact detail

- **WHEN** a member saves an empty Matrix or Signal field
- **THEN** Trustroots removes that contact detail while preserving the other field if omitted

#### Scenario: Reject invalid contact details

- **WHEN** an update contains an invalid Matrix ID or Signal username
- **THEN** Trustroots rejects the update and preserves the saved contact details

#### Scenario: Hide external contact details

- **WHEN** the existing profile visibility rules hide external contact details
- **THEN** the profile response omits both fields

### Requirement: Server-side Gravatar delivery

Trustroots SHALL deliver existing Gravatar images through the authenticated avatar endpoint, applying visibility and source checks before import. It SHALL fetch only from the fixed provider without viewer credentials, save all standard sizes without expiry and automatically switch to local after successful processing, and return a local fallback on failure.

#### Scenario: An authorised viewer requests a legacy photo

- **WHEN** another authorised viewer requests another size of the saved image
- **THEN** the server reuses the image without contacting Gravatar again

#### Scenario: A member switches away

- **WHEN** a photo was imported but the member has chosen no photo
- **THEN** the server returns the default avatar and removes the imported version

#### Scenario: An account or image is removed

- **WHEN** a member switches away or the account is deleted
- **THEN** its saved copy is removed and a concurrent download cannot restore it
