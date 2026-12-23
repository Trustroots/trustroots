## MODIFIED Requirements

### Requirement: Android preview download link

The system SHALL offer a compact link below the shared site navigation in Android browsers to download the signed Trustroots Android preview. In the old Android app the website SHALL use that space for the unsupported-app warning.

#### Scenario: Android visitor views the shared header

- **WHEN** a signed-in or signed-out visitor opens a page with the shared header in an Android browser
- **THEN** the header shows a text link under the navigation
- **AND** following the link opens the existing latest APK page in the same tab

#### Scenario: A member uses the old Android app

- **WHEN** the old Android app identifies itself
- **THEN** the shared header shows the warning and a way to switch apps in place of the generic download link
- **AND** pages without the shared header show the same warning and action above the page content

#### Scenario: Another platform views the shared header

- **WHEN** a visitor opens a page with the shared header from a non-Android browser
- **THEN** the header omits the Android preview download link
