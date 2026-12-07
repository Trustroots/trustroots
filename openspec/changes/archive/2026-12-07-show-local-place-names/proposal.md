## Why

Members can struggle to recognise a location suggestion when its name is only shown in one language.

## What Changes

- Show the local and English names together in web location suggestions when the geocoder supplies both and they differ.
- Apply the same labelling to map search and the profile location picker. Preserve existing selected values and map coordinates. No data migration or deployment configuration is required.

## Capabilities

### Modified Capabilities

- `offers-and-search`: Recognisable place names in the web location dropdowns.

## Impact

- The core web geocoder also requests Mapbox's default names for interactive suggestions.
- Existing selections and saved locations retain their format.
