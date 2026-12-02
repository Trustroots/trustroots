# Support team

Administrators can add or remove **Support team** on a member record. The role
provides the support inbox at `/admin/support`, member search and account details,
internal member notes, acquisition stories, location corrections and the staff
member's own blocker list. Support team members can also suspend or shadowban
ordinary members, undo those actions, and browse the moderation audit log.
Role changes, bulk exports and unrestricted private conversations are outside
the role's permissions.

Requests use the new, open, pending, hold, solved and closed statuses. Replies
appear in the shared thread and are sent through the configured support mailbox.
Signed-in member reports link the reporter and reported member using
server-verified IDs. Support can then read their entire conversation and all
experiences between them, including hidden messages and unpublished feedback.
Reading does not mark messages read or publish experiences. Access is audited and
remains available after resolution.

## Using the inbox

The inbox starts with **Unresolved** requests: New, Open, Pending and On hold.
Choose an individual status or All, combine it with a category and search, and
copy the address to share the same selection with another support member.
Search includes the original request, replies, requester details and request or
linked Zendesk ticket IDs. Counts beside statuses respect search and category;
the overall total includes every request.

A request with an explicitly stored Open status is **Open**. A legacy request
with no stored status is **Unconfirmed**, not Open; the inbox counts and filters
it separately. **Unresolved** includes Unconfirmed requests as well as New,
Open, Pending and On hold.

| Status      | Meaning                                |
| ----------- | -------------------------------------- |
| New         | A newly received request               |
| Unconfirmed | No stored status was recorded          |
| Open        | Needs a support response               |
| Pending     | Waiting for the requester              |
| On hold     | Waiting for another dependency         |
| Solved      | Support considers the request resolved |
| Closed      | Archived as complete                   |

Replies use the shared Trustroots Support identity and remain visible to the
whole support team. SMTP acceptance normally moves a request to Pending;
acceptance does not prove final delivery. Any new requester reply reopens the
request, including a Closed request. Later manual changes and newer activity
take precedence over an earlier outgoing reply.

Delivery labels distinguish queued, accepted, failed and uncertain messages.
An uncertain outcome may already have reached the requester: check Zoho before
explicitly retrying it. Captured messages on test deployments were not sent.
Attachments are listed as notices; open Zoho to access the actual files.
Quoted correspondence is collapsed and can be expanded to read the stored text.
Oversized email notices also direct staff to the intact message in Zoho.

Replies to ordinary member-message notifications are outside this inbox's scope.
For mailbox setup and the production cutover, see
[support mail across environments](operations/support-mail-environments.md).

## Reviewing Experience edit and removal requests

If a report concerns an Experience that contains private details or other
problematic content, use its profile link and the usernames to identify the
record. Keep the reported details in the support thread.

1. In **Experience changes** (`/admin/experience-changes`), search by member
   username and find the specific Experience. Copy a link for the author or
   profile owner, then send it privately to that member. The link expires
   after seven days and requires the matching account.
2. The author can propose an edit or request removal. The profile owner can
   request removal. The Experience stays visible according to its existing
   publication state while a request is pending.
3. Review the request in **Pending requests**. A support member who issued the
   link needs another eligible support member or an administrator to approve
   it. Refer Experiences involving a support member's own profile to another
   reviewer.
4. Approval applies the proposed edit or removes the Experience from profile
   lists, counts and individual Experience views. If material needs urgent
   attention while a request is pending or before a link can be used, escalate
   it to an administrator through the support team.

## Support inbox migration

Run the inbox migration in dry-run mode and review its counts before applying.
For historical requests without a category, the migration assigns
`reportMember` when a stored reported-member value exists and `other` otherwise.

```sh
pnpm support:migrate-inbox
pnpm support:migrate-inbox --apply
```

## External connections

Admin and support member pages show current external profile links and their
history. The **External connection search** staff page searches by network and a complete
identifier or recognised profile URL, including identifiers that a member has
replaced or removed. Results distinguish current connections from previous ones.
The same panel and search also include email addresses; an email change enters
history only when the new address is confirmed. Earlier addresses that were
replaced before this feature was deployed cannot be recovered by the backfill.
An identifier match is not proof that two accounts belong to the same person;
external usernames may be reassigned.

History covers hospitality networks, Nostr and legacy Facebook, Twitter and
GitHub profile identifiers. Initial snapshots have an unknown original date;
links removed before tracking began cannot be recovered. History is available
only to administrators and support-team members and is deleted with the account.
Provider credentials are never copied into history.

### Deployment and backfill

Deploy the application changes before initialising existing accounts. With the
target environment's database configuration, run:

```sh
NODE_ENV=production pnpm run ensure-indexes User
NODE_ENV=production node bin/db-maintenance/backfill-connection-history.mts
```

The backfill processes accounts through a cursor and conditionally writes each
initial snapshot. It can be rerun after interruption; concurrent member edits
are retained. Exact search is complete for existing accounts once the backfill
finishes. New accounts and edited connections are tracked immediately. The
`user_connection_search_keys` index supports exact lookup without making external
identifiers unique across members.

## Historical reports

Signed-out and ambiguous reports remain visible but do not unlock private content.
Historical usernames may have changed owners, so do not link reports by matching
them against today's usernames.

An administrator may prepare a JSON array of verified mappings:

```json
[
  {
    "requestId": "111111111111111111111111",
    "reportedUserId": "222222222222222222222222",
    "evidence": "Immutable member ID verified in archived support correspondence."
  }
]
```

Run the maintenance tool with the verifying administrator's member ID. It defaults
to a dry run; add `--apply` to store and audit the links:

```sh
NODE_ENV=production node bin/db-maintenance/link-support-reports.mts mappings.json ADMIN_MEMBER_ID
NODE_ENV=production node bin/db-maintenance/link-support-reports.mts mappings.json ADMIN_MEMBER_ID --apply
```

The tool refuses signed-out reports, missing members, self-pairs, targets created
after the report and attempts to replace an existing link with another member.
Evidence must establish historical identity; a current username match is insufficient.
