## Why

Members searching a crowded map cannot tell whom they have already messaged. The current viewed state only records opening a pin (#1084).

## What Changes

Show a grey pin when the signed-in member sent the latest message in a conversation. Restore the offer colour on the next map fetch after a reply. A later outgoing message starts the same cycle again. This uses message direction without a time threshold or a read receipt.

## Impact

The messages module supplies recipient IDs through server composition. Offers exposes only an optional flag on the viewer’s web map features. Search uses the same colour on both map renderers. No migration or new endpoint is required.
