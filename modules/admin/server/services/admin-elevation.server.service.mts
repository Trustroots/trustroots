import type { NextFunction } from 'express';
import mongoose from 'mongoose';
import {
  verifyAdminConfirmation,
  type PasskeyRequest,
} from '../../../users/server/services/passkey.server.service.mts';
import config from '../../../../config/config.mts';
import type {
  UserServerModel,
  UserServerRecord,
} from '../../../users/server/models/user.server.types.mts';

interface ElevationSession {
  adminElevatedAt?: number;
  browserSigninAt?: number;
}

interface ElevationResponse {
  json(body: object): unknown;
  status(code: number): Pick<ElevationResponse, 'json'>;
}

interface ElevationPasswordRequest {
  body?: { password?: unknown };
  user: { _id: mongoose.Types.ObjectId | string; authVersion?: number };
}

export const ADMIN_ELEVATION_REQUIRED = 'ADMIN_ELEVATION_REQUIRED';

export function elevationLifetimeMs() {
  return (
    config.adminElevation?.lifetimeMs ??
    // Default: half an hour of elevated admin access after confirmation.
    30 * 60 * 1000
  );
}

export function isAdminElevated(
  session: ElevationSession | null | undefined,
  now = Date.now(),
  mfaVerified = false,
) {
  const cutoff = now - elevationLifetimeMs();
  const withinWindow = (timestamp: number | undefined) =>
    // Stryker disable next-line ConditionalExpression: undefined is never greater than the cutoff, so the type check only narrows for TypeScript
    typeof timestamp === 'number' && timestamp > cutoff && timestamp <= now;
  return (
    withinWindow(session?.adminElevatedAt) ||
    (mfaVerified && withinWindow(session?.browserSigninAt))
  );
}

export function requireAdminElevation(
  req: {
    session?: ElevationSession;
    user?: { mfaEnabled?: boolean; $locals?: { mfaVerified?: boolean } };
  },
  res: ElevationResponse & {
    set(name: string, value: string): unknown;
    vary(name: string): unknown;
  },
  next: NextFunction,
) {
  res.set('Cache-Control', 'no-store');
  res.vary('Cookie');
  const mfaVerified =
    req.user?.mfaEnabled === true && req.user.$locals?.mfaVerified === true;
  if (isAdminElevated(req.session, Date.now(), mfaVerified)) {
    return next();
  }
  return res.status(403).json({
    code: ADMIN_ELEVATION_REQUIRED,
    message: 'Confirm admin access to continue with admin tools.',
    passkeySupported:
      mfaVerified &&
      Boolean(config.passkeys.rpId && config.passkeys.origins.length),
  });
}

export async function confirmAdminPassword(
  req: ElevationPasswordRequest,
  res: ElevationResponse,
  next: NextFunction,
) {
  try {
    if (
      typeof req.body?.password !== 'string' ||
      !req.body.password ||
      req.body.password.length > 1024
    ) {
      return res.status(400).json({ message: 'Enter your current password.' });
    }
    const user = await mongoose
      .model<UserServerRecord, UserServerModel>('User')
      .findById(req.user._id);
    if (!user || !(await user.authenticate(req.body.password))) {
      return res
        .status(400)
        .json({ message: 'Current password is incorrect.' });
    }
    if ((user.authVersion || 0) !== (req.user.authVersion || 0)) {
      return res.status(403).json({ message: 'Sign in again.' });
    }
    return next();
  } catch (error) {
    return next(error);
  }
}

export async function confirmAdminPasskey(
  req: PasskeyRequest,
  res: ElevationResponse & {
    set(name: string, value: string): unknown;
    vary(name: string): unknown;
  },
  next: NextFunction,
) {
  res.set('Cache-Control', 'no-store');
  res.vary('Cookie');
  try {
    await verifyAdminConfirmation(req);
    return next();
  } catch (error) {
    const failure = error as Error & { status?: number };
    return res.status(failure.status || 400).json({
      message: failure.status
        ? failure.message
        : 'Passkey request was not accepted. Try again.',
    });
  }
}

export function elevateAdminSession(
  req: { session: ElevationSession },
  res: ElevationResponse,
) {
  const now = Date.now();
  req.session.adminElevatedAt = now;
  return res.status(200).json({
    elevatedUntil: new Date(now + elevationLifetimeMs()).toISOString(),
  });
}
