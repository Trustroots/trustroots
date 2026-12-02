## Why

Members opening the map search filters see the full circle catalogue even though the sidebar offers a filter for their own circles.

## What Changes

- Limit the circle choices in the map search sidebar to the signed-in member's memberships.
- Let members select all their circles or a subset from the same list.

## Capabilities

### Modified Capabilities

- `offers-and-search`: Limit the map sidebar's circle choices to joined circles.

## Impact

The search client uses the existing memberships endpoint for both controls. Circle deep links continue to apply their selected circle. No data migration or server API change is required.
