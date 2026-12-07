## Why

Members travelling together need to find hosts who can accommodate at least two people.

## What Changes

- Add a web search filter for hosting offers that can accommodate two or more guests.
- Apply the filter to hosting offers on the map and in city results. Meeting offers remain available through their existing map content filter.
- Remember the selection in saved and shared search filters.

## Capabilities

### Modified Capabilities

- `offers-and-search`: Filter hosting offers by guest capacity.

## Impact

The search client uses the capacity already recorded by the offers module. The filter defaults to off for existing searches and API clients. No migration or deployment changes are needed.
