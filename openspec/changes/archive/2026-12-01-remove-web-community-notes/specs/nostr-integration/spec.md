## MODIFIED Requirements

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

## REMOVED Requirements

### Requirement: Community-note discovery

**Reason**: Community Notes are retired on the website.
**Migration**: Ignore legacy web note preferences. Native clients retain their API.

### Requirement: Profile community notes

**Reason**: Community Notes are retired on the website.
**Migration**: Ignore legacy web note preferences. Native clients retain their API.
