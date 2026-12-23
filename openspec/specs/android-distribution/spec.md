# android-distribution Specification

## Purpose

Describe the distribution of signed Android previews and their publication to Zapstore from the apps page.

## Requirements

### Requirement: Browser publication of an existing Android preview

The apps page SHALL allow the established Trustroots publisher to publish a prepared, signed Android preview to the Zapstore beta channel through a NIP-07 browser signer.

#### Scenario: Maintainer reviews a prepared candidate

- **WHEN** the apps page has a verified release descriptor and APK
- **THEN** it shows the candidate version and APK digest before the maintainer starts publishing
- **AND** it does not request private keys or GitHub credentials

#### Scenario: A preview is published successfully

- **WHEN** the maintainer starts publication with the correct browser identity
- **THEN** the page verifies the APK digest, completes any required authorised upload and publishes matching asset and release events
- **AND** it reports success only after the relay acknowledges the events and returns the published release

#### Scenario: Publication cannot finish

- **WHEN** the identity, descriptor, digest, signature, upload or relay response is invalid or unavailable
- **THEN** the page reports the failed step and allows retry
- **AND** it does not report a successful publication

#### Scenario: Candidate is already available

- **WHEN** the candidate version is already published on the beta channel
- **THEN** the page reports that no update is needed without requesting event signatures

#### Scenario: A new Android APK is released

- **WHEN** the Android release and docs workflows prepare a new candidate
- **THEN** the descriptor reflects the APK's verified package, version, digest and signing certificate
- **AND** the browser action publishes that candidate without rebuilding the APK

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
