# Messaging Specification

## Purpose

Let eligible members communicate privately while protecting message visibility
and conversation state.

## Requirements

### Requirement: Member-only messaging

The system SHALL require an eligible signed-in member for messaging APIs and
messaging pages.

#### Scenario: Signed-out visitor opens messaging

- **WHEN** a signed-out visitor opens a messaging route or API
- **THEN** the system requires the visitor to sign in

#### Scenario: Unconfirmed member opens messaging

- **WHEN** an unconfirmed member opens their inbox
- **THEN** the system prompts them to confirm their profile
- **AND** restricted messaging actions remain unavailable

### Requirement: Inbox and conversation viewing

The system SHALL show a member's available conversation summaries, let them
filter to unread conversations, and let them open a conversation with its message
history. The unread view SHALL include conversations counted by the unread badge
and preserve the filter while paginating. The inbox SHALL let members filter
conversations by the other member's name or username and the latest message
preview, including conversations beyond the first page.

#### Scenario: Member opens their inbox

- **WHEN** a member opens their inbox
- **THEN** the system displays available conversation summaries

#### Scenario: Member filters to unread conversations

- **WHEN** a member selects the unread inbox view
- **THEN** the system displays their unread conversations, including ones older
  than the first page of the full inbox
- **AND** the member can open those conversations

#### Scenario: Member opens a conversation

- **WHEN** a member opens an available conversation
- **THEN** the system displays its message history and paginated replies

#### Scenario: Member filters conversations by text

- **WHEN** a member enters text matching another member or a latest message preview
- **THEN** matching conversations appear even if they were on an older inbox page

### Requirement: Message visibility protection

The system SHALL not show messages or conversation summaries hidden from a
recipient by moderation visibility rules.

#### Scenario: Recipient has a shadow-hidden sender

- **WHEN** a member opens their inbox or a conversation containing a shadow-hidden sender
- **THEN** the hidden sender's messages are not shown to that member

### Requirement: Conversation creation and replies

The system SHALL let eligible members start a conversation and send a reply,
while rejecting invalid recipients and empty message content. Before an
opening message is sent, and until the current member sends their first reply,
the conversation experience SHALL provide a link to the public safety guidance.
On desktop, the reply editor SHALL receive focus when it appears. After a
successful send, the recreated reply editor SHALL receive focus so the member
can continue typing.

#### Scenario: Member opens a new conversation

- **WHEN** a member opens a conversation with no messages
- **THEN** the empty state provides a link to the public safety guidance

#### Scenario: Member has not replied to an incoming conversation

- **WHEN** a member opens a conversation containing messages only from the
  other member
- **THEN** the reply experience provides a link to the public safety guidance

#### Scenario: Member opens a conversation on desktop

- **WHEN** a member opens a conversation with an available reply editor on desktop
- **THEN** the reply editor receives keyboard focus

#### Scenario: Member sends a reply

- **WHEN** a member successfully sends a reply
- **THEN** the recreated reply editor receives keyboard focus

#### Scenario: Member sends an opening message

- **WHEN** a member sends a valid opening message to another eligible member
- **THEN** the system creates the conversation and displays the message

#### Scenario: Member submits an empty message

- **WHEN** a member submits an empty reply
- **THEN** the system rejects the reply and displays validation feedback

### Requirement: Message status synchronisation

The system SHALL provide a member's unread-message state and update it when
messages are read or synchronised.

#### Scenario: Member reads a message

- **WHEN** a member reads an unread message
- **THEN** the system updates the unread state available to that member

### Requirement: Moderation-safe reply statistics

The system SHALL exclude messages hidden by restricted-member moderation rules
from reply-rate and reply-time accounting.

#### Scenario: Restricted member sends a shadow-hidden message

- **WHEN** a suspended or shadowbanned member sends a message that is hidden
  from its recipient by moderation rules
- **THEN** the message does not create or update reply statistics

#### Scenario: Available member sends a visible message

- **WHEN** an available member sends a visible message
- **THEN** normal reply-rate and reply-time accounting continues

### Requirement: Staff exemption from message recipient throttling

The system SHALL exempt authenticated senders with the `welcome-team` or `admin` role from the distinct-recipient message throttle. All other message validation and moderation rules SHALL continue to apply. Senders without either role SHALL remain subject to the configured throttle.

#### Scenario: Welcome team or administrator exceeds the recipient limit

- **GIVEN** a sender has either the `welcome-team` or `admin` role and has exceeded the recipient limit
- **WHEN** they send an otherwise valid message
- **THEN** the message is accepted without applying the recipient throttle

#### Scenario: Ordinary member exceeds the recipient limit

- **GIVEN** a sender has neither exempt role and has exceeded the recipient limit
- **WHEN** they send a message
- **THEN** the system rejects the message with HTTP 429

#### Scenario: Exempt role is removed

- **GIVEN** a sender has exceeded the recipient limit and no longer has either exempt role
- **WHEN** they next send a message
- **THEN** the system applies the ordinary recipient throttle

### Requirement: React messaging pages

The system SHALL render the inbox and conversation pages with the React
application shell while preserving existing messaging access and behaviour.

#### Scenario: Member opens the inbox

- **WHEN** an authenticated member opens `/messages`
- **THEN** the React shell displays their conversations and unread count
- **AND** inbox pagination continues to use the existing message API

#### Scenario: Member opens and replies to a conversation

- **WHEN** an authenticated member opens `/messages/:username`
- **THEN** the React shell displays the existing thread and reply controls
- **AND** read state and unread count update through the existing APIs

#### Scenario: Angular page links to messaging

- **WHEN** a member follows an Angular named-state link to the inbox or thread
- **THEN** the browser opens the matching React-owned URL

#### Scenario: Visitor opens a messaging page

- **WHEN** a signed-out visitor opens a messaging URL
- **THEN** the page redirects to sign in without displaying messages

### Requirement: External message links are inert

The system SHALL display external links in message bodies and draft previews as non-clickable text while preserving visible labels and supported formatting. HTTP and HTTPS links to the current Trustroots origin, `trustroots.org`, or any subdomain of `trustroots.org` SHALL remain clickable, including when viewed on a different host. The rule SHALL apply to previously stored messages as well as new messages.

#### Scenario: Member views an external link in a message

- **WHEN** a member opens a conversation containing a message with an external link
- **THEN** its label is visible without a clickable link

#### Scenario: Member views an internal link in a message

- **WHEN** a member opens a conversation on the web or Android containing an HTTP or HTTPS link to the current Trustroots origin, `trustroots.org`, or any subdomain of `trustroots.org`
- **THEN** that link remains clickable
- **AND** web draft previews apply the same link rules

#### Scenario: Member receives an unread-message email

- **WHEN** an unread message contains a Trustroots link and an external URL
- **THEN** the email provides the Trustroots destination and displays the external URL as non-clickable text

### Requirement: Representative reply statistics

Reply statistics SHALL exclude deleted senders and conversations started by current `welcome-team` members before the existing statistics window selection. Fewer than three selected eligible conversations SHALL yield null reply rate and time, formatted as empty strings. Three or more eligible conversations SHALL retain the existing calculation, including a legitimate zero reply rate. Current roles SHALL apply to historical conversations without migration.

#### Scenario: Welcome conversations leave an insufficient sample

- **WHEN** excluding current greeter conversations leaves fewer than three eligible conversations
- **THEN** both reply statistics are unavailable

#### Scenario: Three unanswered eligible conversations

- **WHEN** three eligible conversations have no replies
- **THEN** reply rate is zero and reply time is unavailable

### Requirement: Named empty conversation

An empty conversation SHALL display translatable text identifying the recipient by public display name, falling back to username and then the existing generic text. The name SHALL be selectable text and safely interpolated.

#### Scenario: Recipient has a display name

- **WHEN** a member opens an empty conversation with a named recipient
- **THEN** the heading says they have not been talking with that name yet

### Requirement: Optional draft message preview

The composer SHALL offer a translatable, accessible Preview / Edit toggle for non-empty opening messages and replies on desktop and mobile. Preview SHALL display the formatted draft in an outgoing message bubble labelled Message preview, without sent metadata. Send SHALL remain available in both views and SHALL submit the original draft.

#### Scenario: Member previews and edits a draft

- **WHEN** a member selects Preview for a non-empty draft
- **THEN** the composer shows formatted content using existing message formatting and link rules
- **AND** selecting Edit restores the draft and editor focus without changing cached content

#### Scenario: Preview formatting fails or finishes late

- **WHEN** preview formatting fails
- **THEN** the composer offers a retry and preserves the draft
- **AND** responses after leaving preview or changing conversations are ignored

#### Scenario: Member sends from preview

- **WHEN** a member sends from preview
- **THEN** the original draft is submitted through the existing send flow
- **AND** success clears the draft and returns to a focused editor
- **AND** failure preserves the draft and selected view

### Requirement: Side-effect-free draft formatting

The system SHALL offer authenticated POST /api/messages-preview accepting a
string content field and returning a content field formatted by the same
formatter used when sending a message. Preview SHALL NOT persist messages or
alter threads, read state, notifications or statistics.

#### Scenario: Eligible member requests a preview

- **WHEN** an eligible authenticated member posts draft content
- **THEN** the system returns sanitised, formatted content without message side effects

#### Scenario: Visitor requests a preview

- **WHEN** a signed-out visitor requests a preview
- **THEN** access is denied

#### Scenario: Invalid content is submitted

- **WHEN** the content field is missing, non-string or empty after stripping markup
- **THEN** the system rejects the preview request

### Requirement: Resizable message composer

The system SHALL let members resize the opening-message and reply composer by dragging its top handle upwards or downwards using a mouse or touch. The handle SHALL support keyboard resizing. Resizing SHALL preserve the draft and preview state, fit within the available conversation area and keep Send visible. Drafts exceeding the selected height SHALL remain scrollable. A successful send SHALL restore the default composer size.

#### Scenario: Member resizes a draft

- **WHEN** a member drags the handle upwards or downwards
- **THEN** the writing area grows or shrinks within its size limits
- **AND** the draft content is preserved

#### Scenario: Member resizes using the keyboard

- **WHEN** the handle has focus and the member presses Arrow Up or Arrow Down
- **THEN** the writing area grows or shrinks
- **AND** Home and End select the minimum and maximum sizes

#### Scenario: Member previews or sends a resized draft

- **WHEN** a member switches between editing and preview
- **THEN** the draft and selected composer size are preserved
- **AND** Send remains available
- **AND** sending successfully restores the default size

#### Scenario: Available mobile height changes

- **WHEN** the viewport or virtual keyboard changes the available height
- **THEN** the resized editor fits the available conversation area
- **AND** the handle and Send action remain visible

### Requirement: Messaging without external spam classification

The system SHALL send eligible member messages without contacting an external spam-classification service. New messages SHALL have no automatically assigned spam classification. Existing stored spam flags SHALL remain readable, and existing delivery, notification, throttling, blocking and manual moderation behaviour SHALL remain unchanged.

#### Scenario: A member sends a message

- **WHEN** an eligible member sends a valid message
- **THEN** the message is saved and available to its recipient without external classification or a new spam flag
- **AND** the conversation and notification state follows the existing delivery rules

#### Scenario: A restricted sender sends a message

- **WHEN** a suspended or shadowbanned member uses the existing restricted delivery path
- **THEN** the existing hidden-delivery behaviour remains in effect

#### Scenario: A historical message has a stored classification

- **WHEN** historical message metadata is read or processed for statistics
- **THEN** its stored spam classification is preserved

### Requirement: Support notification for message throttling

The system SHALL queue a plain-text notification to the configured support
inbox when a non-exempt member hits the existing message recipient throttle.
It SHALL allow at most one queued alert per member in a rolling 24-hour window
across concurrent requests and application instances. The notification SHALL
contain the username, admin profile link, UTC timestamp, distinct-recipient
count and configured limit, without message contents or recipient identities.
Alert errors SHALL be logged without changing the HTTP 429 response. A failed
queue operation SHALL release its claim so a later throttle hit can retry.

#### Scenario: Member first hits the throttle

- **WHEN** a member's message is rejected by the recipient throttle
- **THEN** a support email is queued and the request returns HTTP 429

#### Scenario: Repeated or concurrent throttle hits

- **WHEN** the same member hits the throttle repeatedly or concurrently
- **THEN** only one email is queued during the member's rolling 24-hour window
- **AND** a later hit after that window may queue another alert

#### Scenario: Notification storage or queuing fails

- **WHEN** notification storage or email queuing fails
- **THEN** the message remains rejected with HTTP 429 and the error is logged
- **AND** failed email queuing does not consume the member's alert cooldown

#### Scenario: Sending remains below the limit or exempt

- **WHEN** a sender does not hit the throttle or has an exempt role
- **THEN** no throttle alert is created

### Requirement: Accessible message list states

Inbox and conversation content SHALL present loading, successful empty and
failed request states with a clear heading and screen-specific explanation.
Loading and outcome states SHALL use existing platform status semantics. A
failed request SHALL provide an accessible action that retries the failed
request. A successful empty result SHALL NOT be presented as a request failure.

#### Scenario: Inbox loading fails

- **WHEN** the initial inbox request fails
- **THEN** the screen explains that conversations are unavailable and provides
  an accessible retry action

#### Scenario: No conversations exist

- **WHEN** inbox loading succeeds without conversations
- **THEN** the screen presents a successful empty state without an error action

### Requirement: Preserve the recipient-limit review window

When a throttle hit claims a Support alert, the system SHALL save an immutable
review identifier, sender identifier, and the exact window used to count
recipients. The alert email SHALL link to that review without including message
content or recipient identities. The review SHALL survive subsequent alert
claims independently of the email cooldown.

#### Scenario: The same sender triggers a later alert

- **WHEN** a later throttle hit claims a new Support alert
- **THEN** each alert link continues to identify its own recorded window

### Requirement: Consistent direct-message line breaks

The system SHALL preserve line breaks and interior blank lines in direct-message
drafts, previews, conversations and unread-message emails. Inbox excerpts SHALL
replace line boundaries with spaces. The iPhone composer SHALL support multiline
drafts, with a separate Send action.

#### Scenario: Member sends a multiline message

- **WHEN** a member types or pastes multiple lines with an interior blank line and sends the message
- **THEN** Preview and the delivered message show the same lines and interior blank line
- **AND** the inbox excerpt separates words from adjacent lines with spaces

#### Scenario: Member opens a stored message with line breaks

- **WHEN** a stored direct message contains paragraph breaks, HTML line breaks or literal newlines
- **THEN** the conversation and unread-message email preserve the line boundaries

#### Scenario: Member opens a native conversation

- **WHEN** a native client reads a direct message
- **THEN** the response supplies line-preserving plain text alongside the formatted HTML

### Requirement: Search from the empty iOS inbox

The native iOS inbox SHALL offer a Search action after a successful load with no conversations.

#### Scenario: Member chooses Search from an empty iOS inbox

- **WHEN** a member opens the native iOS inbox and it loads successfully with no conversations
- **THEN** the inbox displays a Search button
- **AND** selecting the button opens the Search tab

### Requirement: Conversation member location

The desktop conversation summary SHALL show the other member's profile location
where they live, when available, and omit it when blank.

#### Scenario: Other member has a profile location

- **WHEN** a member opens a conversation on desktop and the other member has
  specified where they live on their profile
- **THEN** the conversation summary displays the other member's location

#### Scenario: Other member has no profile location

- **WHEN** a member opens a conversation on desktop and the other member has
  left their living location blank
- **THEN** the conversation summary omits the location

### Requirement: Conversation member offer map

The desktop conversation summary SHALL show the same approximate hosting or meeting area as the other member's profile when available to the viewer.

#### Scenario: An offer area is available

- **WHEN** a member with a public profile opens a desktop conversation with another member they have not blocked
- **AND** the other member's offer provides a location and allows hosting or meeting
- **THEN** the summary displays the profile offer map with the appropriate approximate location label

#### Scenario: An offer area is unavailable

- **WHEN** the other member's offer provides no visible hosting or meeting area
- **THEN** the summary omits the map and continues to display any living-location text

### Requirement: Shared relationship meeting answers

The conversation SHALL accept a confirmation or withdrawal from each participant independently. An explicit answer belongs to that participant. When both participants have a published, non-removed Experience recording that they met, each Experience counts as its author's confirmation until they explicitly set an answer. One Experience on its own does not confirm either participant. Hosting or being hosted, without both recording met, does not confirm a meeting. The conversation and both participants’ contact lists SHALL show the meeting badge only once both have confirmed.

#### Scenario: Both members published that they met

- **WHEN** both participants have a published Experience recording met, and neither has set an explicit answer
- **THEN** both see the meeting badge

#### Scenario: Only one member published that they met

- **WHEN** only one participant has a published Experience recording met
- **AND** the other participant confirms in the conversation
- **THEN** the meeting badge stays hidden
- **AND** the Experience author is not treated as having confirmed

#### Scenario: Member recognises a contact

- **WHEN** each participant has explicitly confirmed
- **THEN** both see the meeting badge

#### Scenario: Member gives private message feedback

- **WHEN** either member gives feedback on message tone
- **THEN** the interface explains that only the author, admins and support can see that answer

#### Scenario: Non-participant access

- **WHEN** a member without a conversation requests or updates the confirmation for that pair
- **THEN** the API rejects the request

#### Scenario: Another member views the relationship

- **WHEN** a third party opens a participant’s contact list
- **THEN** the mutual meeting badge is visible if the viewer and both participants are unrestricted and neither participant has a block in either direction with the viewer. Pending confirmations remain private.

#### Scenario: An Experience does not record a mutual meeting

- **WHEN** a meeting Experience is unpublished, removed, or does not record met
- **THEN** it does not count towards either participant’s confirmation

#### Scenario: Either member withdraws

- **WHEN** a member withdraws an answer
- **THEN** the shared badge disappears, their peer retains their own answer, and either member can confirm again

### Requirement: Confirm meeting checkbox changes

The web conversation SHALL ask members to confirm a change when they check or uncheck the meeting checkbox. It SHALL retain the existing answer until the member confirms the change.

#### Scenario: Member checks or unchecks the meeting checkbox

- **WHEN** a member toggles the meeting checkbox
- **THEN** a dialog asks them to confirm the proposed change
- **AND** the conversation saves the change only if the member confirms

#### Scenario: Member dismisses the meeting dialog

- **WHEN** a member cancels or dismisses the confirmation dialog
- **THEN** the checkbox retains its previous value and no change is saved

#### Scenario: Only one member has confirmed

- **WHEN** a member has confirmed and the other participant has yet to confirm
- **THEN** the conversation tells the confirming member that it is awaiting the other participant’s confirmation

### Requirement: Hosting details in ordinary conversations

Members SHALL be able to opt into hosting mode in the existing message composer.
Hosting messages SHALL remain messages in the same conversation and SHALL include
a guest count defaulting to one. Arrival and departure SHALL either both be absent
or be real calendar dates with departure after arrival. The guest count SHALL be
an integer from one to one hundred. Ordinary messages SHALL remain available.

#### Scenario: Dates unknown

- **WHEN** a member sends a hosting message without dates
- **THEN** its guest count and text appear in the conversation
- **AND** no dates are invented

#### Scenario: Invalid visit details

- **WHEN** hosting details have a partial or invalid date range or invalid guest count
- **THEN** sending is rejected without saving a message

### Requirement: Hosting description reminder and acknowledgement

Hosting mode SHALL show the prospective host's active hosting description and a
reading reminder to the requester. The optional host preference SHALL require an initially
unchecked acknowledgement only for the first hosting message visible in the
conversation. Ordinary message history SHALL not count as a hosting message.
The server SHALL determine this using all visible history, not a page of results.
Expired offers and incoming shadow-hidden history SHALL be ignored.

#### Scenario: Host replies to a request

- **GIVEN** the latest visible hosting request came from the other member
- **WHEN** either member opens the web conversation, even after ordinary follow-up messages or an acceptance
- **THEN** “Add hosting details” is hidden and ordinary messaging remains available
- **AND** the option returns after an explicit decline or on the local calendar day after departure, even if the request was accepted

#### Scenario: Ordinary contact

- **WHEN** a member sends an ordinary message to an opted-in host
- **THEN** no hosting acknowledgement is required

#### Scenario: First hosting message after ordinary messages

- **GIVEN** a host opted in and no visible hosting message exists between the members
- **WHEN** either member sends hosting details to that host
- **THEN** literal boolean acknowledgement is required
- **AND** an unchecked send is rejected without saving a message

#### Scenario: Later hosting message

- **GIVEN** a visible hosting message already exists in the conversation
- **WHEN** another hosting message is sent
- **THEN** no repeated acknowledgement is required

#### Scenario: Preference changes while composing

- **WHEN** the server rejects a hosting send because acknowledgement became required
- **THEN** the client refreshes hosting context and keeps the text and visit details

#### Scenario: Hosting context cannot be loaded

- **WHEN** hosting context loading fails
- **THEN** hosting mode offers a retry and does not send until context is loaded
- **AND** the member can switch back to an ordinary message

### Requirement: Contextual hosting replies

Hosting reply shortcuts SHALL appear only when an incoming hosting message exists
after the member's latest outgoing message, even when the hosting message is
outside the loaded page. Shortcuts SHALL send ordinary messages
using the existing yes/no hosting reply format, without creating booking status.

#### Scenario: Member starts a conversation or waits for a response

- **WHEN** a member opens an empty conversation or a conversation containing only their own messages
- **THEN** hosting quick reply buttons are hidden

#### Scenario: Ordinary incoming message

- **WHEN** the latest unanswered incoming messages have no hosting details
- **THEN** hosting reply shortcuts are absent

#### Scenario: Hosting question and response

- **WHEN** an incoming hosting message has not been answered
- **THEN** hosting reply shortcuts are available
- **AND** sending a reply hides them until a later incoming hosting message

### Requirement: Arrival and duration in the web hosting composer

The web hosting composer SHALL accept an arrival date in `dd-mm-yyyy` format and
a positive whole number of days. A new hosting draft SHALL prefill arrival with
the member's local calendar date two days ahead.

#### Scenario: Dated visit

- **WHEN** a member enters a valid arrival date and stay length
- **THEN** the message includes the arrival date and a departure date that many calendar days later

#### Scenario: Undated visit

- **WHEN** a member leaves both arrival and stay length empty
- **THEN** the message can be sent without dates

#### Scenario: Invalid visit dates

- **WHEN** a member enters an invalid date or duration, leaves just one field empty, or specifies a departure beyond the supported calendar
- **THEN** the composer shows guidance and prevents sending the hosting message

### Requirement: Long descriptions in the web hosting composer

The web hosting composer SHALL provide a bounded scroll area for the host's
description and keep the acknowledgement and visit fields outside that area.

#### Scenario: A long description on a phone

- **WHEN** a member opens hosting mode with a description longer than the reading area
- **THEN** the member can scroll to the end of the description independently
- **AND** the member can reach the date fields, acknowledgement, editor and send control

### Requirement: Sent hosting message summary

The system SHALL store explicit description acknowledgements with their hosting
message. The web conversation SHALL show both participants the arrival date in
`dd-mm-yyyy` format and the duration in calendar days for dated hosting messages,
and indicate when the sender acknowledged reading the description.

#### Scenario: An acknowledged message is reopened

- **WHEN** a participant opens a conversation containing an acknowledged hosting message
- **THEN** the message still shows the acknowledgement

#### Scenario: No recorded acknowledgement

- **WHEN** a message has no recorded acknowledgement
- **THEN** the conversation does not claim the sender read the description

### Requirement: Conversation safety note disclosure

The web conversation SHALL show a compact Safety note control with its
guidance collapsed initially.

#### Scenario: A member opens the safety note

- **WHEN** a member activates Safety note
- **THEN** the conversation shows the full safety guidance
- **AND** the member can collapse it using the same control

### Requirement: Departure selection in the web hosting composer

The web hosting composer SHALL accept a departure date in dd-mm-yyyy format as an alternative to entering the stay length. The departure SHALL be later than arrival.

#### Scenario: Choosing a departure

- **WHEN** a member enters arrival and departure dates
- **THEN** the composer shows the number of calendar days between them
- **AND** changing the stay length updates departure

#### Scenario: Changing the arrival

- **WHEN** a member changes arrival after choosing a departure date
- **THEN** the chosen departure stays fixed and the stay length updates
- **AND** a departure on or before arrival prevents sending

### Requirement: Compact mobile meeting status

On narrow web screens the conversation SHALL place the meeting control in a collapsed disclosure with the other member’s details and keep a mutual meeting badge visible.

#### Scenario: Reading and replying on a phone

- **WHEN** a member opens a conversation on a phone
- **THEN** the meeting question is absent from the area above the reply composer
- **AND** opening the member’s meeting status reveals the confirmation control

### Requirement: Read-only history after blocking

The website, Android app and iOS app SHALL allow both participants to read their existing visible history and report the other member while a block is active. The server SHALL prevent personal messaging in both directions. Official administrator scam warnings SHALL remain available without enabling replies.

#### Scenario: Recipient blocks a member after one welcome message

- **WHEN** the sender reopens the conversation from their inbox
- **THEN** the original message and Report action remain available without access to the recipient's profile or avatar
- **AND** a neutral notice replaces reply and hosting actions without disclosing who blocked whom or new read activity

#### Scenario: A member who blocked someone needs evidence

- **WHEN** a member opens Account and selects Blocked members
- **THEN** View past messages is offered only for existing visible conversations
- **AND** opening history or filing a report leaves the block active and the thread out of the member's inbox and unread count

#### Scenario: A reply was already open

- **WHEN** either participant attempts a personal send after a block, including a quick reply or staff outreach
- **THEN** no message or notification is created and the user remains signed in

#### Scenario: A safety warning arrives during a block

- **WHEN** an administrator issues an official scam warning to an affected member
- **THEN** the warning is stored once even if delivery is retried
- **AND** a personal message cannot use the exception or appear in an immediate warning email to the person who blocked the sender

#### Scenario: Mutual blocks and unrelated accounts

- **WHEN** both members have blocked each other
- **THEN** each can retrieve only their own permitted history in settings until all blocks are lifted
- **AND** normal permissions then apply and unrelated accounts gain no access
