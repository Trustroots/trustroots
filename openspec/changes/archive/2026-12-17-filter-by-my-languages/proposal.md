## Why

Members searching for people who speak one of their languages currently have to enter each language separately (#2115).

## What Changes

Add a shortcut to the shared spoken languages picker in map and member search. It selects the languages on the signed-in member’s profile. Members can still edit the selection manually.

## Impact

The search client uses the existing profile and language filters. Both endpoints already match any selected language. No API, storage, migration or deployment changes are needed.
