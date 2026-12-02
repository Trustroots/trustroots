## ADDED Requirements

### Requirement: Support inbox excludes historical status import

The support inbox SHALL provide access to the request queue without rendering a historical status import form. The application SHALL no longer expose routes for previewing or applying historical status imports.

#### Scenario: An administrator opens the support inbox

- **WHEN** an administrator opens `/admin/support`
- **THEN** the request queue is available and the historical status import form is absent.

#### Scenario: A request already has a Zendesk ticket ID

- **WHEN** staff search the inbox for a stored Zendesk ticket ID
- **THEN** the associated request is returned with its stored status.

### Requirement: Unconfirmed legacy support status

The inbox SHALL distinguish requests without a stored status from requests with confirmed Open status.

#### Scenario: Unconfirmed historical status

- **WHEN** a request has no stored status
- **THEN** the inbox identifies it as unconfirmed legacy status and offers a filter and count distinct from confirmed Open while retaining unresolved queue access.

## REMOVED Requirements

### Requirement: Conservative historical support status import

**Reason**: The historical status importer is retired.

**Migration**: Previously imported statuses and ticket IDs remain in the support requests.

### Requirement: Explainable historical support reconciliation

**Reason**: There is no longer a preview workflow for historical import. The unconfirmed status behaviour has its own requirement.

**Migration**: Requests without a stored status continue to appear as unconfirmed.

### Requirement: Efficient historical match review

**Reason**: The preview and apply routes are retired.

**Migration**: Remove any clients of the historical import routes and preparation command.
