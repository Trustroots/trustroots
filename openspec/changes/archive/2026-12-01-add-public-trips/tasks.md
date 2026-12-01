## Implementation after proposal review

- [x] 1. Add trip persistence and member-only endpoints for publication, withdrawal and discovery. Cover ownership, valid date ranges, date overlap, expiry and member visibility with server tests. Check search and direct trip links for both block directions and existing profile visibility and moderation rules.
- [x] 2. Add web controls to publish and withdraw a trip, including the audience and details shown before confirmation. Cover publication, cancellation and withdrawal in client tests.
- [x] 3. Add destination and date search for trips and open the existing message composer for an eligible traveller. Test empty results and contact restrictions.
- [x] 4. Exercise publication, discovery by another member, private contact and withdrawal in an end-to-end test. Capture the changed sections on desktop and mobile.

The web entry point is the selected city's search results. “Upcoming visits”
shows the trips for that destination, with optional hosting dates. A visitor's
name opens their profile and “Message” opens the existing private conversation.
