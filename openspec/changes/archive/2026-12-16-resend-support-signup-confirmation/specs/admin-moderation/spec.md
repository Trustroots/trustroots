## ADDED Requirements

### Requirement: Support signup confirmation

Support volunteers and administrators SHALL be able to find a member by email and resend signup confirmation from member details without requiring an acquisition story. The system SHALL audit the action, send only to the stored pending address of a non-public signup and reject changes to eligibility, address or token before updating it.

#### Scenario: Support finds a signup by email

- **WHEN** a Support volunteer searches by pending email and opens an unconfirmed signup without an acquisition story
- **THEN** the volunteer can send a fresh confirmation link and see the outcome

#### Scenario: Ineligible or unauthorised request

- **WHEN** a welcome-only volunteer requests this Support action or the account has already confirmed
- **THEN** no email is sent
