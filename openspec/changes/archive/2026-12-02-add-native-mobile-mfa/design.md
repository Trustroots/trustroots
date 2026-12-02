## Context

The mobile API issues bearer credentials. The website already validates authenticator codes, recovery codes and registered WebAuthn credentials. New app builds opt in to native verification, so older builds still receive the browser handoff.

## Decisions

- Store a hashed, expiring password-stage challenge bound to the member and credential version. Bound attempts and atomically consume the challenge before issuing a session.
- Reuse the website's code verification and WebAuthn cryptographic verification. Bind each passkey ceremony to the mobile challenge and use platform-specific origin allowlists.
- Use Android Credential Manager and iOS AuthenticationServices, with website associations tied to the release app identities. Offer a code when the platform prompt is unavailable or cancelled.

## Risks / Trade-offs

Passkey use requires an installed, correctly signed build, an associated relying-party domain and an available credential provider. Code entry remains available while those dependencies are unavailable.
