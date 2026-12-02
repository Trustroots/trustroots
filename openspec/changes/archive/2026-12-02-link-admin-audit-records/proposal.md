# Link audit entries to admin records

## Why

Staff need to reopen the conversation, case or member associated with an audit
entry from the audit table.

## What Changes

- Link recognised audit entries to existing administration pages using recorded identifiers.
- Keep API paths in expandable details and use readable labels in the table.

## Impact

The admin client derives links from the existing audit response. Existing audit
storage, API access and destination authorisation continue to apply. No migration
or deployment steps are required.
