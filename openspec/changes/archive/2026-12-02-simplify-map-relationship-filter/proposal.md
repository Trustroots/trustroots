## Why

The map uses two switches for a single relationship choice. The contacts-of-contacts switch can also hide direct connections that members expect to see.

## What Changes

- Give the map a single horizontal choice between Everyone, Connections + and Connections.
- Include both existing connections and eligible contacts of contacts in Connections +.
- Restore saved and shared map filters from the previous switches. Keep the existing offers API flags available to callers. No database migration is needed.

## Capabilities

### Modified Capabilities

- `offers-and-search`: Select one relationship scope for map offers and place results.

## Impact

The search client controls the selection and the offers server applies it to visible offers.
