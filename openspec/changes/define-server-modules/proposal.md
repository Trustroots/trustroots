# Let server modules define their own registration

## Why

The module registry picks each route registrar's arguments by file path and
loads registrars as `any`, so a missing or wrong dependency compiles.

## What changes

Each module's `server/index.mts` registers its own routes and declares the
services it needs; the registry passes one typed services object to all of them.
Registration order, the HTTP API and the module graph are unchanged.
