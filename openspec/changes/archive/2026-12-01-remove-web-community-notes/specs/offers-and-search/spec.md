## MODIFIED Requirements

### Requirement: Visible map results list

The system SHALL show a list of available offers whose pins are within the current map viewport when a member opens the Results pane. The list SHALL honour the map's content filters.

#### Scenario: Open Results with visible offers

- **WHEN** a member opens Results while offer pins are visible on the map
- **THEN** the pane lists those offers with their member and offer details
- **AND** offers outside the current viewport are omitted

#### Scenario: Select a listed offer

- **WHEN** a member selects an offer from the Results list
- **THEN** the pane displays that offer's details
- **AND** the map retains its current viewport

#### Scenario: Return to results

- **WHEN** a member returns from selected offer details to Results
- **THEN** the pane shows the results for the current map viewport
- **AND** the map retains its current viewport

#### Scenario: Select a map pin

- **WHEN** a member selects an offer pin on the map
- **THEN** the pane displays that offer's details

### Requirement: Search connections

Web map search and member search SHALL let a signed-in member limit results to their confirmed contacts and people with a positive Experience in either direction. Pending contact requests and neutral Experiences SHALL NOT qualify on their own. A visible negative Experience in either direction SHALL exclude that member. A member's own Experiences and published incoming Experiences SHALL be considered while Experiences removed by moderation and private incoming recommendations SHALL be ignored. Existing profile and offer visibility rules SHALL still apply.

#### Scenario: Find connections with visible map offers

- **WHEN** a member enables the connections map filter
- **THEN** the map and Results pane show matching visible offers from eligible connections, including eligible meetings from members who cannot host

#### Scenario: Find connections without map offers

- **WHEN** a member enables the connections filter and searches using an eligible connection's public profile details
- **THEN** the matching connection appears regardless of their hosting status or whether they have an offer

#### Scenario: A negative Experience overrides a contact or positive Experience

- **WHEN** either member has shared a negative Experience visible to the searching member
- **THEN** that pair is excluded even if the pair has a confirmed contact or a positive Experience

#### Scenario: Clear the filter

- **WHEN** a member turns off the connections filter
- **THEN** ordinary search resumes with their other filters intact

### Requirement: Explicit web device location

The web client SHALL offer an accessible “Use my location” action on map search and shared hosting/meeting location editors. It SHALL request device location only after member activation, using a one-shot request with a 15-second timeout, no cached position and default accuracy. It SHALL prevent duplicate pending requests and ignore callbacks after unmount. Coordinates SHALL be finite and within latitude/longitude bounds, including valid zero values.

#### Scenario: Member centres search on their device

- **WHEN** a member activates the action and the browser returns valid coordinates
- **THEN** search centres on those coordinates at zoom 13 in either map renderer
- **AND** clears the previous place query, bounds and offer selection while preserving search filters
- **AND** uses existing search viewport persistence without publishing a member location

#### Scenario: Member selects an offer location using their device

- **WHEN** a member successfully activates the action in a hosting or meeting editor
- **THEN** the editor selects editable coordinates through its existing location-change flow
- **AND** persists them only when the member saves, retaining existing public-location randomisation

#### Scenario: Device location fails

- **WHEN** permission is denied, location is unavailable, the request times out, coordinates are invalid or the browser does not support geolocation
- **THEN** the action presents accessible, actionable feedback and permits retry
- **AND** manual place search and map selection remain available without changing the selected location

#### Scenario: Approximate defaults arrive after explicit navigation

- **WHEN** the member activates device location while a GeoIP lookup is pending
- **THEN** delayed approximate defaults do not override subsequent device-location navigation

#### Scenario: Member has not requested location

- **WHEN** the member opens search or an offer editor without activating the action
- **THEN** the client does not request browser geolocation or start location tracking
