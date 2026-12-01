# Let hosts find travellers planning a visit

## Why

Today a traveller can search for hosting offers and contact a host. Issue #2892
asks for the reverse journey. A traveller could announce a visit, and a local
host could offer them a place to stay.

## Proposed changes

A traveller chooses a destination and arrival and departure dates, then
explicitly publishes the trip. The publish action tells them that signed-in
members can see their destination, dates and profile unless either member has
blocked the other or the traveller's profile is not visible under existing
profile visibility and moderation rules. This applies to search and direct
links. Hosts can look up trips by destination and overlapping dates and
contact a traveller through the existing private messaging flow. The traveller
can withdraw the listing, and discovery ends after the departure date.

## Scope for review

This proposal treats “public” as visible to signed-in Trustroots members.
Issue #2892 also suggests Nostroots. Publishing an itinerary to relays would
change who can read or retain it, so that option would need a separate
decision about audience, consent and withdrawal.

The initial web work would add trip storage and discovery alongside search
(`modules/search`) and reuse member-to-member contact (`modules/messages`).
Existing hosting offers remain a separate result type. This proposal requires
no deployment or data migration.
