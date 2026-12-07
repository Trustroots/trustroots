## Why

Members opening an offer pin need to see when the member was last online and how often they reply before deciding whether to open their profile or reach out.

## What Changes

- Show last-seen information and the reply rate below the age and gender in the selected map offer.
- Reuse the member profile endpoint and its visibility rules. Keep the offer usable when profile activity is unavailable.

## Capabilities

### Modified Capabilities

- `offers-and-search`: Selected map offers include member activity available from the profile.

## Impact

The web search module reads the existing users API for a selected offer. No API changes, data migration, or deployment steps are required.
