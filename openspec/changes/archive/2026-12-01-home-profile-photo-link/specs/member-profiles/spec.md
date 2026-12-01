## ADDED Requirements

### Requirement: Home page profile photo link

The web home page SHALL show a link to the profile photo editor above the member feed for signed-in members who have no configured photo.

#### Scenario: Member without a photo opens the home page

- **WHEN** a signed-in member without a photo follows the link
- **THEN** the profile photo editor opens

#### Scenario: Photo link is unnecessary

- **WHEN** a visitor is signed out or a member has a configured photo
- **THEN** the home page omits the photo editor link
