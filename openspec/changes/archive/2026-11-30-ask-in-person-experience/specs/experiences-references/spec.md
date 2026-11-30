## ADDED Requirements

### Requirement: Explicit in-person Experience answer

The Experience creation and edit-request forms SHALL ask whether the author met the member in person. The creation form SHALL require an explicit Yes or No answer. Existing hosting records SHALL count as meeting in person when displayed or loaded for editing.

#### Scenario: The members have interacted online

- **WHEN** an eligible author answers No to the in-person question and completes the Experience form
- **THEN** the Experience SHALL record that the members did not meet and follow the existing publication rules
- **AND** the author's connection panel SHALL display No for the in-person answer

#### Scenario: The members have met

- **WHEN** an author answers Yes to the in-person question
- **THEN** the author SHALL be able to indicate who hosted whom

#### Scenario: No answer has been selected

- **WHEN** an author tries to leave the first step without answering
- **THEN** the form SHALL prompt them to answer the question
