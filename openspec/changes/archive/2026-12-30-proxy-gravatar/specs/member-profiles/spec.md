## ADDED Requirements

### Requirement: Server-side Gravatar delivery

Trustroots SHALL deliver existing Gravatar images through the authenticated avatar endpoint, applying visibility and source checks before import. It SHALL fetch only from the fixed provider without viewer credentials, save all standard sizes without expiry and automatically switch to local after successful processing, and return a local fallback on failure.

#### Scenario: An authorised viewer requests a legacy photo

- **WHEN** another authorised viewer requests another size of the saved image
- **THEN** the server reuses the image without contacting Gravatar again

#### Scenario: A member switches away

- **WHEN** a photo was imported but the member has chosen no photo
- **THEN** the server returns the default avatar and removes the imported version

#### Scenario: An account or image is removed

- **WHEN** a member switches away or the account is deleted
- **THEN** its saved copy is removed and a concurrent download cannot restore it

## MODIFIED Requirements

### Requirement: Gravatar transition

The system SHALL prevent members from starting or resuming Gravatar usage through the UI, profile API or avatar source override. It SHALL preserve existing Gravatar selections and images during the transition, except after a successful local import or when Gravatar confirms the account has no image. The system SHALL allow unrelated profile updates and allow switching to an uploaded photo or no photo. New accounts SHALL default to no photo.

#### Scenario: Member without Gravatar edits their photo

- **WHEN** a member whose current source is not Gravatar opens photo settings
- **THEN** Gravatar is not offered
- **AND** a direct profile API request selecting Gravatar is rejected

#### Scenario: Existing Gravatar member saves their profile

- **WHEN** a current Gravatar member retains that source or saves unrelated changes
- **THEN** the update succeeds and their image is preserved

#### Scenario: Existing Gravatar member switches away

- **WHEN** a current Gravatar member selects no photo or an uploaded photo
- **THEN** the update succeeds
- **AND** Gravatar is no longer offered or accepted by the profile API

#### Scenario: An existing photo is imported automatically

- **WHEN** an authorised request successfully generates every local size and the member still uses the same Gravatar and upload version
- **THEN** the account automatically selects the new local version without a separate consent step
- **AND** failed imports leave the selection unchanged
