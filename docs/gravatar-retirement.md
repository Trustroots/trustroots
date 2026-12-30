# Gravatar retirement

Issue [#3521](https://github.com/Trustroots/trustroots/issues/3521) has two stages.
The first prevents new profile selections and preserves existing images. Once a
member switches to an upload or no photo, they cannot select Gravatar again.
Signup continues to default to no photo. Email hashes are still used during this transition.

The shared page header no longer prefetches Gravatar DNS. Web and mobile
clients request photos from Trustroots. On first authorised access the server
requests a 1024-pixel image using the member’s email hash. Gravatar sees the
server’s address and the hash. Trustroots generates the normal local photo
sizes, then automatically changes the source to local if the selection, hash
and upload version still match. Any authorised viewer, including an admin,
can trigger this one-time import. The normal versioned upload URLs apply.
The photo has no expiry and later Gravatar changes do not sync. Choosing no
photo, replacing the import or deleting the account removes the imported
files. A failed import shows the local default without changing the selection.

## Aggregate account count

Administrators can open `/admin/gravatar` for the current selected-source count
and a paginated member list linking to existing admin profiles. Gravatar was the
default for older accounts, so this count includes accounts without an image.
**Check Gravatar photos** measures availability without changing accounts.
**Switch missing Gravatars to no photo** runs a paced scan and updates accounts
only when Gravatar returns a 404 with its default image disabled. The report API
returns no email addresses or hashes.

Successful profile views also queue a background check for accounts still using
Gravatar. Both paths verify the account's avatar source, email hash and uploaded
avatar version before switching to no photo. Failed or inconclusive requests
leave the setting in place.

For an aggregate-only measurement, an authorised production operator can run this read-only query against the
production database. Record only aggregate counts and the UTC measurement date;
do not export account identifiers, email addresses or hashes.

```javascript
db.users.aggregate([
  { $match: { avatarSource: 'gravatar' } },
  { $group: { _id: null, accounts: { $sum: 1 } } },
  { $project: { _id: 0, accounts: 1 } },
]);
```

An empty result means zero affected accounts. No production count has been
measured as part of this change. The count is a prerequisite for choosing the
retirement approach; test or development database counts are not a substitute.

## Before deployment

This implementation automatically imports existing photos without a separate
member prompt. That differs from the explicit consent proposed in #3521.
Review the change and agree on member communication, the privacy notice,
inactive accounts, rollout and rollback before deploying. An import changes
the selected source permanently. Reverting the code leaves those local photos
in place.

## Completion criteria for the second stage

- All remaining accounts have been handled using the agreed approach.
- All avatar surfaces, including email and mobile clients, use local or default
  images, without Gravatar requests or redirects.
- Remove obsolete selectors, URL generation and avatar API overrides, the
  Gravatar image asset and CSP allowances.
- Audit email-hash consumers before removing fields; do not assume the field is
  exclusively used by Gravatar.
- Update the privacy policy, service table, revision history and translations
  when external usage ends, rather than claiming it has ended during transition.
- Test migration consent where applicable, inactive accounts, unavailable images,
  local uploads, defaults and absence of external requests.

The issue stays open until this second stage is agreed and completed.
