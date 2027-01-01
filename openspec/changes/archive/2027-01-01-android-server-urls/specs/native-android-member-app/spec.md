## ADDED Requirements

### Requirement: Optional Android server addresses

Android SHALL let signed-out members choose an HTTPS Trustroots API origin and a compatible HTTPS OpenStreetMap raster tile base URL. It SHALL retain the existing build defaults until changed, show the selected server before authentication, persist valid choices and offer a reset. Changing the API SHALL discard pending sign-in state and SHALL NOT transfer credentials or drafts between installations.

#### Scenario: Explain the risks before editing

- **WHEN** a member opens server settings with the defaults
- **THEN** the app warns that changing servers can break sign-in, messaging and maps and expose credentials
- **AND** hides the address fields until the member turns on custom servers

#### Scenario: Choose another installation

- **WHEN** a signed-out member saves a valid API origin and map tile base
- **THEN** sign-in, member requests, message alert registration and city index downloads use that origin
- **AND** the map requests tiles from the chosen base with a distinct cache identity

#### Scenario: Reject invalid addresses

- **WHEN** a member supplies an insecure URL, credentials, query, fragment or an API path
- **THEN** the app keeps the previous settings and shows which field is invalid

#### Scenario: Restore defaults

- **WHEN** a member turns off custom servers and saves the settings
- **THEN** the app uses the original API and map tile providers after restart
