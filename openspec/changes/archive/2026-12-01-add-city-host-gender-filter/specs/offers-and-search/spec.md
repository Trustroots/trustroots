## ADDED Requirements

### Requirement: Optional gender filter in city host results

City host results SHALL offer an optional filter for the gender members selected on their profiles.

#### Scenario: Choose or clear a gender

- **WHEN** a member selects a gender in the city host list
- **THEN** only otherwise eligible hosts whose saved gender matches appear across all pages
- **AND** returning from an offer preserves the selection
- **WHEN** the member chooses All genders or leaves the default selection in place
- **THEN** eligible hosts of every gender appear, including those who left gender blank

#### Scenario: Combine gender and activity filters

- **WHEN** a member uses the default activity window
- **THEN** city search includes eligible hosts active within six months
- **WHEN** the member clears the recent activity switch
- **THEN** city search widens the window to 24 months and honours the selected gender
