## Why

The old and new Android apps both appear as Trustroots. Reopening the old icon can make a member think they have to download the installer again. A previous dismissal also hides the support status.

## What Changes

- Keep the unsupported status and an action to switch apps visible in the old Android WebView.
- Offer instructions for members who have already installed or downloaded the new app. Explain when to uninstall the old one.
- Keep the page usable and open the instructions only on request.

## Capabilities

### Modified Capabilities

- `android-distribution` — Keep the warning visible and make switching instructions available on demand.
- `site-presentation` — Replace the generic Android download link in the old app and cover pages without navigation.

## Impact

The web app shell, shared header, English catalogue and client tests change. Normal browsers keep the existing behaviour. The obsolete dismissal flag is ignored. No server, native release or data migration is needed.
