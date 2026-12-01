## ADDED Requirements

### Requirement: Travellers control publication

The system SHALL let a signed-in traveller explicitly publish a destination
and an inclusive date range and withdraw their own trip.

#### Scenario: Traveller publishes a trip

- **WHEN** a traveller confirms publication after seeing which trip details other signed-in members can read
- **THEN** the destination, dates and traveller profile become visible to those members

#### Scenario: Traveller withdraws a trip

- **WHEN** the traveller withdraws their published trip
- **THEN** other members can no longer find it in search or open its listing

### Requirement: Hosts can discover trips and contact travellers

The system SHALL let signed-in members find published trips at a destination
whose dates overlap their search, through the trip's departure date in the
destination's local time zone. Contact SHALL use existing private messaging
and follow its contact restrictions.

#### Scenario: Host offers a place to stay

- **WHEN** a host finds a matching trip and chooses to contact the traveller
- **THEN** the host can compose a private message addressed to that traveller

#### Scenario: Trip has ended

- **WHEN** a member searches after the local departure date or opens the expired listing
- **THEN** the member cannot view the trip

#### Scenario: Visitor is signed out

- **WHEN** a signed-out visitor searches for trips or opens a trip link
- **THEN** the system withholds trip details
