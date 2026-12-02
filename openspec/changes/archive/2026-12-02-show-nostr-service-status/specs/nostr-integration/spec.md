## ADDED Requirements

### Requirement: Inspect Trustroots Nostr service identity status

The Nostr admin page SHALL show whether a service signing key can be loaded, whether the same-origin public NIP-05 endpoint resolves the same key as the domain identity, and whether the Trustroots public relay returns the matching signed service profile. It SHALL show when the checks last ran and allow an administrator to refresh them. It SHALL expose only the public key.

#### Scenario: An administrator checks the service identity

- **WHEN** an administrator opens the Nostr admin page or refreshes the service identity status
- **THEN** the page shows the current signing key, the public NIP-05 result and the relay profile result
- **AND** a missing record is distinguished from a failed lookup

#### Scenario: The publication result cannot be confirmed

- **WHEN** the administrator requests publication and the server response fails to confirm the result
- **THEN** the page keeps the last status visible and explains that a refresh can check whether the relay has the profile
