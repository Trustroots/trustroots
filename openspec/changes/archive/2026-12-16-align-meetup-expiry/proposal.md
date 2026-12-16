## Why

Meetup expiry selectors must respect the configured visibility period. Saving a meetup for today should keep it visible for the rest of the UTC day.

## What Changes

- Apply the configured date limit independently of the seven-day default.
- End newly chosen expiry dates at the last millisecond of the selected UTC day and show UTC consistently.
- Preserve the exact timestamp on existing offers unless the expiry changes.

## Impact

- Affected specs: offers-and-search
- Affected code: meetup editor, list and expiry validation.
