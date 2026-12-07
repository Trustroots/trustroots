## Context

The Networks editor already saves optional external contact fields through the profile update API. Profile queries and sanitisation control exposure of those fields.

## Goals / Non-Goals

Add single optional Matrix and Signal contacts to the existing editor and sidebar. The feature validates format without remote account lookup.

## Decisions

Persist a Matrix user ID and Signal username as optional strings. Share normalisers between the editor and API. Generate the Matrix URL with a fixed HTTPS origin and an encoded identifier. Render the Signal username as plain text. Omit unchanged values from editor updates and preserve omitted values server-side.

## Risks / Trade-offs

Format validation allows invalid or stale destinations to be corrected by the member. Existing contact visibility controls apply to both values.
