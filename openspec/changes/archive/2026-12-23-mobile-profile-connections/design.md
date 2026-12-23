## Context

The profile already receives Contacts and Experiences through feature contracts.
The mobile bottom bar follows the current section. Experiences currently
leaves this layout.

## Goals / Non-Goals

Read all visible entries without duplicates or another page. Preserve the
desktop layout, contact requests, restricted views and the writing form.

## Decisions

Use profile-scoped member IDs and existing viewer-specific data. Compose
the rendered information without changing either record. Keep links to
Contacts and Experiences working and replace history on in-page jumps.

## Risks / Trade-offs

Full lists can be long. Index members once and keep filters reachable from
the bottom bar. Handle slow replies and independent errors without exposing
unavailable data or losing the reader's scroll position.
