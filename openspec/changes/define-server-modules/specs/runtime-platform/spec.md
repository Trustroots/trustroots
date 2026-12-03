## ADDED Requirements

### Requirement: Server modules define their own registration

Each server module SHALL export a typed definition that registers its own
routes and declares the services it needs from other modules. The server layer
SHALL provide those services and register every definition without
module-specific branches.

#### Scenario: A module needs a service from another module

- **WHEN** a module's routes need a function owned by another module
- **THEN** the module declares it in its definition's services type and reads it from the services argument
- **AND** the typecheck fails if the server layer does not provide it

#### Scenario: The server starts

- **WHEN** the server registers modules
- **THEN** models, configuration and routes load in the existing order
- **AND** routes of a catch-all module register after every other module

#### Scenario: A route file is added to a module

- **WHEN** a module's `routes/` directory gains a file its definition does not register
- **THEN** that module's server tests fail
