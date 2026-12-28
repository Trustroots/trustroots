## ADDED Requirements

### Requirement: On-demand Android place search

The app SHALL use the device geocoder first and download a verified city index only when needed. It SHALL keep the index outside the APK and search it locally without sending search terms or session credentials to the download server.

#### Scenario: No device results

- **WHEN** the device geocoder fails or returns no matches and the city index is unavailable locally
- **THEN** the app downloads the index, validates it and uses it to answer the search

#### Scenario: Offline reuse

- **WHEN** a verified index is already available and the device geocoder cannot answer a search
- **THEN** the app searches the saved index without downloading it again
