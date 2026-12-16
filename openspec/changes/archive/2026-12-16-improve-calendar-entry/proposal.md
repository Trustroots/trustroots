## Why

Calendar entry should work with the member’s language and a numeric keypad. Extreme years and partial timestamps must not break navigation or produce malformed values.

## What Changes

- Use localised calendars with a Today action and progressive date separators.
- Keep valid UTC times when correcting dates, and limit navigation to safe calendar years.

## Impact

- Affected specs: web-styling
- Affected code: shared calendar and web forms.
