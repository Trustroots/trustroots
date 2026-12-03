# Let modules provide member export and removal

## Why

The users module assembles a member's data export and removes an account by
calling into other modules through three wide contracts
(`user-account`, `user-contacts` and `user-messaging`) and a set of
callbacks wired up in `layers/server/member-services.mts`. Every module that
holds member data adds fields there, and the users controllers know how each
module stores and shapes its records.

## What changes

- `modules/core/server/server-module.mts` adds `MemberDataProvider`: an
  optional `export` (a section name and a `read(userId)` promise) and an
  optional `removal` (`remove(member)`, optionally `bestEffort`). A module
  definition can set `memberData`.
- Contacts, offers, messages, experiences and tribes provide their own export
  sections and removal steps. The registry collects them and passes them to
  modules as `memberData`.
- The export controller reads every provided section; the account removal runs
  best-effort steps first, then required ones. The three contracts and the
  callbacks `contacts.removeAllByUserId`, `offers.removeAllByUserId`,
  `messages.markAllMessagesToUserNotified` and `tribes.updateCount` are removed;
  the circle count update returns a promise.
- The circle membership routes `/api/users/memberships/:tribeId` move to the
  tribes module with the same URL and policy.

## Scope

The export file is byte-identical (pinned by a stored-record snapshot). Account
removal now removes contacts before offers, and a failure to update circle
counts is logged once instead of once per membership. The links between
modules in `tooling/baselines/module-graph.json` are unchanged.
