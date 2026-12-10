## ADDED Requirements

### Requirement: Host controls in map-area results

The web Results pane SHALL provide host sorting and filters for offers in the
current viewport without requiring a place search. Gender and Can host only
SHALL affect city host results, map-area results and map pins. Sorting SHALL
preserve which pins qualify.

#### Scenario: Find an area by moving the map

- **WHEN** a member pans or zooms and opens Results
- **THEN** the pane shows sorting by name, recent activity and public Experiences
- **AND** the member can use self-described gender, hosting availability and recent activity controls

#### Scenario: Narrow visible offers

- **WHEN** a member selects a gender
- **THEN** only offers from members with the selected profile gender appear in Results and on the map
- **WHEN** the member enables Can host only
- **THEN** only eligible offers whose hosting status is yes appear in Results and on the map
- **AND** changing filters leaves the map viewport in place
