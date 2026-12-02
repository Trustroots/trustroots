# Nostr Integration Specification

## Purpose

Let members link and share their Nostr identity, look up public member keys,
and read and publish Trustroots updates while respecting profile visibility.

## Requirements

### Requirement: Nostr public-key association

The system SHALL let a member associate one valid Nostr public key (`npub`) with their profile, canonicalise the stored public-key value, and prevent the same public key from being associated with more than one member. Adding or replacing a non-empty key SHALL require a valid signed, fresh, single-use server challenge bound to the authenticated member and requested key. The editor SHALL support NIP-07, NIP-46 bunker signing and externally signed events without requesting private keys or publishing proofs. Existing unchanged keys and removal SHALL NOT require proof.

#### Scenario: Member saves a valid public key

- **WHEN** a signed-in member supplies a valid signature over their fresh challenge using the requested key
- **THEN** the system consumes the challenge and saves the canonical npub
- **AND** the saved value remains available when the member revisits network settings

#### Scenario: Member submits an invalid or secret key

- **WHEN** a member submits an invalid Nostr key or a Nostr secret key
- **THEN** the system rejects the value and explains that it is invalid

#### Scenario: Member submits another member's public key

- **WHEN** a member submits a public key already associated with another member
- **THEN** the system rejects the update and explains that the key is already in use

#### Scenario: Missing or invalid ownership proof

- **WHEN** a member changes a non-empty key without proof, or supplies expired, reused, altered, wrong-member or wrong-key proof
- **THEN** the system rejects the update and retains the existing profile

#### Scenario: Signer rejects a request

- **WHEN** signing fails, is rejected or times out
- **THEN** the editor preserves draft values and permits retry
- **AND** temporary remote signer resources are closed

#### Scenario: Existing association or removal

- **WHEN** a member saves an unchanged key or removes it
- **THEN** the system permits the update without requesting a signature

#### Scenario: Nostroots bridge associates a key

- **WHEN** nr-bridge writes an npub through its existing email verification flow
- **THEN** the shared user document remains compatible with that write
- **AND** NIP-05 lookup and unchanged-key profile saves continue to work

### Requirement: Public NIP-05 identity lookup

The system SHALL expose the Nostr public key of a confirmed public member
through the NIP-05 well-known endpoint and SHALL not expose keys for
non-public or unknown members.

#### Scenario: NIP-05 lookup finds a public member

- **WHEN** a client requests the well-known Nostr record for a confirmed public member with a saved public key
- **THEN** the response maps the member's username to their Nostr public key
- **AND** permits cross-origin lookup

#### Scenario: NIP-05 lookup cannot find an eligible member

- **WHEN** a client requests the well-known Nostr record for an unknown, unconfirmed, or hidden member
- **THEN** the response contains no public-key mapping for that member

### Requirement: Nostr profile presentation and statistics

The system SHALL show a member's Nostr identity on their profile and include
Nostr connections in public connection statistics.

#### Scenario: Visitor views a profile with a saved public key

- **WHEN** a visitor views a member profile with a saved Nostr public key
- **THEN** the profile shows the full npub as selectable text labelled Nostr
- **AND** shows the Nostr address when it is eligible for public NIP-05 lookup

#### Scenario: Visitor views connection statistics

- **WHEN** a visitor views public connection statistics
- **THEN** the statistics include the count of members connected to Nostr under the label Nostr

### Requirement: Batch Nostr author visibility lookup

The system SHALL provide a public read-only endpoint that accepts one or more
valid Nostr public-key hex values and identifies which keys are linked to
Trustroots members and which linked keys are eligible for public display. The
response SHALL NOT disclose why a linked key is ineligible.

#### Scenario: Lookup includes eligible and ineligible authors

- **WHEN** a client requests visibility for public, shadowbanned, and unknown
  Nostr public keys
- **THEN** the response identifies the public and shadowbanned keys as linked
- **AND** includes only the public member's key as eligible
- **AND** does not disclose why the shadowbanned key is ineligible

### Requirement: Administrator-curated homepage notes

Trustroots SHALL let administrators feature and remove existing public Nostr kind 1 notes and NIP-23 kind 30023 articles. It SHALL verify each event ID and signature before storing it and SHALL deduplicate short notes by event ID and article revisions by address. Featuring SHALL accept a Nostr note, event or article identifier, a Nostr URI, or a web link containing one of those identifiers. The admin lookup SHALL include the NomadWiki relay. Trustroots SHALL show featured notes under Trustroots updates for signed-in and signed-out visitors, with the publication date and the author's plain-text Trustroots NIP-05 username when available. Trustroots SHALL only show usernames eligible for public NIP-05 lookup. The homepage and admin list SHALL render inline Markdown links with absolute HTTP or HTTPS destinations. All other content SHALL be rendered as text.

#### Scenario: Administrator features a published note

- **WHEN** an administrator supplies a link for a signed kind 1 note available on a supported relay such as NomadWiki
- **THEN** Trustroots displays the note on the homepage with plain-text attribution when the author has an eligible Trustroots NIP-05 username
- **AND** featuring the same note again does not duplicate it

#### Scenario: Administrator features an article by address

- **WHEN** an administrator supplies an article address available on a supported relay
- **THEN** Trustroots features the verified article at that address without duplicating a previously featured revision

#### Scenario: A featured note has no public Trustroots NIP-05 username

- **WHEN** the author's key has no eligible Trustroots NIP-05 username
- **THEN** the featured note shows its publication date without an author label

#### Scenario: A featured update contains Markdown and HTML

- **WHEN** a featured note contains an inline HTTPS Markdown link, raw HTML and a Markdown link with an unsupported URL scheme
- **THEN** Trustroots renders the HTTPS link as clickable text
- **AND** displays the raw HTML and unsupported link syntax as text

#### Scenario: Administrator removes a featured note

- **WHEN** an administrator removes a note from the featured list
- **THEN** the note no longer appears on the homepage

#### Scenario: An unauthorised or invalid request is made

- **WHEN** a non-administrator requests a change, or a feature request contains an invalid signature or an unsupported event kind
- **THEN** Trustroots rejects the request and leaves the featured notes unchanged

### Requirement: Publish a featured Nostr note from admin

Trustroots SHALL let administrators compose a public NIP-23 addressable update on the Nostr admin page and sign it with a NIP-07 browser signer. Trustroots SHALL verify the signature, author and requested contents before publishing it to both `wss://relay.trustroots.org` and `wss://relay.nomadwiki.org`. The page SHALL feature the signed note only after at least one destination acknowledges publication and SHALL report which destinations acknowledged it.

#### Scenario: Publish and feature an update

- **WHEN** an administrator submits a note and approves signing with their NIP-07 signer
- **AND** at least one destination acknowledges the signed event
- **THEN** Trustroots features that event on the homepage with its Nostr attribution

#### Scenario: Retry a failed homepage save

- **WHEN** at least one destination acknowledges publication but the homepage save fails
- **THEN** the page reports that the note was published and allows the administrator to retry saving the same event without signing or publishing it again

### Requirement: Request deletion of a featured Nostr note

Trustroots SHALL let an administrator request deletion of a featured note by signing a NIP-09 kind 5 event with the note's original author key. The request SHALL target the event ID and kind for a short note and the article address and kind for an addressable update. After at least one relay acknowledges publication, Trustroots SHALL verify the signed deletion request against the original author, remove the note content from its featured collection and prevent it from being featured again. The confirmation SHALL explain that relays and clients may retain copies.

#### Scenario: The note author requests deletion

- **WHEN** an administrator confirms the request, the matching signer signs it and a relay acknowledges publication
- **THEN** Trustroots removes the note from the homepage and prevents it from being featured again

#### Scenario: Deletion is not acknowledged

- **WHEN** the signer is unavailable, its key differs from the note author's key, or no relay acknowledges publication
- **THEN** the admin page reports the failure and the homepage keeps showing the note

#### Scenario: A deletion record is retried

- **WHEN** the relay accepted the deletion request and recording it on Trustroots temporarily fails
- **THEN** the administrator can retry saving the signed deletion without publishing a new request

#### Scenario: The administrator removes a note locally

- **WHEN** an administrator uses the homepage removal action
- **THEN** Trustroots removes the homepage copy and allows the note to be featured again

### Requirement: Guided Nostr profile linking

The profile networks editor SHALL offer NIP-07 as the primary linking method when a browser signer is available. Otherwise it SHALL offer NIP-46 pairing via a QR code and a link to open a compatible signer app. Linking SHALL require a member action and use a fresh server challenge for the key supplied by the signer.

#### Scenario: Link through a browser signer

- **WHEN** a member chooses to link with their available browser signer
- **THEN** the editor obtains the signer's public key, requests a challenge for that key, and asks the signer to sign it
- **AND** the editor saves the public key with the signed proof

#### Scenario: Pair a remote signer

- **WHEN** a member starts remote pairing
- **THEN** the editor provides an expiring NIP-46 connection as a QR code and an app link
- **AND** after pairing it requests and signs a fresh challenge for the signer's key
- **AND** cancelling pairing closes the connection and leaves the profile unchanged

### Requirement: Disclose Nostr publication destinations

Before publishing a Nostr note or other user-initiated Nostr event from a Trustroots web or app interface, Trustroots SHALL identify each configured destination relay in the interface. The displayed destinations SHALL come from the same configuration as the publication.

#### Scenario: A member opens a Nostr publishing interface

- **WHEN** a member is presented with a control that publishes Nostr events
- **THEN** the interface shows the configured relay destinations before the member uses the control

### Requirement: Edit and link featured Nostr updates

The Nostr admin page SHALL let administrators insert absolute HTTP or HTTPS links into drafts and edit featured updates signed by the connected note author. Edits SHALL publish a newer kind 30023 event at a stable address and update the existing homepage entry after at least one relay acknowledges it. Trustroots SHALL retain the original publication date and position, reject edits from a different signer and prevent stale revisions from replacing newer ones. The first edit of an immutable kind 1 note SHALL use a new addressable version tied to its original event ID.

#### Scenario: Insert a link while editing

- **WHEN** an administrator enters link text and a valid URL using Insert link
- **THEN** the composer inserts clickable link syntax at the selection and retains the rest of the draft

#### Scenario: Publish a revision

- **WHEN** the original author signs a revision and a relay acknowledges it
- **THEN** the homepage shows the revised content in the same entry with its original publication date

#### Scenario: Edit a short note

- **WHEN** the original author first edits a featured kind 1 note
- **THEN** the editor creates an addressable update and the homepage entry displays the revised content

### Requirement: Shared policy for Nostranslation signing approvals

The shared native policy SHALL accept a signing request for review only from the
authenticated peer of an approved pairing owned by the active account. A
reviewable event SHALL be kind `27235`, have empty content, and contain exactly
one destination, method and SHA-256 payload tag. The policy SHALL restrict it to
the Nostranslation production review endpoint and method POST. The event's
timestamp SHALL be within 60 seconds of the current time, both at review and
approval. The approval SHALL be usable once and SHALL expire when the native
signing session or pairing is invalidated.

#### Scenario: Approved client requests a translation signature

- **WHEN** the authenticated peer submits a current Nostranslation review POST event
- **THEN** the shared policy prepares a review showing the destination
- **AND** the event can be handed to the signer once after explicit approval

#### Scenario: Request changes or expires before approval

- **WHEN** the event is stale or the native account, key or pairing changes before approval
- **THEN** the shared policy rejects the approval

#### Scenario: An unrelated event is requested

- **WHEN** the request comes from a different peer or targets another operation or endpoint
- **THEN** the shared policy offers no approval

### Requirement: Android Nostranslation pairing wire adapter

The Android wire adapter SHALL accept Nostranslation client links for the
Trustroots relay and the translation signing permission. It SHALL acknowledge
a user-approved connection with an encrypted kind `24133` response and a
separate transport key. Before decrypting a request it SHALL verify the event
ID, sender signature, paired peer and transport recipient. The adapter SHALL
expose only the connection, public-key and event signing RPC methods to the
native caller. Event signing still requires the shared approval policy.

#### Scenario: An approved link receives its handshake

- **WHEN** the native caller confirms a valid Nostranslation connection link
- **THEN** the adapter can produce an encrypted reply containing its pairing secret

#### Scenario: An incoming request is altered or addressed elsewhere

- **WHEN** the event signature, author or recipient differs from the approved pairing
- **THEN** the adapter rejects the event before interpreting its content

### Requirement: Trustroots Nostr service identity

The webapp SHALL resolve the service signing key from `TRUSTROOTS_NOSTR_SERVICE_NSEC` with a fallback to `TRUSTROOTS_NOSTR_EXPORT_NSEC` when the preferred variable is unset. The NIP-05 lookup for `_` SHALL expose only the configured public key, without a member record.

#### Scenario: A client resolves the domain identity

- **WHEN** a client looks up `_` and a valid service signing key is configured
- **THEN** the response maps `_` to the lower-case hexadecimal public key

#### Scenario: An administrator publishes the service profile

- **WHEN** an administrator requests publication on the Nostr admin page
- **THEN** the server signs a kind 0 profile declaring `_@trustroots.org` and submits it to the Trustroots public relay
- **AND** the administrator receives the publication result

### Requirement: Inspect Trustroots Nostr service identity status

The Nostr admin page SHALL show whether a service signing key can be loaded, whether the same-origin public NIP-05 endpoint resolves the same key as the domain identity, and whether the Trustroots public relay returns the matching signed service profile. It SHALL show when the checks last ran and allow an administrator to refresh them. It SHALL expose only the public key.

#### Scenario: An administrator checks the service identity

- **WHEN** an administrator opens the Nostr admin page or refreshes the service identity status
- **THEN** the page shows the current signing key, the public NIP-05 result and the relay profile result
- **AND** a missing record is distinguished from a failed lookup

#### Scenario: The publication result cannot be confirmed

- **WHEN** the administrator requests publication and the server response fails to confirm the result
- **THEN** the page keeps the last status visible and explains that a refresh can check whether the relay has the profile

### Requirement: Publish the linked NIP-05 address to Nostr

The network editor SHALL publish member-signed kind 0 metadata to
`wss://nip42.trustroots.org` using NIP-42 authentication after saving a newly
linked key with a connected signer and verifying that the public Trustroots
NIP-05 lookup maps the member's username to that key. It SHALL preserve the
other fields of the latest metadata available on the Trustroots relays.

#### Scenario: Public identity is linked with a connected signer

- **WHEN** the network editor saves a new key and the public lookup matches it
- **THEN** the editor authenticates with the linked key and publishes signed
  kind 0 metadata containing `username@trustroots.org`
- **AND** it reports publication after relay acknowledgement

#### Scenario: No public mapping is available

- **WHEN** the public lookup does not map the member's username to the saved key
- **THEN** the editor does not publish metadata

#### Scenario: Publication requires a separate attempt

- **WHEN** the member linked a key using an external ownership proof or
  publication could not complete
- **THEN** the saved association remains in place
- **AND** the member can publish separately with a connected signer

### Requirement: Mobile NIP-46 profile linking

Android and iOS SHALL offer members an external NIP-46 signer flow for linking their profile key. Each app SHALL also allow a member to pair a Trustroots profile client and approve its profile proof with their account-scoped local key.

#### Scenario: Member links an externally held key

- **WHEN** a member selects external signer linking and completes the profile challenge with their remote signer
- **THEN** the linked public key is saved through the existing profile proof flow

#### Scenario: Phone approves a profile proof

- **WHEN** the member pairs a Trustroots profile client and approves its fresh challenge for the current server
- **THEN** the phone returns the signed proof to that client
- **AND** a Nostranslation-only pairing retains its review-only permissions
