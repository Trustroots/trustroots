## ADDED Requirements

### Requirement: Discover contacts of contacts on the map

The signed-in web map SHALL offer a filter for offers by members who share at
least one confirmed contact with the viewer. It SHALL exclude the viewer and
their direct confirmed contacts. The map SHALL retain existing offer and
profile visibility, circle restrictions, active offer rules, and fuzzy
locations. A path SHALL be eligible only when the offer owner and shared
contact have visible profiles and no pair among the viewer, shared contact and
offer owner has blocked the other. The map SHALL identify eligible shared
contacts in the selected offer under a contacts-in-common heading.

#### Scenario: Discover an offer through a confirmed shared contact

- **WHEN** a member enables Contacts of contacts and a visible offer in the
  map area belongs to a member two confirmed contact links away
- **THEN** the map includes that offer
- **AND** opening it identifies the eligible shared contact
- **AND** the filter composes with the map's offer and circle filters

#### Scenario: Exclude ineligible discovery paths

- **WHEN** either link is pending, a shared contact is hidden, a block exists
  between any pair in the path, or the offer is outside the viewer's visibility
- **THEN** that path contributes neither an offer nor a shared contact

#### Scenario: Change the relationship filter

- **WHEN** a member chooses Contacts of contacts or the existing connections
  filter
- **THEN** the map applies the chosen relationship filter alone
