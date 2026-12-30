## Why

Direct Gravatar requests reveal the viewer's network address and repeat external lookups for the same image.

## What Changes

Route existing Gravatar images through the authenticated users avatar endpoint on web and mobile. Generate the standard local photo sizes, automatically switch to local after successful processing and fall back locally on failure.

## Impact

The users module retains its existing visibility checks, restrictions on new selections and missing-image cleanup. Save on first authorised access only. Remove the copy when the source changes or the account is deleted. This replaces the proposed consent step with automatic import and changes retention for legacy photos and needs review under #3521 before deployment. Deploy the server and web client together.
