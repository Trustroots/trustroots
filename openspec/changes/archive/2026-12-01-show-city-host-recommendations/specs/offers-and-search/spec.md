## ADDED Requirements

### Requirement: Recommendation breakdown in city host results

City host rows SHALL show the total number of visible public Experiences received alongside the counts of positive, negative and neutral recommendations. Sorting by Experiences SHALL use the total.

#### Scenario: An Experience has no recommendation

- **WHEN** a host has received public Experiences from visible authors
- **THEN** yes, no and explicit unknown recommendations contribute to the positive, negative and neutral counts respectively
- **AND** an unanswered recommendation contributes only to the total

#### Scenario: A host has no visible public Experiences

- **WHEN** a member browses city hosts on desktop or mobile
- **THEN** the row shows zero Experiences for that host
