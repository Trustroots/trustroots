# Experiences and References Specification

## Purpose

Let members share and view experiences with other members, and manage the
related reference-thread history.

## Requirements

### Requirement: Experience creation

The system SHALL let a member create a valid public or private experience for
another member where the experience feature is available.

#### Scenario: Member submits a valid experience

- **WHEN** a member submits a valid experience for another member
- **THEN** the system saves the experience with the selected visibility

#### Scenario: Member attempts to create an experience about themselves

- **WHEN** a member attempts to create an experience about themselves
- **THEN** the system rejects the request

#### Scenario: Shadowbanned member submits an experience

- **WHEN** a shadowbanned member submits a valid experience for an active member
- **THEN** the system saves their submission privately without notifying the recipient
- **AND** does not reveal or publish the recipient's reciprocal experience
- **AND** hides the submission from the recipient according to the author visibility rule

#### Scenario: Experience recipient is restricted

- **WHEN** a member submits an experience addressed to a suspended or shadowbanned member
- **THEN** the system reports that the recipient was not found and saves no experience

#### Scenario: Experience notification involves a restricted member

- **WHEN** either party to an experience notification is suspended or shadowbanned
- **THEN** the system sends no notification email

### Requirement: Experience visibility and detail

The system SHALL display experience counts and details according to the
experience visibility rules.

#### Scenario: Member views a public experience

- **WHEN** a member opens a profile with a public experience
- **THEN** the profile displays the experience and its relevant details

#### Scenario: Member views an experience with restricted visibility

- **WHEN** a member is not permitted to view an experience
- **THEN** the system does not expose that experience's protected details

#### Scenario: Experience author is suspended or shadowbanned

- **WHEN** a member views an active member's profile after an experience author is suspended or shadowbanned
- **THEN** the author's experiences are excluded from the profile list, count and pending indicator
- **AND** the author's experience details and paired responses are hidden
- **AND** removing the moderation role restores visibility according to the existing public and private visibility rules

### Requirement: Profile action for an already-shared Experience

The web profile SHALL link the signed-in author to their existing Experience
instead of offering to create another for the same member.

#### Scenario: An author views a member's profile after sharing

- **WHEN** a member views another member's profile and already has an Experience for them
- **THEN** the desktop and mobile profile actions link to the existing card
- **AND** the action works while the author's Experience is pending or public

#### Scenario: A member can still share their own account

- **WHEN** a member views a profile and has not authored an Experience for that member
- **THEN** the profile offers the Share action, including when an incoming Experience awaits a reply

### Requirement: Duplicate experience prevention

The system SHALL identify an existing experience between the same members and
prevent a duplicate experience from being created.

#### Scenario: Member opens an experience form for an existing relationship

- **WHEN** a member opens an experience form where an experience already exists
- **THEN** the system displays the already-shared state instead of a duplicate form

### Requirement: Experiences awaiting a reply on the owner's profile

The web Experiences page SHALL group received Experiences with no reciprocal
Experience for the signed-in profile owner. If their reciprocal Experience was
removed, the received Experience SHALL remain in its ordinary list without a
reply prompt. The removed content SHALL stay hidden.

#### Scenario: An owner has pending and public Experiences awaiting a reply

- **WHEN** an owner opens their Experiences page
- **THEN** the page shows a single section of received Experiences awaiting a reply
- **AND** pending cards appear first, ordered by the earliest publication deadline, with the existing countdown and reply action
- **AND** public cards follow, ordered newest first by default, with their existing reply action
- **AND** public totals include those cards
- **AND** each Experience card appears once

#### Scenario: A member visits someone else's Experiences page

- **WHEN** a signed-in member opens another member's Experiences page
- **THEN** the page follows the existing visibility rules and does not show the owner's reply section

### Requirement: Reference-thread access

The system SHALL provide the supported reference-thread APIs when the
reference feature is enabled, and SHALL leave them unavailable when it is
disabled.

#### Scenario: Client creates and reads a reference thread

- **WHEN** an eligible client uses the supported reference-thread API while the feature is enabled
- **THEN** the system creates and returns the reference-thread data

#### Scenario: Reference feature is disabled

- **WHEN** a client requests a reference-thread route while the feature is disabled
- **THEN** the system reports that the route is unavailable

### Requirement: Browsing public Experiences on member profiles

The public Experience list SHALL support filtering by recorded interaction
and recommendation and ordering by date.

#### Scenario: A member narrows a public list

- **WHEN** a visitor selects interaction or recommendation filters
- **THEN** the list shows primary public Experiences matching every selected filter, including those awaiting a reply, and retains their attached replies
- **AND** a missing interaction or recommendation is excluded from matching an affirmative category
- **AND** the visitor can set newest or oldest first within each group of public cards
- **AND** the result count covers both groups of public cards
- **AND** the public summary and pending Experiences are unaffected

#### Scenario: A member uses a public Experience tag as a filter

- **WHEN** a visitor activates a primary tag in the public list
- **THEN** it toggles the corresponding filter and the result count updates
- **AND** tags on attached replies and cards outside the filtered list remain labels

### Requirement: Public experience statistics

The system SHALL provide aggregate statistics for all Experiences, including
all-time and preceding-90-day totals and the number of experiences whose
author recommends or does not recommend the member described, and the number
of unique member pairs that record a real-life meeting. The system SHALL also
provide all-time and preceding-90-day counts of message conversations whose
first message received a reply, and the positive rate of the latest available
message feedback for replied member pairs. The aggregates SHALL exclude
individual Experience content, message content, member identities, and
visibility status. Experiences without a recommendation and replied threads
without message feedback SHALL be excluded from their respective percentage
denominators.

#### Scenario: Visitor receives public experience statistics

- **WHEN** a visitor requests the public statistics data
- **THEN** the response includes all-time and preceding-90-day counts of public and private Experiences
- **AND** includes the corresponding counts with a recommendation and a non-recommendation
- **AND** includes the corresponding counts where members met in person
- **AND** includes all-time and preceding-90-day counts of conversations whose first message received a reply
- **AND** includes positive and negative latest-feedback counts for replied member pairs
- **AND** includes no individual Experience content, message content, member identity, or visibility-status data

### Requirement: Pending Experiences authored by the profile owner

The web Experiences page SHALL show the signed-in profile owner the
Experiences they authored that are awaiting publication, soonest first.

#### Scenario: An author opens their own Experiences page

- **WHEN** the owner has an authored Experience that is private and has not been removed
- **THEN** the page shows that Experience and its recipient with the existing publication countdown
- **AND** it remains outside incoming lists and public totals

#### Scenario: A different member requests the author's pending list

- **WHEN** a signed-in member asks for another member's pending authored Experiences
- **THEN** the system denies the request and returns none of the private records

### Requirement: Admin-issued Experience change links

The system SHALL let an administrator or support-team member issue a seven-day link for one Experience
and one of its members. Issuing a replacement link for that member and
Experience SHALL invalidate the earlier link. A link SHALL require both the
secret and the matching signed-in member to submit a request.

#### Scenario: Author opens a valid link

- **WHEN** an Experience author opens their unexpired link while signed in
- **THEN** they can propose an edit or request removal

#### Scenario: Recipient opens a valid link

- **WHEN** the recipient opens their unexpired link while signed in
- **THEN** they can request removal but cannot edit the author's Experience

#### Scenario: Link is expired, replaced, or used by another account

- **WHEN** a member tries to submit with an expired or replaced link, or with a link issued to another account
- **THEN** the system denies the request

### Requirement: Experience change review

The system SHALL keep the current Experience unchanged while a change request
awaits staff review. It SHALL allow at most one pending request per
Experience. Administrators and support-team members SHALL be able to approve or reject an edit or
removal request subject to independent support approval, and the requester SHALL be able to see its status.

#### Scenario: Administrator approves an edit

- **WHEN** an administrator approves an author's proposed feedback, recommendation, or interaction changes
- **THEN** those changes replace the current values without changing creation date or visibility
- **AND** the existing restriction on recommending a public respondent does not prevent the approved edit

#### Scenario: Administrator approves removal

- **WHEN** an administrator approves removal of a published or unpublished Experience
- **THEN** it is hidden from member views, APIs, counts, statistics, and future publication
- **AND** its content and decision remain available for administration
- **AND** any reciprocal Experience retains its existing visibility

#### Scenario: Administrator rejects a request

- **WHEN** an administrator rejects a pending request
- **THEN** the Experience remains unchanged
- **AND** the requester can see the rejected status

### Requirement: Reminder for a pending Experience reply

The system SHALL queue at most one reply reminder per Experience from day 11
until the ordinary automatic publication deadline.

#### Scenario: A pending Experience has an eligible recipient

- **WHEN** the Experience is at least 11 days old and is still in the reply window
- **THEN** the worker schedules a reply reminder for its recipient
- **AND** the email links to the sharing form without including pending feedback

#### Scenario: A queued reminder is no longer applicable

- **WHEN** the Experience is public, removed, expired or already has a reciprocal Experience at delivery, including one that was removed
- **THEN** the worker skips the email
- **AND** it also skips unavailable or restricted members and blocked pairs

### Requirement: Recoverable experience drafts

The system SHALL save public experience drafts on the device for seven days,
scoped to the signed-in author and recipient. It SHALL offer explicit restoration
or discarding and SHALL exclude private moderator report text. Storage failures
SHALL leave the form usable and communicate that device recovery is unavailable.

#### Scenario: Member returns after a phone loses power

- **WHEN** a member reopens an unsaved experience within seven days on the same device
- **THEN** the form offers to restore or discard their saved draft
- **AND** restoring recovers public feedback, interactions and recommendation

#### Scenario: Draft belongs to another member or recipient

- **WHEN** the signed-in author or recipient differs from the draft's member pair
- **THEN** the form does not restore or display that draft

#### Scenario: Member confirms saving or discards a draft

- **WHEN** a member's experience is confirmed saved or they discard the draft
- **THEN** the corresponding device draft is removed

### Requirement: Clear experience saving outcomes

The system SHALL show an explicit saving state and confirmed saved state. It SHALL
check uncertain saves before requiring retry and SHALL show saved confirmation
independently of optional private-report delivery. It SHALL display the configured
feedback limit and prevent submission of oversized feedback without removing text.

#### Scenario: Save response is lost

- **WHEN** saving fails with a transport error, server error or conflict
- **THEN** the system reads back the current author's experience once
- **AND** only a confirmed saved experience produces success
- **AND** an unconfirmed save leaves the draft editable and retry available

#### Scenario: Private report is still sending

- **WHEN** an experience is saved and an optional private report is pending
- **THEN** saved confirmation is shown immediately with report sending status
- **AND** a failed report can be retried without saving the experience again

#### Scenario: Feedback exceeds the configured limit

- **WHEN** public feedback exceeds the configured character limit
- **THEN** the form shows the character count and an explanation
- **AND** saving is disabled until the member shortens the feedback

### Requirement: Independent support approval of Experience changes

The system SHALL allow support-team members to issue Experience change links and review requests. Each request SHALL retain the issuer of the link used at submission. A support-team member SHALL NOT approve a request submitted through their own link. Another support-team member who is not part of that Experience SHALL be able to approve it. Administrators SHALL be able to approve any request, including requests submitted through their own links and Experiences on their own profile. Rejection SHALL remain available to the issuer when the Experience is not on that issuer's profile. Requests without issuer attribution SHALL require administrator approval. Link replacement or expiry SHALL NOT alter a submitted request's issuer attribution. The queue SHALL explain when approval requires another reviewer. A support-team member SHALL NOT issue a link, approve, or reject a request for an Experience on their own profile, including an Experience they wrote and an Experience written about them. That member MAY still submit a request through a link issued by someone else. The search results and queue SHALL explain that restriction.

#### Scenario: Support issuer attempts approval

- **WHEN** a support member attempts to approve an edit or removal submitted through their own link
- **THEN** approval is denied and the request remains pending

#### Scenario: Another support member approves

- **WHEN** a different support member, who is not part of the Experience, approves the request
- **THEN** the change is applied

#### Scenario: Support member handles their own profile

- **WHEN** a support member tries to issue a link or decide a request for an Experience they wrote or that was written about them
- **THEN** the action is denied and a pending request remains pending
- **AND** an administrator can still decide it

#### Scenario: Administrator approves their own link

- **WHEN** an administrator approves a request submitted through their own link
- **THEN** the change is applied

#### Scenario: Link is replaced after submission

- **WHEN** another staff member replaces a link after a request is submitted
- **THEN** the original issuer remains unable to approve as support

#### Scenario: Earlier request has no issuer attribution

- **WHEN** support attempts approval of a request without an issuer snapshot
- **THEN** approval is denied and an administrator can approve it

### Requirement: Recoverable Experience approval

The system SHALL preserve an approval in progress across write failures and
SHALL allow an administrator to finish it without applying the same change twice.
It SHALL prevent rejection once approval starts. A confirmed unavailable
Experience SHALL remain rejectable when this request has not applied its change.

#### Scenario: Recording an applied decision fails

- **WHEN** the Experience update succeeds but saving the approved status fails
- **THEN** the request remains processing and cannot be rejected
- **AND** retrying approval completes the decision without changing the Experience again

#### Scenario: An Experience is unavailable

- **WHEN** approval finds no available Experience and no marker for this request
- **THEN** the administrator receives an actionable conflict and can reject the request

### Requirement: Stable Experience review comparison

The system SHALL store original feedback, recommendation and interactions with
new requests and display them separately from proposed values. Older requests
without originals SHALL explicitly display current values instead.

#### Scenario: The live Experience changes

- **WHEN** an administrator reviews a request after the live Experience changes
- **THEN** the stored original values remain unchanged in the comparison

### Requirement: Counts in the public Experience summary

The web profile summary SHALL count public primary Experiences and omit
attached replies and pending Experiences from its totals.

#### Scenario: Public Experiences include unanswered and overlapping categories

- **WHEN** the detailed summary displays recommendation and interaction counts
- **THEN** missing answers are reported separately and are not counted as negative answers
- **AND** a public Experience may contribute to multiple reported interaction counts
- **AND** the existing gender breakdown counts other or unlisted values together when any of the displayed categories applies

### Requirement: Experience suggestion

The system SHALL let a signed-in public member request one random confirmed,
public contact for whom that member has not shared an experience. The system
SHALL exclude pending, private, shadow-hidden, suspended, blocked, and already-reviewed
contacts, and SHALL return no contact when none is eligible.

#### Scenario: Member has an eligible contact

- **WHEN** a signed-in public member requests an experience suggestion
- **AND** they have a confirmed public contact for whom they have not shared an experience
- **THEN** the system returns that contact's public identifier, display name, and username

#### Scenario: Contact has already written about the member

- **WHEN** a confirmed public contact has shared an experience about the signed-in member
- **AND** the signed-in member has not shared a matching experience
- **THEN** that contact remains eligible as an experience suggestion

#### Scenario: Member has no eligible contact

- **WHEN** every contact is pending, unavailable, blocked, or already has an experience from the signed-in member
- **THEN** the system returns no experience suggestion

#### Scenario: Visitor requests a suggestion

- **WHEN** a visitor requests an experience suggestion
- **THEN** the system denies access
