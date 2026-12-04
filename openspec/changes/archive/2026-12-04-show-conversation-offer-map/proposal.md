## Why

The desktop conversation summary shows a member's living location as text. Members should also be able to see the approximate hosting or meeting area shown on that person's profile while planning a visit.

## What Changes

- Show the profile's approximate hosting or meeting map in the desktop conversation summary when eligible.
- Keep the existing living-location text independent of offer availability.

## Capabilities

### Modified Capabilities

- `messaging`: Add the profile offer map to desktop conversation summaries.

## Impact

Affects the web shell, messages, users, and offers modules. It uses the existing member offers API and requires no migration or deployment changes.
