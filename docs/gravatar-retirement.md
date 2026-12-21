# Gravatar retirement

Issue [#3521](https://github.com/Trustroots/trustroots/issues/3521) has two stages.
The first prevents new profile selections and preserves existing images. Once a
member switches to an upload or no photo, they cannot select Gravatar again.
Signup continues to default to no photo. Existing avatar rendering, privacy
notices and email hashes remain during this transition.

## Public fallback image during the transition

For retained Gravatars, the web client and avatar API use `trustroots.org`
for the default image unless the deployment sets `gravatarFallbackHost` in
`config/env/local.js`. For example, set `gravatarFallbackHost: 'photos.example.org'`
only after verifying that the host serves `/img/avatar.png` and every
`/img/avatar-<size>.png` from `public/img` over public HTTPS on port 443.
Use a bare DNS name. The host is visible in the web settings and is sent to
[Gravatar](https://docs.gravatar.com/sdk/images/#default-image).

The application does not infer a public host from its own domain. Localhost,
IP addresses and values containing credentials, ports or paths fall back to
`trustroots.org`. Removing the setting restores that default. Uploaded photos,
ordinary no-photo images and the missing-image check are unchanged.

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

## Decision required before changing existing images

| Approach                                 | Member communication and consent                                                                        | Inactive accounts and unavailable images                                                                    |
| ---------------------------------------- | ------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| Ask members to upload or choose no photo | Explain the phase-out and agree a defined notice period and deadline                                    | Agree a default-avatar fallback after notice; do not leave inactive accounts unresolved                     |
| One-time import into local storage       | Obtain explicit member consent before fetching and importing; explain there is no later synchronisation | No import without consent; agree default-avatar handling for missing or invalid images and inactive members |
| Default avatar after notice              | Explain that the image will be replaced, how to upload instead and the agreed deadline                  | Apply the agreed fallback consistently after the notice period                                              |

Recommended starting point: invite members to upload a photo or choose no photo,
with a default-avatar fallback after an agreed notice period. This avoids
importing an external image without consent. This is a recommendation, not an
approved migration or a scheduled deadline.

Before implementation, record the aggregate count, approved approach, owner,
notice wording and delivery channel, transition dates, treatment of inactive
accounts, unavailable-image fallback and rollback plan. Do not change existing
members’ images until these are agreed.

## Completion criteria for the second stage

- All remaining accounts have been handled using the agreed approach.
- All avatar surfaces, including email and mobile clients, use local or default
  images, without Gravatar requests or redirects.
- Remove obsolete selectors, URL generation and avatar API overrides, the
  Gravatar image asset, DNS-prefetch entries and CSP allowances.
- Audit email-hash consumers before removing fields; do not assume the field is
  exclusively used by Gravatar.
- Update the privacy policy, service table, revision history and translations
  when external usage ends, rather than claiming it has ended during transition.
- Test migration consent where applicable, inactive accounts, unavailable images,
  local uploads, defaults and absence of external requests.

The issue stays open until this second stage is agreed and completed.
