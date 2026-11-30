const crypto = require('node:crypto') as typeof import('node:crypto');
const mongoose = require('mongoose');

const MobileSession = mongoose.model('MobileSession');

export type MobileSessionMember = {
  _id: unknown;
  roles?: string[];
  authVersion?: number;
  mfaEnabled?: boolean;
};
export type MobileSession = RevocableSession & {
  _id: unknown;
  user: MobileSessionMember | null;
  authVersion?: number;
  mfaVerified?: boolean;
};
type RevocableSession = {
  revokedAt?: Date | null;
  save: () => Promise<unknown>;
};
type Tokens = {
  accessToken: string;
  refreshToken: string;
  accessExpiresAt: Date;
  refreshExpiresAt: Date;
};
type PublicTokens = {
  accessToken: string;
  refreshToken: string;
  accessTokenExpiresAt: string;
};
type Callback<T, U = null> = (
  error: Error | null,
  value: T | null,
  extra?: U | null,
) => void;

function isActiveMember(
  user: MobileSessionMember | null | undefined,
): user is MobileSessionMember {
  return Boolean(user && user.roles && !user.roles.includes('suspended'));
}

const accessTokenLifetimeMs = 15 * 60 * 1000;
const refreshTokenLifetimeMs = 30 * 24 * 60 * 60 * 1000;

function token() {
  return crypto.randomBytes(32).toString('hex');
}

function tokenHash(value: string): string {
  return crypto.createHash('sha256').update(value).digest('hex');
}

function tokenPair(now = new Date()): Tokens {
  return {
    accessToken: token(),
    refreshToken: token(),
    accessExpiresAt: new Date(now.getTime() + accessTokenLifetimeMs),
    refreshExpiresAt: new Date(now.getTime() + refreshTokenLifetimeMs),
  };
}

function serialiseTokens(tokens: Tokens): PublicTokens {
  return {
    accessToken: tokens.accessToken,
    refreshToken: tokens.refreshToken,
    accessTokenExpiresAt: tokens.accessExpiresAt.toISOString(),
  };
}

function createSession(
  user: MobileSessionMember,
  mfaVerified: boolean,
  callback: Callback<PublicTokens>,
): void {
  const tokens = tokenPair();
  const session = new MobileSession({
    user: user._id,
    authVersion: user.authVersion ?? 0,
    mfaVerified,
    accessTokenHash: tokenHash(tokens.accessToken),
    accessExpiresAt: tokens.accessExpiresAt,
    refreshTokenHash: tokenHash(tokens.refreshToken),
    refreshExpiresAt: tokens.refreshExpiresAt,
  });

  session.save().then(
    () => callback(null, serialiseTokens(tokens)),
    (error: Error) => callback(error, null),
  );
}

function create(user: MobileSessionMember, callback: Callback<PublicTokens>) {
  return createSession(user, false, callback);
}

function createBrowserVerified(
  user: MobileSessionMember,
  mfaVerified: boolean,
  callback: Callback<PublicTokens>,
) {
  return createSession(user, mfaVerified, callback);
}

function findByAccessToken(
  accessToken: string,
  callback: Callback<MobileSession | null>,
) {
  MobileSession.findOne({
    accessTokenHash: tokenHash(accessToken),
    accessExpiresAt: { $gt: new Date() },
    revokedAt: null,
  })
    .populate('user')
    .then(
      (session: MobileSession | null) => callback(null, session),
      (error: Error) => callback(error, null),
    );
}

function rotateRefreshToken(
  refreshToken: string,
  callback: Callback<MobileSession | null, PublicTokens | null>,
) {
  const now = new Date();
  const tokens = tokenPair(now);
  const refreshTokenHash = tokenHash(refreshToken);
  const validSession = {
    refreshTokenHash,
    refreshExpiresAt: { $gt: now },
    revokedAt: null,
  };

  MobileSession.findOne(validSession)
    .populate('user')
    .then(
      function (session: MobileSession | null) {
        if (!session) {
          return (
            module.exports as MobileSessionService
          ).revokeForRefreshTokenReuse(refreshTokenHash, callback);
        }
        if (
          !isActiveMember(session.user) ||
          (session.user.mfaEnabled === true && session.mfaVerified !== true) ||
          (session.authVersion ?? 0) !== (session.user.authVersion ?? 0)
        ) {
          return callback(null, null, null);
        }

        return MobileSession.findOneAndUpdate(
          { ...validSession, _id: session._id },
          {
            $set: {
              accessTokenHash: tokenHash(tokens.accessToken),
              accessExpiresAt: tokens.accessExpiresAt,
              refreshTokenHash: tokenHash(tokens.refreshToken),
              refreshExpiresAt: tokens.refreshExpiresAt,
            },
            $addToSet: { rotatedRefreshTokenHashes: refreshTokenHash },
          },
          { new: true },
        ).then(
          (updatedSession: MobileSession | null) => {
            if (!updatedSession) {
              return (
                module.exports as MobileSessionService
              ).revokeForRefreshTokenReuse(refreshTokenHash, callback);
            }
            return callback(null, session, serialiseTokens(tokens));
          },
          (error: Error) => callback(error, null, null),
        );
      },
      (error: Error) => callback(error, null, null),
    );
}

function revokeForRefreshTokenReuse(
  refreshTokenHash: string,
  callback: Callback<null, null>,
) {
  MobileSession.findOneAndUpdate(
    {
      rotatedRefreshTokenHashes: refreshTokenHash,
      refreshExpiresAt: { $gt: new Date() },
      revokedAt: null,
    },
    { $set: { revokedAt: new Date() } },
    { new: true },
  ).then(
    () => callback(null, null, null),
    (error: Error) => callback(error, null, null),
  );
}

function revoke(
  session: RevocableSession,
  callback: (error: Error | null) => void,
) {
  session.revokedAt = new Date();
  session.save().then(
    () => callback(null),
    (error: Error) => callback(error),
  );
}

const mobileSession = {
  create,
  createBrowserVerified,
  findByAccessToken,
  rotateRefreshToken,
  revokeForRefreshTokenReuse,
  revoke,
  accessTokenLifetimeMs,
  refreshTokenLifetimeMs,
};

module.exports = mobileSession;

export type MobileSessionService = typeof mobileSession;
