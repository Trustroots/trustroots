## MODIFIED Requirements

### Requirement: Discover volunteering hosts

The web map SHALL show offers that match any enabled offer category and meet all other search and visibility criteria. Members SHALL be able to select Hosts, Meetings and Offers volunteering independently, with at least one enabled.

#### Scenario: Search for several offer categories

- **WHEN** a member enables Hosts, Meetings and Offers volunteering
- **THEN** otherwise eligible ordinary hosts, volunteering hosts and meeting offers appear
- **AND** an offer that matches several enabled categories appears once and contributes to each applicable viewport count

#### Scenario: Recognise offer categories on the map

- **WHEN** a member views the offer category filters
- **THEN** their indicators use the corresponding map pin colours, with a distinct shade of green for volunteering

#### Scenario: Search for volunteering hosts

- **WHEN** a member enables Offers volunteering and turns off Hosts and Meetings
- **THEN** only otherwise eligible hosting offers with volunteering enabled appear
- **AND** the filter selection persists through the existing search filter storage

#### Scenario: Host turns off volunteering

- **WHEN** a host disables the volunteering option
- **THEN** the offer no longer matches Offers volunteering
- **AND** it remains eligible for ordinary hosting search
