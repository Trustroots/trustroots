## ADDED Requirements

### Requirement: Matrix and Signal profile contacts

Members SHALL be able to save or clear one Matrix user ID and one Signal username independently in the Networks editor. Trustroots SHALL validate both formats locally. Both fields SHALL follow the existing visibility rules for external contact details.

#### Scenario: Save a Matrix ID and a Signal username

- **WHEN** a member enters a valid Matrix user ID and Signal username and saves
- **THEN** the profile sidebar displays a matrix.to link for the Matrix ID and the Signal username as plain text

#### Scenario: Clear a contact detail

- **WHEN** a member saves an empty Matrix or Signal field
- **THEN** Trustroots removes that contact detail while preserving the other field if omitted

#### Scenario: Reject invalid contact details

- **WHEN** an update contains an invalid Matrix ID or Signal username
- **THEN** Trustroots rejects the update and preserves the saved contact details

#### Scenario: Hide external contact details

- **WHEN** the existing profile visibility rules hide external contact details
- **THEN** the profile response omits both fields
