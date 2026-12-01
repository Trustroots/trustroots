import mongoose from 'mongoose';
import { decode } from 'nostr-tools/nip19';
import type { UserServerRecord } from '../models/user.server.types.mts';
import { isLegacyUsernameLookupValid } from './authentication.server.service.mts';

const hiddenRoles = ['suspended', 'shadowban'];
const publicNip05MemberFilter = {
  public: true,
  email: { $exists: true, $nin: ['', null] },
  roles: { $nin: hiddenRoles },
};

export function getPublicNip05Address(
  member: Pick<UserServerRecord, 'public' | 'email' | 'roles' | 'username'>,
  npub: string | undefined,
): string | undefined {
  if (
    !npub ||
    !member.public ||
    !member.email ||
    hiddenRoles.some(role => member.roles.includes(role)) ||
    !isLegacyUsernameLookupValid(member.username)
  ) {
    return undefined;
  }

  try {
    const key = decode(npub);
    if (key.type === 'npub' && key.data.length === 64) {
      return `${member.username}@trustroots.org`;
    }
  } catch {
    // The lookup endpoint also skips malformed stored keys.
  }
  return undefined;
}

export async function findNostrUsersByNpubs(npubs: string[]) {
  const User = mongoose.model<UserServerRecord>('User');
  return User.find({ nostrNpub: { $in: npubs } });
}

export async function findPublicNip05User(username: string) {
  const User = mongoose.model<UserServerRecord>('User');
  return User.findOne({ ...publicNip05MemberFilter, username });
}

export async function findPublicNip05Usernames(
  npubs: string[],
): Promise<Map<string, string>> {
  const User = mongoose.model<UserServerRecord>('User');
  const members = await User.find({
    ...publicNip05MemberFilter,
    nostrNpub: { $in: [...new Set(npubs)] },
  })
    .select('nostrNpub username')
    .lean<{ nostrNpub: string; username: string }[]>();
  return new Map(members.map(member => [member.nostrNpub, member.username]));
}
