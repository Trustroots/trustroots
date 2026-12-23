# Site Presentation Specification

## Purpose

Present consistent site navigation, media resources, and deployed-code
information across Trustroots pages.

## Requirements

### Requirement: Shared site footer

The system SHALL provide a consistent footer across the main site and
administration interface, including its core information and safety links and
applicable photo credits.

#### Scenario: Visitor views a page with the shared footer

- **WHEN** a visitor views a page that displays the shared footer
- **THEN** the footer provides links to volunteering, rules, safety, FAQ,
  privacy, and contact information
- **AND** displays applicable photo credits

#### Scenario: Administrator views the administration footer

- **WHEN** an authorised administrator views an administration page
- **THEN** the administration footer uses the shared footer presentation

### Requirement: Deployed-code provenance

The system SHALL display available deployed-code provenance in the footer,
including a link to the source commit and its deployment timestamp.

#### Scenario: Build metadata is available

- **WHEN** a page is rendered with valid build metadata
- **THEN** the footer displays the commit timestamp and short commit identifier
- **AND** links to the corresponding source commit

#### Scenario: Production image has no Git checkout

- **WHEN** a production image is built without a Git checkout
- **THEN** build-time metadata remains available for the deployed-code footer link

### Requirement: Media resources

The system SHALL provide links from the media page to the current Trustroots
community media repository and its downloadable assets.

#### Scenario: Visitor opens a media resource

- **WHEN** a visitor selects a style guide, screenshot collection, media archive, or logo download on the media page
- **THEN** the selected resource resolves in the Trustroots community media repository

### Requirement: React page shell

The system SHALL render administration, public pages, circle pages and member workflows with the React application shell.

#### Scenario: Visitor opens a React-owned public page

- **WHEN** a visitor directly opens statistics, support/contact, FAQ, or a read-only informational page
- **THEN** the server renders the React application root and React assets
- **AND** the requested page retains its existing visible content and title

#### Scenario: Administrator opens an administration page

- **WHEN** an authorised administrator directly opens an administration page
- **THEN** the server renders the React application root and admin footer
- **AND** the React client renders the requested administration component

#### Scenario: Guest opens an administration page

- **WHEN** a guest directly opens an administration page
- **THEN** the server redirects the guest to sign in

#### Scenario: Non-admin member opens an administration page

- **WHEN** an authenticated member without the admin role directly opens an administration page
- **THEN** the server redirects the member to the volunteering page

#### Scenario: Visitor opens a member workflow

- **WHEN** a visitor opens a profile, offer search, offer, message, or authentication route
- **THEN** the server renders the React application root and assets

#### Scenario: Visitor opens a circle page

- **WHEN** a visitor opens the catalogue or an accessible circle detail page
- **THEN** the server renders the React application root and assets

#### Scenario: Visitor opens the legacy about route

- **WHEN** a visitor opens `/about`
- **THEN** the React shell preserves the existing redirect to the homepage

### Requirement: React homepage and information pages

The system SHALL render `/`, `/about` and `/safety` through the existing React application shell and preserve circle landing queries, guest signup links, photo credits and existing page content.

#### Scenario: Visitor opens a migrated page

- **WHEN** an eligible visitor opens a migrated route
- **THEN** the server renders the React root and assets
- **AND** the page retains its existing content and access rules

#### Scenario: Visitor continues to another workflow

- **WHEN** the visitor follows an onward link or completes a page action
- **THEN** the existing API behaviour and destination remain available
- **AND** onward destinations render through the React application shell

### Requirement: React member entry pages

The system SHALL render welcome, navigation and member search using the
existing React application shell while preserving their member-only access
and links into other application workflows.

#### Scenario: Member opens an entry page

- **WHEN** a signed-in member opens `/welcome`, `/navigation` or `/search/members`
- **THEN** the page uses the React root and assets
- **AND** its existing content, title and footer visibility are preserved

#### Scenario: Guest opens an entry page

- **WHEN** a guest opens one of the member entry pages
- **THEN** the guest is redirected to sign in

#### Scenario: Member searches from a link

- **WHEN** a member opens `/search/members?search=sample`
- **THEN** the search field and results use the supplied query
- **AND** result links open the existing profile workflow

#### Scenario: Member leaves an entry page

- **WHEN** a member follows a link to another member workflow
- **THEN** the destination renders through the React application shell
- **AND** signing out from navigation ends the authenticated session

### Requirement: React contact confirmation

The system SHALL render `/contact-confirm/:contactId` through the existing React application shell and preserve member-only access, recipient checks, missing or confirmed requests and confirmation submission.

#### Scenario: Visitor opens a migrated page

- **WHEN** an eligible visitor opens a migrated route
- **THEN** the server renders the React root and assets
- **AND** the page retains its existing content and access rules

#### Scenario: Visitor continues to another workflow

- **WHEN** the visitor follows an onward link or completes a page action
- **THEN** the existing API behaviour and destination remain available
- **AND** onward destinations render through the React application shell

### Requirement: React recovery and outcome pages

The system SHALL render `/password/forgot`, `/password/reset/success`, `/password/reset/invalid` and `/confirm-email-invalid` through the existing React application shell and preserve username prefill, recovery submission responses and links into existing authentication workflows.

#### Scenario: Visitor opens a migrated page

- **WHEN** an eligible visitor opens a migrated route
- **THEN** the server renders the React root and assets
- **AND** the page retains its existing content and access rules

#### Scenario: Visitor continues to another workflow

- **WHEN** the visitor follows an onward link or completes a page action
- **THEN** the existing API behaviour and destination remain available
- **AND** onward destinations render through the React application shell

### Requirement: React contact creation

The system SHALL render `/contact-add/:userId` through the existing React application shell while preserving authentication, profile activation, editable contact messages and existing contact outcomes.

#### Scenario: Member creates a connection

- **WHEN** an activated member opens another member's contact-add page
- **THEN** the page checks the recipient and existing connection before offering submission
- **AND** the edited message is submitted through the existing contact API
- **AND** success and duplicate responses retain their existing meaning

#### Scenario: A connection cannot be offered

- **WHEN** the visitor is unauthenticated, inactive, the recipient is missing, or the recipient is the same member
- **THEN** the existing sign-in, activation or explanatory response is shown
- **AND** no contact creation form is offered

#### Scenario: Member follows a profile link

- **WHEN** the member cancels or follows an onward profile link
- **THEN** the existing React-owned profile workflow loads

### Requirement: React experience writing

The system SHALL render `/profile/:username/experiences/new` in the React shell using the existing experience form, recipient profile and experiences feature setting, with links back to the existing profile and experience history.

#### Scenario: Member shares an experience

- **WHEN** a signed-in member opens a recipient's experience-writing URL with experiences enabled
- **THEN** the recipient is loaded through the existing profile API
- **AND** the existing interaction, recommendation, feedback and submission workflow is available
- **AND** duplicate and self-experience outcomes remain available

#### Scenario: Experience writing is unavailable

- **WHEN** experiences are disabled or the recipient cannot be loaded
- **THEN** no experience submission form is displayed
- **AND** the page provides a return link or an explanatory error

### Requirement: Responsive client presentation

The system SHALL render the React client with Bootstrap 5 styles and supported
React Bootstrap components while retaining responsive navigation and usable
forms, dialogs, tabs and page layouts.

#### Scenario: Visitor opens a page on a narrow viewport

- **WHEN** a visitor opens a public or member page on a narrow viewport
- **THEN** navigation and page content remain available without horizontal overflow

#### Scenario: Member uses an interactive widget

- **WHEN** a member opens a dialog, changes a tab or uses a navigation menu
- **THEN** the widget responds to the member's action and remains accessible

### Requirement: Public greeter team page

The public `/team/greeters` page SHALL explain how greeters welcome new members, show the current eligible roster, and link Want to join to `/support?category=volunteering`. The existing team page SHALL link to it. The roster SHALL provide loading, empty and failure states and placeholder avatars to signed-out visitors.

#### Scenario: Visitor opens the greeter page directly

- **WHEN** a visitor navigates to `/team/greeters`
- **THEN** the page renders without requiring authentication and includes the volunteering enquiry link

### Requirement: Minimal public greeter roster

`GET /api/greeters` SHALL return `{ greeters: [{ _id, username, displayName }] }` containing only public `welcome-team` accounts without suspended or shadowban roles. Results SHALL be sorted by display name and username and limited to 500. No private account fields SHALL be returned.

#### Scenario: Restricted greeter accounts exist

- **WHEN** a roster is requested
- **THEN** hidden, suspended and shadowbanned greeters are omitted

### Requirement: Desktop member navigation shortcuts

The signed-in desktop header SHALL show dropdowns on hover and keyboard focus. Circles SHALL list at most ten of the member's own circles, with Hackers first when joined and the remaining circles sorted by descending member count. Search SHALL offer “Find member by name” linking to `/search/members`. Primary Circles and Search links SHALL retain their destinations, and mobile navigation SHALL retain its existing behaviour.

#### Scenario: Member opens circle shortcuts

- **WHEN** a desktop member hovers over or focuses Circles
- **THEN** up to ten joined circles are available as links to circle detail pages, with Hackers first when joined and the remainder ordered by member count
- **AND** a member with no circles has no empty dropdown

#### Scenario: Member opens name search

- **WHEN** a desktop member hovers over or focuses Search
- **THEN** the member name search shortcut is available

#### Scenario: Member uses mobile navigation

- **WHEN** a member uses the header on a mobile viewport
- **THEN** Circles and Search retain their direct links without hover dropdowns

### Requirement: Owned site header navigation

The web client SHALL render the site header with owned markup and the Support
and Profile dropdowns with the shared UI package. Desktop dropdown content SHALL
retain ordinary links and actions. The mobile navigation SHALL retain its
existing menu link.

#### Scenario: Open and dismiss a desktop dropdown

- **WHEN** a signed-in member activates a desktop dropdown with the keyboard
- **THEN** the dropdown opens and Tab reaches its first link
- **AND** Escape dismisses the dropdown and returns focus to its trigger

#### Scenario: Follow a Support link with the pointer

- **WHEN** a signed-in member hovers over the desktop Support trigger
- **THEN** the dropdown opens and stays open while the pointer moves to a link

### Requirement: Site-owned header navigation styles

The web client SHALL style its fixed header, navigation lists and dropdown
panels using site-owned styles. The header SHALL preserve its responsive
navigation and show keyboard focus in its desktop dropdowns.

#### Scenario: Open a desktop navigation panel

- **WHEN** a member opens a header dropdown on desktop
- **THEN** the panel is positioned next to its trigger using the document direction
- **AND** its links remain legible and keyboard focus is visible

#### Scenario: Read the profile dropdown's information links

- **WHEN** the information links are wider than the profile panel
- **THEN** they wrap onto additional rows within the panel
- **AND** the information links omit Foundation and Media

#### Scenario: Use navigation on a narrow screen

- **WHEN** a member uses the site on a narrow screen
- **THEN** the header stays fixed and the mobile navigation links remain visible

### Requirement: Consistent formatted content

The browser SHALL render descriptions, notes, message bodies and message previews using a shared formatting policy aligned with the server formatter. Only supported formatting elements, per-element attributes and link schemes SHALL be retained. Message content SHALL retain only same-origin HTTP links. Plain-text excerpts SHALL be derived from complete markup, and externally supplied editor content SHALL use the same formatting policy without disturbing ordinary typing.

#### Scenario: Formatted content is displayed

- **WHEN** an existing display surface receives formatted content
- **THEN** supported formatting and text are retained under the shared policy
- **AND** unsupported elements and attributes are omitted

#### Scenario: A member expands a description

- **WHEN** a description exceeds its preview limit
- **THEN** the collapsed preview is literal plain text
- **AND** expanding it displays the complete formatted content under the shared policy

#### Scenario: An editor receives replacement content

- **WHEN** initial or externally replaced editor content is applied
- **THEN** the shared formatting policy is applied before insertion
- **AND** ordinary input does not reset the caret or emit duplicate changes

### Requirement: Non-clickable links in user-written content

The web application SHALL render all anchors embedded in user-written content as their visible children without clickable destinations, preserving supported formatting. This SHALL apply to existing and new content, previews and administrative displays. Stored content, emails and exports SHALL remain unchanged.

#### Scenario: Display a linked description or message

- **WHEN** user-written content contains external, internal, relative, email or telephone links
- **THEN** its labels and supported formatting remain visible without clickable anchors
- **AND** application navigation outside that content remains clickable

### Requirement: Editor formatting without link controls

The shared rich text editor SHALL omit link creation and clickable link previews while retaining other formatting controls and pasted HTML.

#### Scenario: Select text in the editor

- **WHEN** a member selects draft text
- **THEN** formatting controls are available without a link tool

### Requirement: Dedicated profile network exceptions

Outbound destinations in a web profile’s Elsewhere section SHALL open in a new tab using `target="_blank"` and `rel="noopener noreferrer"`. Only a signed-in member with their own saved Couchsurfing handle SHALL be offered a Couchsurfing destination from a profile entry or the profile editor. Both entry points SHALL show a warning and require confirmation before opening the destination in a new tab.

#### Scenario: View hospitality networks

- **WHEN** a visitor follows an outbound profile network link other than Couchsurfing
- **THEN** that destination opens in a new tab and the Trustroots profile stays open

#### Scenario: Identify a network on desktop

- **WHEN** a visitor hovers over an Elsewhere profile entry on desktop
- **THEN** the full network name appears as a hover label

#### Scenario: Confirm a Couchsurfing destination

- **WHEN** a signed-in member with a saved Couchsurfing handle selects a Couchsurfing profile entry or tests their handle in the profile editor
- **THEN** a warning offers the choice to cancel or to open the Couchsurfing profile in a new tab
- **AND** dismissing the warning opens no tab

#### Scenario: View Couchsurfing without a saved handle

- **WHEN** a visitor has no saved Couchsurfing handle of their own
- **THEN** a displayed Couchsurfing profile handle remains plain text and the editor offers no Couchsurfing Test action

### Requirement: Shared web design tokens

The web client SHALL expose existing brand and text colours, surfaces, typography,
component padding, radii and notification badge colour as `--tr-*` root CSS custom
properties derived from the existing Less variables. The initial token bridge
SHALL preserve the current appearance and be included in LTR and RTL stylesheets.

#### Scenario: CSS and React consumers share notification colour

- **WHEN** the web client renders a notification badge
- **THEN** its React styling uses the shared notification background token
- **AND** the resolved colour matches the existing Less notification colour

#### Scenario: Direction-independent token availability

- **WHEN** a member opens the client in an LTR or RTL language
- **THEN** the root design tokens are available to CSS and TSX styles
- **AND** the existing brand colours and component dimensions are preserved

### Requirement: Isolated utility styles

The web client SHALL use prefixed Tailwind utilities and shared design tokens
alongside its own global styles. The production web client SHALL build without
the Bootstrap stylesheet, package or compatibility shim. Utility classes SHALL
take precedence over global element rules for the same property.

#### Scenario: Existing pages retain their styling

- **WHEN** a visitor opens a migrated web page
- **THEN** its form controls and responsive layout retain their presentation and behaviour
- **AND** its direction-sensitive layout follows the selected reading direction

#### Scenario: Utilities use shared tokens in both directions

- **WHEN** a web component uses a prefixed brand utility in LTR or RTL
- **THEN** the utility resolves to the corresponding shared design token

#### Scenario: Utilities override legacy element rules

- **WHEN** a button carries a prefixed border radius or cursor utility
- **THEN** the utility value takes precedence over the global element rule

### Requirement: Owned UI primitives

The web client SHALL provide reusable Button, Alert, Badge and Spinner
primitives independent of application configuration and translations. Their
styles SHALL be prefixed Tailwind utilities using theme tokens declared by the
UI package, SHALL use shared design values and SHALL preserve existing
presentation. Every button-styled element in the app SHALL render through the
owned Button, which consumers configure by variant, intent and size rather than
by class names.

#### Scenario: Language loading fails

- **WHEN** the language selector cannot load its options
- **THEN** it displays the existing warning using the owned Alert primitive
- **AND** the warning retains its alert semantics

#### Scenario: Accessible controls and status

- **WHEN** a consumer renders a button, alert or loading indicator
- **THEN** the primitive exposes appropriate native or ARIA semantics
- **AND** its text is supplied by the consumer

#### Scenario: Link styled as a button

- **WHEN** a consumer gives the Button a link to render
- **THEN** the link shows the button look
- **AND** it remains a link with its own destination

#### Scenario: Button without a type

- **WHEN** a consumer renders a Button without a type inside a form
- **THEN** activating it does not submit the form

### Requirement: Owned badges

The web client SHALL render badges, including counts, notification counters
and status tags, with the owned Badge primitive. Callers SHALL choose its
appearance through the primitive's variant, intent and size options
rather than badge class names, and the primitive SHALL offer only options that
the client uses.

#### Scenario: Profile counts

- **WHEN** a profile shows its contacts or experiences count
- **THEN** the count is an owned Badge
- **AND** pending experiences add a notification dot to the Badge

#### Scenario: Unread messages

- **WHEN** a member has unread messages
- **THEN** the header's Messages link shows the count in an owned Badge at its
  end corner, in both reading directions

#### Scenario: Tests identify badges

- **WHEN** a test or stylesheet needs to find a badge
- **THEN** it uses the Badge's `data-slot`, `data-variant` and `data-intent`
  attributes instead of class names

### Requirement: Recently active people on the homepage

The homepage SHALL show signed-in members up to nine visible confirmed contacts or public positive recommenders who were active within the last 30 days. Each person SHALL appear once, with the most recently active first and activity shown as a coarse band inside their card.

#### Scenario: A signed-in member has recent connections

- **WHEN** a signed-in member opens the homepage
- **THEN** Trustroots updates, the connections map and recent connections appear in that order when each is available, below the fixed navigation and above the introductory content
- **AND** cards are laid out in three columns on desktop and fewer columns on narrower screens
- **AND** hidden, restricted and mutually blocked profiles are excluded

#### Scenario: A visitor opens the homepage

- **WHEN** a signed-out visitor opens the homepage
- **THEN** the page does not request or display personalised member cards

### Requirement: Hosting map for connections

The signed-in homepage SHALL show approximate hosting locations for visible confirmed contacts and public positive recommenders with current visible hosting offers, regardless of recent activity. It SHALL also show approximate meeting locations for eligible connections who are happy to meet and are not hosting. Offers restricted to the member's circles SHALL require a shared circle.

#### Scenario: A connection has an older activity date

- **WHEN** a connection with a visible current offer was last active more than 30 days ago
- **THEN** their approximate pin appears on the map
- **AND** they are omitted from the recent cards

#### Scenario: A member opens a hosting pin

- **WHEN** a signed-in member opens a hosting pin
- **THEN** the popup shows the host's name and a separate link to their hosting offer

#### Scenario: A connection is happy to meet

- **WHEN** a connection has ongoing meeting availability set to yes and has explicitly selected that they cannot host
- **THEN** the viewer sees one approximate pin identified as a meeting location
- **AND** its popup links to the member's offer details

#### Scenario: A connection can host and meet

- **WHEN** a connection has a visible current hosting offer and is also happy to meet
- **THEN** the map displays only the hosting pin

### Requirement: Shared web tooltips

The web client SHALL render shared tooltips with the owned UI package.
Tooltips SHALL open on hover and on keyboard focus where the trigger is
focusable, and SHALL dismiss on Escape without moving focus.

#### Scenario: Read an action hint with the keyboard

- **WHEN** a member focuses a tooltip trigger with the keyboard
- **THEN** the tooltip appears and describes the trigger
- **AND** pressing Escape dismisses the tooltip while the trigger retains focus

#### Scenario: Read why an offer action is disabled

- **WHEN** an offer form has a disabled action with an explanatory hint
- **THEN** the member can reveal the reason with the pointer or keyboard
- **AND** the action remains disabled

### Requirement: Statistics experience context and encouragement

The statistics page SHALL explain that Trustroots did not have the experience
feature until 2021. When a signed-in member has an eligible experience
suggestion, the page SHALL encourage them to write about that contact and link
directly to the contact's experience form.

#### Scenario: Visitor views real-life connection statistics

- **WHEN** a visitor views the real-life connection statistics
- **THEN** the page explains that the experience feature was not available until 2021
- **AND** the page does not show a personalised contact suggestion

#### Scenario: Signed-in member has an eligible contact

- **WHEN** a signed-in member views the statistics page
- **AND** an eligible experience suggestion is available
- **THEN** the page encourages the member to write about the suggested contact
- **AND** the encouragement links to that contact's new-experience page

#### Scenario: Suggestion is unavailable

- **WHEN** a signed-in member has no eligible contact or the suggestion cannot be loaded
- **THEN** the page shows a general encouragement to share an experience from a member's profile
- **AND** the page does not expose a contact identity

### Requirement: Android preview download link

The system SHALL offer a compact link below the shared site navigation in Android browsers to download the signed Trustroots Android preview. In the old Android app the website SHALL use that space for the unsupported-app warning.

#### Scenario: Android visitor views the shared header

- **WHEN** a signed-in or signed-out visitor opens a page with the shared header in an Android browser
- **THEN** the header shows a text link under the navigation
- **AND** following the link opens the existing latest APK page in the same tab

#### Scenario: A member uses the old Android app

- **WHEN** the old Android app identifies itself
- **THEN** the shared header shows the warning and a way to switch apps in place of the generic download link
- **AND** pages without the shared header show the same warning and action above the page content

#### Scenario: Another platform views the shared header

- **WHEN** a visitor opens a page with the shared header from a non-Android browser
- **THEN** the header omits the Android preview download link
