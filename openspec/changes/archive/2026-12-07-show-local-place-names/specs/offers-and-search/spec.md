## ADDED Requirements

### Requirement: Bilingual web location suggestions

The web map search and profile location picker SHALL show the English and local place names together when the geocoder returns distinct names for the same place. Selecting a suggestion SHALL use the same selected location and value as an English-only suggestion.

#### Scenario: The place has a distinct local name

- **WHEN** a member searches for a place with distinct English and local names returned by the geocoder
- **THEN** the suggestion displays both names and the usual geographic context

#### Scenario: Only one place name is available

- **WHEN** the local and English names match or only the primary name is available
- **THEN** the suggestion displays a single place name with its usual geographic context
