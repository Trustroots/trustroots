import type {
  MobileSession,
  MobileSessionMember,
  MobileSessionService,
} from '../services/mobile-session.server.service.cts';
import type {
  UserServerModel,
  UserServerRecord,
} from '../../../users/server/models/user.server.types.mts';

type Response = {
  set(name: string, value: string): Response;
  status(code: number): Response;
  send(body?: object): unknown;
  json(body: object): unknown;
};
type Next = (error?: unknown) => void;
type AuthRequest = {
  get(name: string): string | undefined;
  mobileSession?: MobileSession;
  mobileUser?: MobileSessionMember;
  user?: MobileSessionMember;
};
type BodyRequest = {
  body: {
    username?: unknown;
    nativeMfaPlatform?: unknown;
    password?: unknown;
    refreshToken?: unknown;
    messageIds?: unknown;
  };
};
type MemberRequest = {
  mobileUser: MobileSessionMember;
  user?: MobileSessionMember;
};
type LoadProfileRequest = MemberRequest & {
  params: { profileUsername: string };
};
type ProfileController =
  typeof import('../../../users/server/controllers/users.profile.server.controller.mts').default;
type ReadReplyStats = Parameters<ProfileController['userByUsername']>[0];

const mongoose = require('mongoose') as typeof import('mongoose');
const mobileMember =
  require('../presenters/mobile-member.server.presenter.cts') as {
    currentMember(user: MobileSessionMember): unknown;
    profile(profile: unknown, user: MobileSessionMember): unknown;
  };
const mobileSession: MobileSessionService = require('../services/mobile-session.server.service.cts');
const userProfile =
  require('../../../users/server/controllers/users.profile.server.controller.mts')
    .default as {
    userByUsername(
      readReplyStats: ReadReplyStats,
      req: LoadProfileRequest,
      res: Response,
      next: Next,
      username: string,
    ): unknown;
  };
const passwordHashing = (
  require('../../../users/server/services/password-hashing.server.service.mts') as typeof import('../../../users/server/services/password-hashing.server.service.mts')
).default;
const lastSeen =
  require('../../../users/server/controllers/users.lastseen.server.controller.mts')
    .default as (req: AuthRequest, res: Response, next: Next) => unknown;

function isActiveMember(
  user: MobileSessionMember | null | undefined,
): user is MobileSessionMember {
  return Boolean(user && user.roles && !user.roles.includes('suspended'));
}

const mobileMfa: import('./mobile-mfa.server.controller.cts').MobileMfaController = require('./mobile-mfa.server.controller.cts');

const User = mongoose.model<UserServerRecord, UserServerModel>('User');
const tokenPattern = /^[a-f0-9]{64}$/;

function opaqueToken(value: unknown) {
  const token = String(value || '');
  return tokenPattern.test(token) ? token : null;
}

function bearerToken(req: Pick<AuthRequest, 'get'>) {
  const authorization = req.get('Authorization') || '';
  const match = authorization.match(/^Bearer ([a-f0-9]{64})$/i);
  return match ? match[1].toLowerCase() : null;
}

function unauthorised(res: Response) {
  return noStore(res).status(401).send({
    code: 'authentication_required',
    message: 'Mobile authentication is required.',
  });
}

function noStore(res: Response) {
  return res.set('Cache-Control', 'no-store').set('Pragma', 'no-cache');
}

function buildVersion(startedAt: string | number | Date) {
  const timestamp = new Date(startedAt).toISOString();
  const date = timestamp.slice(0, 10).replace(/-/g, '');
  const time = timestamp.slice(11, 16).replace(':', '');
  return `v0.1-${date}-${time}`;
}

function status(
  req: { app: { locals: { appSettings: { time: string | number | Date } } } },
  res: Response,
) {
  const appSettings = req.app.locals.appSettings;
  return noStore(res).json({
    contractVersion: 'v0',
    buildVersion: buildVersion(appSettings.time),
    startedAt: appSettings.time,
  });
}

function authenticate(req: AuthRequest, res: Response, next: Next) {
  const accessToken = bearerToken(req);
  if (!accessToken) {
    return unauthorised(res);
  }

  mobileSession.findByAccessToken(accessToken, function (err, session) {
    if (err) {
      return next(err);
    }
    if (
      !session ||
      !isActiveMember(session.user) ||
      (session.user.mfaEnabled === true && session.mfaVerified !== true) ||
      (session.authVersion ?? 0) !== (session.user.authVersion ?? 0)
    ) {
      return unauthorised(res);
    }

    req.mobileSession = session;
    req.mobileUser = session.user;
    // Mobile resource controllers share established member-domain logic that
    // expects `req.user`. This assignment is confined to the bearer-only
    // mobile route tree; it never creates a browser session.
    req.user = session.user;
    return lastSeen(req, res, next);
  });
}

function prepareResource(_req: unknown, res: Response, next: Next) {
  noStore(res);
  return next();
}

function validateMessageIds(req: BodyRequest, res: Response, next: Next) {
  const messageIds = req.body.messageIds;
  if (
    !Array.isArray(messageIds) ||
    messageIds.length === 0 ||
    messageIds.length > 100 ||
    !messageIds.every(
      id => typeof id === 'string' && /^[a-f0-9]{24}$/i.test(id),
    )
  ) {
    return res
      .status(400)
      .json({ message: 'Provide between 1 and 100 valid message IDs.' });
  }
  return next();
}

async function signin(req: BodyRequest, res: Response, next: Next) {
  const username = String(req.body.username || '')
    .trim()
    .toLowerCase();
  const password = String(req.body.password || '');

  if (
    !username ||
    username.length > 254 ||
    !password ||
    password.length > 1024
  ) {
    try {
      await passwordHashing.verifyPassword(
        password.length > 1024 ? '' : password,
        null,
        null,
      );
      return unauthorised(res);
    } catch (error) {
      return next(error);
    }
  }

  try {
    const user = await User.findOne({
      $or: [{ username }, { email: username }],
    });
    if (!user || !isActiveMember(user)) {
      await passwordHashing.verifyPassword(password, null, null);
      return unauthorised(res);
    }
    if (!(await user.authenticate(password))) {
      return unauthorised(res);
    }
    if (user.mfaEnabled === true) {
      const platform = req.body.nativeMfaPlatform;
      if (platform === 'android' || platform === 'ios') {
        return noStore(res)
          .status(409)
          .json(await mobileMfa.start(platform, user));
      }
      return noStore(res).status(403).json({
        code: 'web_sign_in_required',
        message:
          'Sign in on the Trustroots website to complete two-factor authentication.',
      });
    }
    return mobileSession.create(user, function (sessionErr, tokens) {
      if (sessionErr) return next(sessionErr);
      return noStore(res).json({
        ...tokens,
        member: mobileMember.currentMember(user),
      });
    });
  } catch (error) {
    return next(error);
  }
}

function refresh(req: BodyRequest, res: Response, next: Next) {
  const refreshToken = opaqueToken(req.body.refreshToken);
  if (!refreshToken) {
    return unauthorised(res);
  }

  mobileSession.rotateRefreshToken(
    refreshToken,
    function (err, session, tokens) {
      if (err) {
        return next(err);
      }
      if (
        !session ||
        !isActiveMember(session.user) ||
        (session.authVersion ?? 0) !== (session.user.authVersion ?? 0)
      ) {
        return unauthorised(res);
      }
      return noStore(res).json({
        ...tokens,
        member: mobileMember.currentMember(session.user),
      });
    },
  );
}

function signout(
  req: { mobileSession: Parameters<MobileSessionService['revoke']>[0] },
  res: Response,
  next: Next,
) {
  mobileSession.revoke(req.mobileSession, function (err) {
    if (err) {
      return next(err);
    }
    return noStore(res).status(204).send();
  });
}

function me(req: MemberRequest, res: Response) {
  return noStore(res).json({
    member: mobileMember.currentMember(req.mobileUser),
  });
}

function loadProfile(
  readReplyStats: ReadReplyStats,
  req: LoadProfileRequest,
  res: Response,
  next: Next,
) {
  req.user = req.mobileUser;
  return userProfile.userByUsername(
    readReplyStats,
    req,
    res,
    next,
    req.params.profileUsername,
  );
}

function profile(req: MemberRequest & { profile: unknown }, res: Response) {
  return noStore(res).json({
    profile: mobileMember.profile(req.profile, req.mobileUser),
  });
}

const mobileAuthentication = {
  status,
  authenticate,
  prepareResource,
  validateMessageIds,
  signin,
  refresh,
  signout,
  me,
  loadProfile,
  profile,
  tokenPattern,
  buildVersion,
};

module.exports = mobileAuthentication;

export type MobileAuthenticationController = typeof mobileAuthentication;
