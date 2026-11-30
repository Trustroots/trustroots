import mongoose from 'mongoose';
import errorService from '../../../core/server/services/error.server.service.mts';
import profileHandler from './users.profile.server.controller.mts';
import mfaService, {
  assertMfaConfigured,
  MfaConfigurationError,
  mfaConfigurationMessage,
} from '../services/mfa.server.service.mts';
import { recordActivity } from '../services/account-activity.server.service.mts';

const User = mongoose.model('User');

type MfaMember = {
  _id: unknown;
  username: string;
  roles?: string[];
  mfaEnabled?: boolean;
  mfaRecoveryCodeHashes?: string[];
  authenticate(password: string): Promise<boolean>;
  $locals: { mfaVerified?: boolean };
};

type MfaRequest = {
  user?: MfaMember | null;
  body: { currentPassword?: unknown; code?: unknown };
  login(user: MfaMember, callback: (error: Error | null) => void): void;
  logout(callback: (error: Error | null) => void): void;
};

type ControllerResponse = {
  status(code: number): ControllerResponse;
  send(body: unknown): ControllerResponse;
  json(body: unknown): ControllerResponse;
  sendStatus(code: number): ControllerResponse;
};

function sendUnavailable(res: ControllerResponse, error: unknown) {
  return res.status(503).send({
    message:
      error instanceof MfaConfigurationError
        ? mfaConfigurationMessage
        : 'Authenticator MFA is temporarily unavailable. Try again shortly.',
  });
}

function sendInvalidCredentials(res: ControllerResponse) {
  return res.status(400).send({ message: 'Password confirmation failed.' });
}

async function findUserWithPassword(
  userId: unknown,
): Promise<MfaMember | null> {
  return User.findById(userId).exec();
}

async function confirmPassword(user: MfaMember, password: unknown) {
  if (typeof password !== 'string' || !password) return false;
  const valid = await user.authenticate(password);
  return valid === true;
}

function currentMember(req: MfaRequest, res: ControllerResponse) {
  if (req.user) return req.user;
  res.status(403).send({
    message: errorService.getErrorMessageByKey('forbidden'),
  });
  return null;
}

function forbidUnlessAdmin(user: MfaMember, res: ControllerResponse) {
  if (mfaService.isPrivileged(user)) return true;
  res.status(403).send({
    message: errorService.getErrorMessageByKey('forbidden'),
  });
  return false;
}

async function validatePasswordConfirmation(
  req: MfaRequest,
  res: ControllerResponse,
) {
  const member = currentMember(req, res);
  if (!member) return null;
  const user = await findUserWithPassword(member._id);
  if (!user || !(await confirmPassword(user, req.body.currentPassword))) {
    sendInvalidCredentials(res);
    return null;
  }
  return user;
}

async function beginEnrollment(req: MfaRequest, res: ControllerResponse) {
  try {
    const user = await validatePasswordConfirmation(req, res);
    if (!user || !forbidUnlessAdmin(user, res)) return;
    if (user.mfaEnabled) {
      return res
        .status(409)
        .send({ message: 'Authenticator MFA is already enabled.' });
    }
    const setup = await mfaService.stageEnrollment(user._id, user.username);
    return res.json(setup);
  } catch (error) {
    return sendUnavailable(res, error);
  }
}

async function verifyEnrollment(req: MfaRequest, res: ControllerResponse) {
  const member = currentMember(req, res);
  if (!member || !forbidUnlessAdmin(member, res)) return;
  try {
    const result = await mfaService.activateEnrollment(
      member._id,
      req.body.code,
    );
    if (!result) {
      return res
        .status(400)
        .send({ message: 'Authenticator code is invalid or has expired.' });
    }
    await recordActivity({
      userId: result.user._id as mongoose.Types.ObjectId,
      eventType: 'mfa_enabled',
    });
    result.user.$locals.mfaVerified = true;
    return req.login(result.user, (error: Error | null) => {
      if (error) {
        return res
          .status(503)
          .send({ message: 'Could not update the sign-in session.' });
      }
      return res.json({
        enabled: true,
        recoveryCodes: result.codes,
        user: profileHandler.sanitizeOwnProfile(result.user),
      });
    });
  } catch (error) {
    return sendUnavailable(res, error);
  }
}

async function settings(req: MfaRequest, res: ControllerResponse) {
  const member = currentMember(req, res);
  if (!member || !forbidUnlessAdmin(member, res)) return;
  try {
    assertMfaConfigured();
    const user = await User.findById(member._id)
      .select('+mfaRecoveryCodeHashes')
      .exec();
    if (!user) return res.sendStatus(404);
    return res.json({
      enabled: user.mfaEnabled === true,
      recoveryCodesRemaining: user.mfaRecoveryCodeHashes?.length || 0,
    });
  } catch (error) {
    return sendUnavailable(res, error);
  }
}

async function regenerateRecoveryCodes(
  req: MfaRequest,
  res: ControllerResponse,
) {
  try {
    const user = await validatePasswordConfirmation(req, res);
    if (!user || !forbidUnlessAdmin(user, res)) return;
    if (!user.mfaEnabled) {
      return res
        .status(409)
        .send({ message: 'Authenticator MFA is not enabled.' });
    }
    const verification = await mfaService.verifyAndConsume(
      user._id,
      req.body.code,
    );
    if (!verification) {
      return res
        .status(400)
        .send({ message: 'Authenticator or recovery code is invalid.' });
    }
    if (verification.recovery) {
      await recordActivity({
        userId: user._id as mongoose.Types.ObjectId,
        eventType: 'recovery_code_used',
      });
    }
    const codes = mfaService.createRecoveryCodes();
    const hashes = codes.map(code =>
      // Stored hashes use the same one-way transformation as verification.
      mfaService.hashRecoveryCode(code),
    );
    const updated = await User.findOneAndUpdate(
      {
        _id: user._id,
        mfaEnabled: true,
        mfaSecretEncrypted: String(verification.secret),
      },
      { $set: { mfaRecoveryCodeHashes: hashes } },
      { new: true },
    ).exec();
    if (!updated)
      return res
        .status(409)
        .send({ message: 'Authenticator MFA changed. Try again.' });
    await recordActivity({
      userId: updated._id as mongoose.Types.ObjectId,
      eventType: 'recovery_codes_replaced',
    });
    updated.$locals.mfaVerified = true;
    return req.login(updated, (error: Error | null) => {
      if (error)
        return res
          .status(503)
          .send({ message: 'Could not update the sign-in session.' });
      return res.json({ recoveryCodes: codes });
    });
  } catch (error) {
    return sendUnavailable(res, error);
  }
}

async function disable(req: MfaRequest, res: ControllerResponse) {
  try {
    const user = await validatePasswordConfirmation(req, res);
    if (!user || !forbidUnlessAdmin(user, res)) return;
    if (!user.mfaEnabled) {
      return res
        .status(409)
        .send({ message: 'Authenticator MFA is not enabled.' });
    }
    const verification = await mfaService.verifyAndConsume(
      user._id,
      req.body.code,
    );
    if (!verification) {
      return res
        .status(400)
        .send({ message: 'Authenticator or recovery code is invalid.' });
    }
    if (verification.recovery) {
      await recordActivity({
        userId: user._id as mongoose.Types.ObjectId,
        eventType: 'recovery_code_used',
      });
    }
    const removed = await mfaService.removeMfa(user._id, verification.secret);
    if (!removed) {
      return res
        .status(409)
        .send({ message: 'Authenticator MFA changed. Try again.' });
    }
    await recordActivity({
      userId: removed._id,
      eventType: 'mfa_disabled',
    });
    return req.logout((error: Error | null) => {
      if (error)
        return res
          .status(503)
          .send({ message: 'Could not end the current session.' });
      return res.json({ enabled: false });
    });
  } catch (error) {
    return sendUnavailable(res, error);
  }
}

const service = {
  beginEnrollment,
  disable,
  regenerateRecoveryCodes,
  settings,
  verifyEnrollment,
};

export default service;
export {
  beginEnrollment,
  disable,
  regenerateRecoveryCodes,
  settings,
  verifyEnrollment,
};
