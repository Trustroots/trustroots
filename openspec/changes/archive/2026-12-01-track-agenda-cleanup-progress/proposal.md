## Why

Agenda storage can grow while old delivery records remain in the queue. Administrators need to see whether the oldest jobs advance as bounded retention runs.

## What Changes

- Select the oldest eligible terminal delivery records first, using their latest completion or failure.
- Include the oldest completed run per collection in new daily storage snapshots.

## Impact

- Affected specs include database-platform and admin-moderation.
- Affected code includes Agenda retention and the administrator MongoDB dashboard.
