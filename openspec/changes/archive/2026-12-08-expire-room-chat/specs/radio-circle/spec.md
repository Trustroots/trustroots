## MODIFIED Requirements

### Requirement: Radiostr compatibility

Radio SHALL read listening activity from the existing public Trustroots and
Nomadwiki relays. Listener counts SHALL deduplicate public keys and expire
activity after twelve minutes. Radio SHALL store favourites on the current
device. Radio chat SHALL use the existing kind-1 Radiostr tags, station IDs and
28-day expiry on the authenticated Trustroots relay.

#### Scenario: Both interfaces are in use

- **WHEN** Radiostr publishes listening activity to a supported public relay
- **THEN** the circle processes it using the same station identity
- **AND** duplicate relay deliveries do not duplicate listeners

#### Scenario: A member tunes in or saves a favourite

- **WHEN** a member listens or saves a favourite in Trustroots Radio
- **THEN** Radio does not request extension access or publish a listening or favourite event
