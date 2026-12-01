## Why

Members can see contacts in common on profiles. The web map can help members
discover hosting and meeting offers through people they already know.

## What Changes

- Add a Contacts of contacts filter to the signed-in web map.
- Use two confirmed contact links and exclude the viewer and direct contacts.
- Identify eligible shared contacts in the selected offer, using the profile's
  contacts-in-common terminology.
- Preserve the map's existing eligibility and fuzzy location rules. Exclude
  private, suspended and shadowbanned members and respect blocks between all
  members in a discovery path.
- Let members choose between the existing connections filter and the new filter.
  Additional discovery surfaces can be evaluated separately.

## Capabilities

### Modified Capabilities

- `offers-and-search`: Filter visible web map offers by confirmed contacts in
  common and explain the connection in offer details.

## Impact

The contacts and offers server modules calculate eligible matches. The search
client displays the filter and shared contacts. The search response gains
optional metadata for this filter. Existing clients and stored records require
no migration.
