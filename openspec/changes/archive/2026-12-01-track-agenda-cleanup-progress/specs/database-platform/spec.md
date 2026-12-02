## ADDED Requirements

### Requirement: Oldest Agenda delivery jobs are pruned first

The worker SHALL fill each retention batch from the oldest eligible records across delivery job types, ordering each job by its most recent completion or terminal failure.

#### Scenario: An eligible backlog exceeds one batch

- **WHEN** old terminal deliveries exceed the batch limit
- **THEN** the worker selects the oldest eligible terminal records before newer ones
