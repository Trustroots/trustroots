## Why

Members can miss hosting requests when they receive no alerts for incoming messages.

## What Changes

Show a link above the signed-in homepage feed when both message emails and Android message alerts are off. Take the member directly to their email preferences.

## Impact

The pages module uses the users module's authenticated UnifiedPush configuration response, extended with a per-member registration boolean. Existing email defaults and device registrations need no migration.
