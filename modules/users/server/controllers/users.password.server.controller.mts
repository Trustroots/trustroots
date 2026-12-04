import { recordActivity } from '../services/account-activity.server.service.mts';
import {
  matchToken,
  setToken,
} from '../../../core/server/services/action-token.server.service.mts';
import errorService from '../../../core/server/services/error.server.service.mts';
import analyticsHandler from '../../../core/server/controllers/analytics.server.controller.mts';
import emailService from '../../../core/server/services/email.server.service.mts';
import profileHandler from './users.profile.server.controller.mts';
import statService from '../../../stats/server/services/stats.server.service.mts';
import log from '@trustroots/logger';
import { ACCOUNT_IDENTIFIER_MAX_LENGTH } from '../lib/account-identifier.server.mts';
import crypto from 'crypto';
import mongoose, { type QueryFilter, type UpdateQuery } from 'mongoose';
import type {
  UserServerDocument,
  UserServerModel,
  UserServerRecord,
} from '../models/user.server.types.mts';

interface PasswordRequest {
  body: Record<string, unknown> & {
    currentPassword?: string;
    newPassword?: unknown;
    verifyPassword?: unknown;
  };
  params: Record<string, string>;
  query: Record<string, unknown>;
  user?: UserServerDocument;
  mobileSession?: unknown;
  login(
    user: UserServerDocument,
    callback: (error: Error | null) => void,
  ): void;
  logout(callback: (error?: Error | null) => void): void;
}

interface PasswordResponse {
  status(code: number): PasswordResponse;
  send(body: unknown): unknown;
  json(body: unknown): unknown;
  redirect(path: string): unknown;
}

interface PasswordError extends Error {
  status?: number;
  code?: string;
}

interface PasswordController {
  forgot(req: PasswordRequest, res: PasswordResponse): void;
  validateResetToken(
    req: PasswordRequest,
    res: PasswordResponse,
  ): Promise<unknown>;
  reset(req: PasswordRequest, res: PasswordResponse): Promise<unknown>;
  changePassword(req: PasswordRequest, res: PasswordResponse): Promise<unknown>;
}

const appendUTMParams: typeof import('../../../core/server/controllers/analytics.server.controller.mts').appendUTMParams =
  analyticsHandler.appendUTMParams;

const service = {} as PasswordController;
/**
 * Module dependencies.
 */
const User = mongoose.model<UserServerRecord, UserServerModel>('User');

function findOneAndUpdateWithCallback(
  filter: QueryFilter<UserServerRecord>,
  update: UpdateQuery<UserServerRecord>,
  options: { new: boolean; runValidators?: boolean },
  callback: (error: Error | null, user: UserServerDocument | null) => void,
): void {
  User.findOneAndUpdate(filter, update, options).then(
    user => callback(null, user),
    (error: Error) => callback(error, null),
  );
}

/**
 * Forgot for reset password (forgot POST)
 */
service.forgot = function (req, res) {
  if (
    typeof req.body?.username !== 'string' ||
    !req.body.username ||
    req.body.username.length > ACCOUNT_IDENTIFIER_MAX_LENGTH
  ) {
    return res.status(400).send({
      message: 'Please, we really need your username or email first...',
    });
  }

  const acknowledge = () =>
    res.status(200).send({
      message:
        'If an account matches that username or email, we will send recovery instructions.',
    });
  const userHandle = String(req.body.username).toLowerCase();
  acknowledge();

  // Account lookup, persistence, and email delivery must not affect the
  // recovery response's latency or reveal whether an account exists.
  setImmediate(() => {
    const reportStat = (status: string) =>
      statService.stat(
        {
          namespace: 'passwordReset',
          counts: { count: 1 },
          tags: { status },
        },
        () => {},
      );

    crypto.randomBytes(20, (randomErr: Error | null, buffer: Buffer) => {
      if (randomErr) {
        log('error', 'Password recovery token generation failed.');
        return reportStat('failed:tokenGeneration');
      }

      User.findOne(
        { $or: [{ username: userHandle }, { email: userHandle }] },
        '-salt -password',
      ).then(
        (user: UserServerDocument | null) => {
          if (!user) {
            return reportStat('failed:noUser');
          }

          setToken(user, 'resetPasswordToken', buffer.toString('hex'));
          user.resetPasswordExpires = Date.now() + 24 * 3600000; // 24 hours

          user.save().then(
            () => {
              emailService.sendResetPassword(
                user,
                (emailErr?: Error | null) => {
                  if (emailErr) {
                    // Never include recipient addresses or provider error details.
                    log('error', 'Password recovery email delivery failed.');
                    return reportStat('failed:emailDelivery');
                  }

                  return reportStat('emailSent');
                },
              );
            },
            () => {
              log('error', 'Password recovery token save failed.');
              return reportStat('failed:tokenSave');
            },
          );
        },
        () => {
          log('error', 'Password recovery account lookup failed.');
          return reportStat('failed:lookup');
        },
      );
    });
  });
};

/**
 * Reset password GET from email token
 */
service.validateResetToken = async function (req, res) {
  // Stryker disable ArrowFunction: !user treats undefined and null alike
  const user = await User.findOne({
    resetPasswordToken: matchToken(String(req.params.token)),
    resetPasswordExpires: {
      $gt: Date.now(),
    },
  }).catch(() => null);
  // Stryker restore ArrowFunction
  if (!user) {
    return res.redirect('/password/reset/invalid');
  }

  let passwordResetUrl = '/password/reset/' + req.params.token;

  // Re-apply possible UTM variables to the redirect URL
  if (
    req.query &&
    req.query.utm_source &&
    req.query.utm_medium &&
    req.query.utm_campaign
  ) {
    passwordResetUrl = appendUTMParams(passwordResetUrl, {
      source: req.query.utm_source,
      medium: req.query.utm_medium,
      campaign: req.query.utm_campaign,
    });
  }

  res.redirect(passwordResetUrl);
};

/**
 * Reset password POST from email token
 */
service.reset = async function (req, res) {
  const passwordDetails = req.body;
  const newPassword = passwordDetails.newPassword;
  if (newPassword !== passwordDetails.verifyPassword) {
    return res.status(400).send({ message: 'Passwords do not match.' });
  }
  if (!User.isValidPassword(newPassword)) {
    return res.status(400).send({ message: 'Password reset failed.' });
  }

  let password;
  try {
    password = await User.hashPassword(newPassword);
  } catch (error: unknown) {
    const err = error as PasswordError;
    if (err.code !== 'KDF_OVERLOADED') {
      log('error', 'Password reset credential generation failed.');
    }
    return res.status(err.status || 400).send({
      message: 'Password reset failed.',
    });
  }
  const now = new Date();
  findOneAndUpdateWithCallback(
    {
      resetPasswordToken: matchToken(String(req.params.token)),
      resetPasswordExpires: { $gt: now },
    },
    {
      $set: {
        password,
        passwordUpdated: now,
      },
      $unset: {
        salt: 1,
        resetPasswordToken: 1,
        resetPasswordExpires: 1,
      },
      $inc: { authVersion: 1 },
    },
    { new: true, runValidators: true },
    async (err: Error | null, user: UserServerDocument | null) => {
      if (err || !user) {
        const passwordError = err as PasswordError | null;
        return res.status(passwordError?.status || 400).send({
          message: err
            ? 'Password reset failed.'
            : 'Password reset token is invalid or has expired.',
        });
      }

      await recordActivity({ userId: user._id, eventType: 'password_reset' });
      if (user.mfaEnabled === true) {
        // Password recovery changes a credential, but it cannot satisfy the
        // second factor. Force a fresh password + MFA sign-in.
        return req.logout(logoutErr => {
          if (logoutErr) {
            return res.status(400).send({ message: 'Password reset failed.' });
          }
          emailService.sendResetPasswordConfirm(
            { displayName: user.displayName, email: user.email },
            (emailErr?: Error | null) => {
              if (emailErr) {
                log(
                  'error',
                  'Password reset confirmation email delivery failed.',
                );
              }
              return res.json({ mfaRequired: true });
            },
          );
        });
      }

      req.login(user, loginErr => {
        if (loginErr) {
          log('error', 'Authenticating user after password reset failed.');
          return res.status(400).send({ message: 'Password reset failed.' });
        }

        emailService.sendResetPasswordConfirm(
          { displayName: user.displayName, email: user.email },
          (emailErr?: Error | null) => {
            if (emailErr) {
              log(
                'error',
                'Password reset confirmation email delivery failed.',
              );
            }
            return res.json(profileHandler.sanitizeOwnProfile(user));
          },
        );
      });
    },
  );
};

/**
 * Change Password
 */
service.changePassword = async function (req, res) {
  const requestUser = req.user;
  if (!requestUser) {
    return res.status(403).send({
      message: errorService.getErrorMessageByKey('forbidden'),
    });
  }
  const userId = requestUser.id;
  const hasVerifiedMfa = requestUser.$locals?.mfaVerified === true;
  async function change(): Promise<UserServerDocument> {
    if (!req.body.newPassword)
      throw new Error('Please provide a new password.');
    if (req.body.newPassword !== req.body.verifyPassword) {
      throw new Error('Passwords do not match.');
    }
    if (!User.isValidPassword(req.body.newPassword)) {
      throw new Error('Password should be more than 8 characters long.');
    }
    const user = await User.findById(userId);
    if (!user || !(await user.authenticate(req.body.currentPassword))) {
      throw new Error('Current password is incorrect.');
    }
    const oldPassword = user.password;
    const oldSalt = user.salt;
    const authVersion = user.authVersion;
    const password = await User.hashPassword(req.body.newPassword);
    const filter: QueryFilter<UserServerRecord> = {
      _id: user._id,
      password: oldPassword,
      salt: oldSalt === undefined ? { $exists: false } : oldSalt,
    };
    if (authVersion === undefined || authVersion === 0) {
      filter.$or = [
        { authVersion: { $exists: false } },
        { authVersion: authVersion ?? 0 },
      ];
    } else {
      filter.authVersion = authVersion;
    }
    const updatedUser = await User.findOneAndUpdate(
      filter,
      {
        $set: { password, passwordUpdated: new Date() },
        $unset: { salt: 1 },
        $inc: { authVersion: 1 },
      },
      { new: true, runValidators: true },
    );
    if (!updatedUser) throw new Error('Current password is incorrect.');
    await recordActivity({
      userId: updatedUser._id,
      eventType: 'password_changed',
    });
    if (!req.mobileSession) {
      if (updatedUser.mfaEnabled === true) {
        updatedUser.$locals.mfaVerified = hasVerifiedMfa;
      }
      await new Promise<void>((resolve, reject) => {
        req.login(updatedUser, err => {
          if (err) reject(err);
          else resolve();
        });
      });
    }
    return updatedUser;
  }
  let user: UserServerDocument;
  try {
    user = await change();
  } catch (error) {
    const err = error as PasswordError;
    return res.status(err.status || 400).send({
      // Stryker disable next-line StringLiteral: getErrorMessageByKey('') falls back to the same default message
      message: err.message || errorService.getErrorMessageByKey('default'),
    });
  }
  emailService.sendResetPasswordConfirm(user, err => {
    if (err) {
      log('error', 'Password change confirmation email delivery failed.');
    }
    res.send({
      user: profileHandler.sanitizeOwnProfile(user),
      message: 'Password changed successfully!',
    });
  });
};

export default service;
export const forgot = service.forgot;
export const validateResetToken = service.validateResetToken;
export const reset = service.reset;
export const changePassword = service.changePassword;
