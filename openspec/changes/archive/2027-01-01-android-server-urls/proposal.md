## Why

Members using another Trustroots installation or an OpenStreetMap tile mirror currently have to rebuild the Android app.

## What Changes

- Offer optional HTTPS server settings before sign-in. Keep the existing defaults and provide a reset action.
- Use the selected origin for member requests, alerts and city downloads. Keep verified links bound to their original domain.
- Allow a compatible raster tile base URL and isolate cached tiles by source.

## Capabilities

### New Capabilities

### Modified Capabilities

- `native-android-member-app` gains server selection before sign-in.

## Impact

Android settings, authentication, map rendering and tests. No server API or F-Droid build changes.
