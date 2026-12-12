## ADDED Requirements

### Requirement: Server modules define their own registration

Each server module SHALL export a typed definition that registers every one of
its route files and declares the services it needs from other modules.

#### Scenario: A module needs a service from another module

- **WHEN** a module's routes need a function owned by another module
- **THEN** its definition declares it, and the typecheck fails if the server layer does not provide it
