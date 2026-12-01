# public-trips Specification

## Purpose

Travellers can announce a visit so local hosts can offer a place to stay through private messaging.

## Requirements

### Requirement: Travellers control publication

The system SHALL let a signed-in traveller explicitly publish a destination
and an inclusive date range and withdraw their own trip.

#### Scenario: Traveller publishes a trip

- **WHEN** a traveller confirms publication after seeing which trip details other signed-in members can read
- **THEN** the destination, dates and traveller profile become visible to eligible signed-in members

#### Scenario: Traveller withdraws a trip

- **WHEN** the traveller withdraws their published trip
- **THEN** other members can no longer find it in search or open its listing

### Requirement: Hosts can discover trips and contact travellers

The system SHALL let signed-in members find published trips at a destination
whose dates overlap their search, through the trip's departure date in the
destination's local time zone. Search and direct trip links SHALL withhold a
traveller's trip from a viewer whenever either member has blocked the other,
the traveller's profile is private, or the traveller is suspended or
shadowbanned. Contact SHALL use existing private messaging and follow its
contact restrictions.

#### Scenario: Host offers a place to stay

- **WHEN** a host finds a matching trip and chooses to contact the traveller
- **THEN** the host can compose a private message addressed to that traveller

#### Scenario: Viewer has blocked the traveller

- **WHEN** the viewer has blocked the traveller
- **THEN** the trip is absent from the viewer's search results
- **AND** opening a previously obtained trip link returns no trip details

#### Scenario: Traveller has blocked the viewer

- **WHEN** the traveller has blocked the viewer
- **THEN** the trip is absent from the viewer's search results
- **AND** opening a previously obtained trip link returns no trip details

#### Scenario: Traveller is not visible under existing profile rules

- **WHEN** the traveller has a private profile or is suspended or shadowbanned
- **THEN** the trip is absent from the viewer's search results
- **AND** opening a previously obtained trip link returns no trip details

#### Scenario: Trip has ended

- **WHEN** a member searches after the local departure date or opens the expired listing
- **THEN** the member cannot view the trip

#### Scenario: Visitor is signed out

- **WHEN** a signed-out visitor searches for trips or opens a trip link
- **THEN** the system withholds trip details
