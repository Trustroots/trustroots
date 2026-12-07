## ADDED Requirements

### Requirement: Hosting offer guest capacity filter

The web search filters SHALL let members limit hosting results to offers that
can accommodate two or more guests. The filter SHALL apply to map and city
hosting results, default to off, and be retained in saved and shared searches.

#### Scenario: Member looks for a host for multiple guests

- **WHEN** a member enables the guest capacity filter
- **THEN** only hosting offers with a recorded guest capacity of at least two appear among hosting results
- **AND** meeting offers remain available through the existing map content filter

#### Scenario: Member restores or clears the capacity filter

- **WHEN** a member returns to a saved search or opens a shared search with the filter enabled
- **THEN** the filter is selected and applies to hosting results
- **AND** clearing the filter restores the usual hosting results
