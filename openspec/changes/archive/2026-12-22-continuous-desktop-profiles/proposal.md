## Why

Members can read a whole profile by scrolling on mobile. On desktop they have
to switch tabs, and Hosting is repeated in About. Make the profile readable
in one pass while keeping availability visible above a long biography.

## What Changes

- Keep the desktop sidebar and use sticky links for About, Hosting, Contacts
  and Experiences. Show the hosting status beside the name when permitted.
- Preview twelve contacts and expand the matching list in place.
- Load Experiences on approach or direct navigation. Retain individual entry
  links, visibility rules and the separate writing form.

## Capabilities

### Modified Capabilities

- `member-profiles`: Change desktop reading and section navigation.

## Impact

The web profile, offers, contacts and experiences components and their tests
change. No API, migration, permission, native app or mobile layout change is
required.
