## ADDED Requirements

### Requirement: Version-only release names

Signed GitHub APK prereleases SHALL use the APK version as the title and the same version prefixed with `v` as the release tag. The update checker SHALL recognise both the new tags and historical Android preview tags.

#### Scenario: Member opens a numbered release

- **WHEN** version 0.1.128 is published
- **THEN** the release title is `0.1.128` and its tag is `v0.1.128`
- **AND** an updated client can discover the signed APK and open its release page
