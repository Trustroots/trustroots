## Access and delivery

The authenticated participant and conversation ID determine which messages are visible. A profile is not required. Restrict changes to explicit history access. Keep inbox, unread, meeting and moderation rules separate. Resolve username links only against the viewer's own history. Suppress sensitive profile fields and read receipts. A blocked relationship with no visible history grants no extra identity lookup.

## Compatibility

Add an optional readOnly flag to the paged conversation and inbox entries. Keep legacy list responses and required hosting fields. Include hasConversation on blocked members for settings. Return HTTP 409 with error conversation-read-only for a send that lost permission. This leaves authentication intact. Confirm current block state on send, including staff outreach, while preserving the dedicated scam warning route.

## Read receipts and notifications

When a client acknowledges a message during a block, only update the recipient's private inbox flag. Keep the receipt on the original message unchanged so that data exports and later unblocking cannot reveal the visit. Hide the other member's read state on history and sync responses.

Only the administrator scam warning action stamps a new warning. When a recipient has blocked the sender, the immediate reminder job can include unnotified official warnings without including older personal messages in the preview or count. The existing email frequency settings still apply.

## Interfaces

Read-only views replace the composer and hosting actions with a neutral notice and Report. Reuse the report form with the verified counterpart. Keep blocked membership private, account-scoped and out of message previews in settings.
