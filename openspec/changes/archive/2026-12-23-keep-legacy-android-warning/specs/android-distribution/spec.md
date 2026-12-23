## MODIFIED Requirements

### Requirement: Legacy Android upgrade notice

The website SHALL keep a compact unsupported-app warning visible in the old Expo Android app and offer switching instructions on request.

#### Scenario: A member opens the old Android app

- **WHEN** the Android Expo bridge identifies itself at startup or after the page loads
- **THEN** the warning explains that this app is no longer supported, even after an earlier dismissal
- **AND** the member can continue using the page without opening the instructions

#### Scenario: A member switches apps

- **WHEN** the member asks how to switch
- **THEN** the instructions explain that both apps can be installed together, how to open the other icon or install an existing download, and how to sign in with the existing account before uninstalling the old app
- **AND** the download action opens the signed Android preview page through the device browser, with an ordinary link if the bridge becomes unavailable

#### Scenario: A member dismisses the notice

- **WHEN** the member closes the switching instructions or reloads the page
- **THEN** the warning remains visible and the member can reopen the instructions
- **AND** the instructions stay closed until requested, even when storage is unavailable

#### Scenario: A member uses another client

- **WHEN** the legacy Android bridge is absent or identifies another platform
- **THEN** the website does not show the migration notice
