## Context

The profile's accommodation panel already renders the hosting or meeting map from the offer response. Other members receive approximate coordinates from the offer API. The profile's living-location text is independent of the offer.

## Decisions

- Extract the profile map and its availability rules for reuse in the conversation summary.
- Compose the offers component into the messages route from the web shell.
- Fetch the other member's offer only for eligible desktop summaries. Hide the map when the offer or location is unavailable.
