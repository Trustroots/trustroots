# Allow Nostroots to check chat access

## Why

The Nostroots homepage needs to check a signed-in visitor’s circle membership before opening a Nostr chat.

## What Changes

Add a read-only access check for a single room. Allow credentialed browser reads from the Nostroots homepage origin.

## Impact

Affects the mixed-circle-chat capability and the circle chat HTTP controller.
