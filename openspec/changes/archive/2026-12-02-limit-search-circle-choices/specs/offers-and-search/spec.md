## MODIFIED Requirements

### Requirement: Map search

The system SHALL let signed-in members search for offers on a map by location,
map bounds, and circle membership. The circle choices in the map search
sidebar SHALL contain only circles the signed-in member has joined.

#### Scenario: Member searches within a map area

- **WHEN** a signed-in member searches within a map area
- **THEN** the system displays matching offers in that area

#### Scenario: Member filters map results by circle

- **WHEN** a signed-in member applies a circle filter
- **THEN** the system displays offers matching that circle

#### Scenario: Member opens the circle filters

- **WHEN** a signed-in member opens the map search sidebar's circle filters
- **THEN** the sidebar lists only the member's joined circles
- **AND** the member can select all joined circles or a subset

#### Scenario: An unjoined circle is already selected

- **WHEN** a saved filter or map link selects a circle the member has not joined
- **THEN** the sidebar shows it as an active filter with a way to remove it
