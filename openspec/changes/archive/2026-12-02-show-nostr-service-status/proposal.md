## Why

Administrators cannot see whether the Nostr service signer, the public NIP-05 record and the relay profile agree. Publication failures can also leave the result unclear.

## What Changes

- Show the service public key, its NIP-05 verification status and its relay profile status.
- Explain what publication does and show errors that distinguish signing, relay connection, rejection and an unconfirmed outcome.

## Impact

The Nostr admin page gains read-only checks and more specific publication feedback. The public NIP-05 endpoint and Circle chat authentication keep their existing behaviour.
