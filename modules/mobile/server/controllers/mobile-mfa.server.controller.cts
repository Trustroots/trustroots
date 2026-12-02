import type { Request, Response } from 'express';
import type {
  MobileSessionMember,
  MobileSessionService,
} from '../services/mobile-session.server.service.cts';
import type {
  UserServerModel,
  UserServerRecord,
} from '../../../users/server/models/user.server.types.mts';

const { createHash, randomBytes } =
  require('node:crypto') as typeof import('node:crypto');
const mongoose = require('mongoose') as typeof import('mongoose');
const config = (
  require('../../../../config/config.mts') as typeof import('../../../../config/config.mts')
).default;
const assetLinks =
  require('../../../../public/.well-known/assetlinks.json') as {
    target: { sha256_cert_fingerprints: string[] };
  }[];
const { recordActivity } =
  require('../../../users/server/services/account-activity.server.service.mts') as typeof import('../../../users/server/services/account-activity.server.service.mts');
const { consume } =
  require('../../../core/server/services/targeted-request-limits.server.service.mts') as typeof import('../../../core/server/services/targeted-request-limits.server.service.mts');
const mfa = (
  require('../../../users/server/services/mfa.server.service.mts') as typeof import('../../../users/server/services/mfa.server.service.mts')
).default;
const passkeys =
  require('../../../users/server/services/passkey.server.service.mts') as typeof import('../../../users/server/services/passkey.server.service.mts');
const mobileSession: MobileSessionService = require('../services/mobile-session.server.service.cts');
const mobileMember = require('../presenters/mobile-member.server.presenter.cts');

type Platform = 'android' | 'ios';
type ChallengeRecord = {
  _id: string;
  user: import('mongoose').Types.ObjectId;
  authVersion: number;
  platform: Platform;
  attempts: number;
  expiresAt: Date;
};

const Challenge = mongoose.model<ChallengeRecord>('MobileMfaChallenge');
const User = mongoose.model<UserServerRecord, UserServerModel>('User');
const maxAttempts = 6;
const lifetimeMs = 5 * 60 * 1000;
const androidOrigins = assetLinks[0].target.sha256_cert_fingerprints.map(
  hex =>
    'android:apk-key-hash:' +
    Buffer.from(hex.replaceAll(':', ''), 'hex').toString('base64url'),
);

function platformOrigins(platform: Platform): string[] {
  const { rpId, origins } = config.passkeys;
  if (!rpId || !origins.length) return [];
  return platform === 'android' ? androidOrigins : ['https://' + rpId];
}

async function start(platform: Platform, user: MobileSessionMember) {
  const challenge = randomBytes(32).toString('hex');
  await Challenge.create({
    _id: hash(challenge),
    platform,
    user: String(user._id),
    authVersion: user.authVersion ?? 0,
    expiresAt: new Date(Date.now() + lifetimeMs),
  });
  const passkeyAvailable =
    platformOrigins(platform).length > 0 &&
    Boolean(await mongoose.model('MemberPasskey').exists({ user: user._id }));
  return {
    code: 'native_mfa_required',
    message: 'Verify your second factor to sign in.',
    challenge,
    passkeyAvailable,
  };
}

function hash(challenge: string) {
  return createHash('sha256').update(challenge).digest('hex');
}

function expired(res: Response) {
  return res.status(401).json({
    code: 'mfa_challenge_expired',
    message: 'This sign-in attempt has expired. Enter your password again.',
  });
}

function rejected(res: Response, passkey: boolean) {
  return res.status(422).json({
    code: 'mfa_verification_rejected',
    message: passkey
      ? 'Could not verify the passkey. Try again or use a code.'
      : 'Enter a valid authenticator or unused recovery code.',
  });
}

async function stage(req: Request, consumeAttempt: boolean) {
  const nonce: unknown = req.body?.challenge;
  if (typeof nonce !== 'string' || !/^[a-f0-9]{64}$/.test(nonce)) return null;
  const filter = {
    _id: hash(nonce),
    expiresAt: { $gt: new Date() },
    attempts: { $lt: maxAttempts },
  };
  const challenge = consumeAttempt
    ? await Challenge.findOneAndUpdate(filter, { $inc: { attempts: 1 } })
    : await Challenge.findOne(filter);
  if (!challenge) return null;
  const user = await User.findOne({
    _id: challenge.user,
    authVersion: challenge.authVersion,
    mfaEnabled: true,
    roles: { $nin: ['suspended'] },
  });
  return user && mfa.isPrivileged(user) ? { challenge, user } : null;
}

async function options(req: Request, res: Response) {
  res.set('Cache-Control', 'no-store');
  const pending = await stage(req, false);
  if (!pending) return expired(res);
  if (!platformOrigins(pending.challenge.platform).length)
    return rejected(res, true);
  try {
    return res.json(
      await passkeys.mobileAuthenticationOptions(
        pending.challenge.id,
        pending.user,
      ),
    );
  } catch (error) {
    if (error instanceof Error && 'status' in error && error.status === 400) {
      return rejected(res, true);
    }
    throw error;
  }
}

async function verify(req: Request, res: Response) {
  res.set('Cache-Control', 'no-store');
  const pending = await stage(req, true);
  if (!pending) return expired(res);
  const { challenge, user } = pending;
  const policy = config.targetedRequestLimits.mfaVerify;
  if (
    policy.identityLimit > 0 &&
    !('enabled' in policy && policy.enabled === false)
  ) {
    const limit = await consume({
      operation: 'mfaVerify',
      dimensions: [
        { name: 'member', value: user.id, limit: policy.identityLimit },
      ],
      windowMs: policy.windowMs,
    });
    if (!limit.allowed) {
      return res
        .set('Retry-After', String(limit.retryAfterSeconds))
        .status(429)
        .json({
          code: 'rate_limited',
          message: 'Too many verification attempts. Please try again later.',
        });
    }
  }
  const isPasskey = req.body.method === 'passkey';
  let verified: MobileSessionMember | null = null;
  if (isPasskey) {
    const origins = platformOrigins(challenge.platform);
    if (!origins.length) return rejected(res, true);
    try {
      verified = await passkeys.verifyMobileAuthentication(
        challenge.id,
        user,
        req.body,
        origins,
      );
    } catch (error) {
      if (
        !(error instanceof Error) ||
        !('status' in error) ||
        Number(error.status) >= 500
      )
        throw error;
    }
  } else if (req.body.method === 'code') {
    const result = await mfa.verifyAndConsume(
      user._id,
      req.body.code,
      Date.now(),
      challenge.authVersion,
    );
    if (result?.recovery)
      await recordActivity({
        userId: result.user._id,
        eventType: 'recovery_code_used',
      });
    verified = result?.user ?? null;
  }
  if (!verified || !mfa.isPrivileged(verified)) return rejected(res, isPasskey);

  const consumed = await Challenge.findOneAndDelete({
    _id: challenge.id,
    expiresAt: { $gt: new Date() },
  });
  if (!consumed) return expired(res);
  return new Promise<void>((resolve, reject) => {
    mobileSession.createVerified(verified, true, (error, tokens) => {
      if (error) return reject(error);
      res.json({ ...tokens, member: mobileMember.currentMember(verified) });
      return resolve();
    });
  });
}

module.exports = { start, options, verify };
export type MobileMfaController = {
  start: typeof start;
  options: typeof options;
  verify: typeof verify;
};
