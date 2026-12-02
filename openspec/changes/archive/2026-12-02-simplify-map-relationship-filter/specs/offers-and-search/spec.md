## MODIFIED Requirements

### Requirement: Discover contacts of contacts on the map

The signed-in web map SHALL provide a single relationship choice for map offers
and place results. Everyone SHALL be the default and apply no relationship
filter. Connections SHALL use existing connection eligibility. Connections +
SHALL include the Connections results and offers by members who share at least
one eligible confirmed contact with the viewer.

#### Scenario: Discover an offer through a confirmed shared contact

- **WHEN** a member selects Connections +
- **THEN** the map and place results include eligible offers from connections and through confirmed shared contacts
- **AND** opening an offer discovered through a shared contact identifies that contact
- **AND** the selection retains existing offer, profile and circle visibility, active offer rules and fuzzy locations

#### Scenario: Exclude ineligible discovery paths

- **WHEN** either link is pending, a shared contact is hidden, a block exists between any pair in the path, the offer owner is the viewer, or the offer is outside the viewer's visibility
- **THEN** that path contributes neither an offer nor a shared contact

#### Scenario: A negative Experience excludes a confirmed contact

- **WHEN** a confirmed contact is excluded by the existing Connections rules because of a negative Experience
- **THEN** Connections + also excludes their offers, even if they share an eligible confirmed contact with the viewer

#### Scenario: Change the relationship filter

- **WHEN** a member chooses Everyone, Connections + or Connections
- **THEN** the map updates to the selected scope and remembers the selection

#### Scenario: Restore a legacy map link

- **WHEN** a member opens a shared map link with the former contacts-of-contacts flag
- **THEN** the map selects Connections +
