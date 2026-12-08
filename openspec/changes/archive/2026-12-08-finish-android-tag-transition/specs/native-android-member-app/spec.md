## MODIFIED Requirements

### Requirement: Version-only release names

Signed GitHub APK prereleases SHALL use the APK version as the title and the same version prefixed with `v` as the release tag. Version 0.1.130 SHALL be the final compatibility release. Subsequent builds SHALL publish a single version tag. F-Droid SHALL discover those tags and derive the APK version code from them.

#### Scenario: Member opens a numbered release

- **WHEN** a member opens version 0.1.130
- **THEN** its numbered release and final compatibility prerelease contain identical signed APKs

#### Scenario: Member updates after the final compatibility release

- **WHEN** a signed version after 0.1.130 is published
- **THEN** the release has a version-only title and a single tag such as `v0.1.131`
- **AND** F-Droid resolves the corresponding version code, such as 100131, and the signed APK
- **AND** the team apps page provides an Obtainium import that accepts the numbered release title
