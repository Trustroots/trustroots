import { pathToFileURL } from 'node:url';
import createMasquerading from '../services/masquerading.server.service.mjs';
import passport from 'passport';
import type { Request, Response, NextFunction } from 'express';
import mongoose from 'mongoose';
import path from 'path';
import config from './../../../../config/config.mts';
import usersSuspended from './../controllers/users.suspended.server.controller.mts';
import requireMfaForAccountAccess from './../middleware/mfa-session.server.middleware.mts';
import type {
  UserServerDocument,
  UserServerModel,
  UserServerRecord,
} from '../models/user.server.types.mts';
import { checkMemberSession } from '../services/member-session.server.service.mts';
/**
 * Module dependencies.
 */

interface SessionCandidate {
  id?: unknown;
  authVersion?: unknown;
  mfaVerified?: unknown;
}
interface UsersApplication {
  use(...handlers: ((...arguments_: never[]) => unknown)[]): unknown;
}

const User = mongoose.model<UserServerRecord, UserServerModel>('User');

async function findSessionUser(id: string): Promise<UserServerDocument | null> {
  const findOne = User.findOne as unknown as (
    query: { _id: string },
    projection: string,
  ) => PromiseLike<UserServerDocument | null>;
  return await findOne.call(User, { _id: id }, '-salt -password');
}

export type WriteMemberViewAudit = (
  event: {
    user: mongoose.Types.ObjectId;
    ipHash?: string;
    route: string;
    body: Record<string, unknown>;
  },
  expiryId?: string,
) => Promise<unknown>;
export default async function (
  app: UsersApplication,
  _db: unknown,
  writeAudit: WriteMemberViewAudit,
): Promise<void> {
  // Serialize sessions
  passport.serializeUser<UserServerDocument>(function (user, done) {
    done(null, {
      id: user.id,
      authVersion: user.authVersion || 0,
      authenticatedAt: Date.now(),
      mfaVerified:
        user.$locals?.mfaVerified === true && user.mfaEnabled === true,
    });
  });

  // Deserialize sessions
  passport.deserializeUser<unknown, UserServerDocument>(
    function (session, done) {
      const sessionData = session as SessionCandidate | null | undefined;
      if (
        !session ||
        typeof session !== 'object' ||
        !sessionData!.id ||
        !Number.isInteger(sessionData!.authVersion)
      ) {
        return done(null, false);
      }

      findSessionUser(sessionData!.id as string).then(
        function (user) {
          if (!user) {
            return done(null, user);
          }
          if ((user.authVersion || 0) !== sessionData!.authVersion) {
            return done(null, false);
          }
          // MFA verification is a session fact. Never infer it from the account
          // record or from a password/email recovery login path.
          user.$locals = user.$locals || {};
          user.$locals.mfaVerified =
            user.mfaEnabled === true && sessionData!.mfaVerified === true;
          return done(null, user);
        },
        function (err) {
          done(err, false);
        },
      );
    },
  );

  // Initialize strategies
  for (const strategy of config.utils.getGlobbedPaths(
    path.join(import.meta.dirname, './strategies/**/*.mts'),
  )) {
    const { default: configure } = await import(
      pathToFileURL(path.resolve(strategy)).href
    );
    configure(config);
  }

  // Add passport's middleware
  app.use(passport.initialize());
  const browserPassportSession = passport.session();
  app.use(function browserPassportSessionOnly(
    req: Request,
    res: Response,
    next: NextFunction,
  ) {
    if (/^\/api\/mobile\/v0(?:\/|$)/.test(req.path)) {
      return next();
    }
    return browserPassportSession(req, res, next);
  });

  // Handle logging out suspended users
  app.use(usersSuspended.invalidateSuspendedSessions);
  app.use(checkMemberSession);
  app.use(requireMfaForAccountAccess);
  createMasquerading(writeAudit).register(app);
}
