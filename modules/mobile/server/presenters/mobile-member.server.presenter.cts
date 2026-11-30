type Identifier = { _id?: unknown; id?: unknown };

type Circle = Identifier & {
  label?: string;
  slug?: string;
  description?: string;
  count?: number;
  image?: string;
  color?: string;
};

type MemberProfile = Identifier & {
  username: string;
  displayName?: string;
  public?: unknown;
  email?: string;
  newsletter?: unknown;
  roles?: string[];
  tagline?: string;
  description?: string;
  locationLiving?: string;
  locationFrom?: string;
  languages?: unknown[];
  created?: Date | string;
  seen?: Date | string;
  replyRate?: number;
  replyTime?: string;
  avatarUploaded?: unknown;
  member?: Array<{ tribe?: Circle } | null>;
  nostrNpub?: string;
  emailTemporary?: string;
};

interface MemberSummary {
  id: string;
  username: string;
  displayName: string;
  public: boolean;
  email: string | undefined;
  newsletter: boolean;
}

interface PresentedTribe {
  id: string;
  label: string;
  slug?: string;
  description?: string;
  count?: number;
  image?: string;
  color?: string;
}

interface PresentedProfile extends Record<string, unknown> {
  id: string;
  username: string;
  displayName: string;
  tagline: string | null;
  description: string | null;
  locationLiving: string | null;
  locationFrom: string | null;
  languages: unknown[];
  created: Date | string | null;
  seen: Date | string | null;
  replyRate: number | null;
  replyTime: string | null;
  avatarUploaded: boolean;
  member: { tribe: PresentedTribe }[];
}

function identifier(user: Identifier): string {
  const value = user._id || user.id;
  return value ? String(value) : '';
}

exports.currentMember = function (user: MemberProfile): MemberSummary {
  return {
    id: identifier(user),
    username: user.username,
    displayName: user.displayName || user.username,
    public: Boolean(user.public),
    email: user.email,
    newsletter: Boolean(user.newsletter),
  };
};

function circleMembership(
  membership: { tribe?: Circle } | null,
): { tribe: PresentedTribe } | null {
  const circle = membership && membership.tribe;
  if (!circle) {
    return null;
  }
  const tribe: PresentedTribe = {
    id: identifier(circle),
    label: circle.label || 'Circle',
    ...(circle.slug != null ? { slug: circle.slug } : {}),
    ...(circle.description != null ? { description: circle.description } : {}),
    ...(circle.count != null ? { count: circle.count } : {}),
    ...(circle.image != null ? { image: circle.image } : {}),
    ...(circle.color != null ? { color: circle.color } : {}),
  };
  return { tribe };
}

function canViewAccountDetails(
  profile: MemberProfile,
  authenticatedUser: MemberProfile | null,
): boolean {
  if (!authenticatedUser) {
    return false;
  }
  const isOwner = identifier(profile) === identifier(authenticatedUser);
  // Stryker disable next-line ArrayDeclaration: a placeholder role also cannot grant admin access.
  const isAdmin = (authenticatedUser.roles || []).includes('admin');
  return isOwner || isAdmin;
}

exports.profile = function (
  profile: MemberProfile,
  authenticatedUser: MemberProfile | null,
): PresentedProfile {
  const presented: PresentedProfile = {
    id: identifier(profile),
    username: profile.username,
    displayName: profile.displayName || profile.username,
    tagline: profile.tagline || null,
    description: profile.description || null,
    locationLiving: profile.locationLiving || null,
    locationFrom: profile.locationFrom || null,
    languages: profile.languages || [],
    created: profile.created || null,
    seen: profile.seen || null,
    replyRate: profile.replyRate || null,
    replyTime: profile.replyTime || null,
    avatarUploaded: Boolean(profile.avatarUploaded),
    // Stryker disable next-line ArrayDeclaration: placeholder entries have no tribe and are filtered out, like the empty list.
    member: (profile.member || [])
      .map(circleMembership)
      .filter(
        (membership): membership is { tribe: PresentedTribe } =>
          membership !== null,
      ),
  };

  if (canViewAccountDetails(profile, authenticatedUser)) {
    presented.nostrNpub = profile.nostrNpub || null;
    presented.email = profile.email || null;
    presented.emailTemporary = profile.emailTemporary || null;
    presented.newsletter = Boolean(profile.newsletter);
  }

  return presented;
};
