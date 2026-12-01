## ADDED Requirements

### Requirement: Foodsharing circle listings

The Foodsharing circle SHALL explain how to share surplus food, display active food offers, requests and food places from original Nostroots Food Circle map notes using their public Plus Code areas, and provide a native Trustroots Food Circle for posting.

#### Scenario: Visitor finds available food

- **WHEN** a visitor opens Food Circle from the Foodsharing circle
- **THEN** the map displays current food listings from visible authors
- **AND** expired listings and circle chat messages are omitted
- **AND** the visitor can save a food offer or request on their device even if the relay is unavailable

#### Scenario: Visitor browses without map tiles

- **WHEN** a visitor selects a food listing type or chooses free food only
- **THEN** the map and its text list show the same matching listings
- **AND** the visitor can read the listing details without loading map tiles

#### Scenario: Share or request food inside Trustroots

- **WHEN** a visitor opens Food Circle at /food/ from the circle
- **THEN** Trustroots provides its own map, filters, listing details and form for sharing a food place, temporary offer or request
- **AND** the visitor can select a public area, cost, dietary note and duration
- **AND** only the selected public Plus Code is saved with the listing
- **AND** the listing is available on the device without a signer
- **AND** the visitor can publish the listing as a signed Nostroots-compatible map note

#### Scenario: Discuss food availability

- **WHEN** a visitor opens the circle conversation or a published listing's conversation
- **THEN** Trustroots displays visible public messages for that conversation
- **AND** a browser signer can publish a circle message or a NIP-22 comment scoped to the listing
