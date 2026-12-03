import { messageEmailFrequencies } from '../../../core/shared/email-preferences.mts';
import { validLanguageLevels } from '../../shared/language-levels.ts';
import {
  hashToken,
  matchToken,
} from '../../../core/server/services/action-token.server.service.mts';
import { setEmailConfirmationToken } from '../services/email-confirmation.server.service.mts';
import { queueProfileGravatarCheck } from '../services/gravatar-cleanup.server.service.mts';
import locales from '@trustroots/locales' with { type: 'json' };
import { pick } from '../lib/pick.server.mts';
import path from 'path';
import errorService from './../../../core/server/services/error.server.service.mts';
import textService from './../../../core/server/services/text.server.service.mts';
import {
  publicMemberTribePopulateOptions,
  publicTribeFields,
} from '../../../core/server/services/public-tribe-projection.mts';
import authenticationService from '../services/authentication.server.service.mts';
import { getPublicNip05Address } from '../services/nostr-identity.server.service.mts';
import emailServiceModule from './../../../core/server/services/email.server.service.mts';
import statService from './../../../stats/server/services/stats.server.service.mts';
import log from '@trustroots/logger';
import fileRemovalServiceModule from '../../../core/server/services/file-removal.server.service.mts';
import type {
  CircleCountRecord,
  UpdateCircleCount,
  UserAccountCleanup,
} from '../services/user-account.server.contract.mts';
import config from './../../../../config/config.mts';
import crypto from 'crypto';
import sanitizeHtml from 'sanitize-html';
import mongoose from 'mongoose';
import { addMonths, isAfter, subMonths } from 'date-fns';
import * as nip19 from 'nostr-tools/nip19';
import {
  consumeProof,
  normaliseNpub,
  proofError,
} from '../services/nostr-proof.server.service.mts';
import { normaliseMastodonProfileUrl } from '../../shared/mastodon-profile.ts';
import {
  normaliseMatrixUserId,
  normaliseSignalUsername,
} from '../../shared/profile-contacts.ts';
import { verifyMastodonProfile } from '../services/mastodon-profile.server.service.mts';
import validator from 'validator';
import type {
  ProfilePayload,
  ProfileRequest,
  ProfileResponse,
  SanitizedProfileRecord,
  SanitizedProfileRequest,
  UserProfileController,
} from './users.profile.server.contracts.mts';
import type {
  UsernameHistoryRecord,
  UserServerDocument,
  UserServerModel,
  UserServerRecord,
} from '../models/user.server.types.mts';
import deprecatedLanguages from './../../../../config/languages/deprecated.mts';
import {
  profileQueryFields,
  selectMiniProfileResponse,
  selectProfileResponse,
  selectProfileUpdateFields,
} from '../services/profile-response.server.service.mts';
import { userMiniProfileFields as miniProfileFields } from '../services/user-mini.server.service.mts';
import { isSupportProfileRead } from '../policies/users.server.policy.mts';
import {
  CONNECTION_HISTORY_CONFLICT_MESSAGE,
  isConnectionHistoryWriteConflict,
} from '../services/connection-history.server.service.mts';

const service = {} as UserProfileController;
const emailService = emailServiceModule as {
  sendChangeEmailConfirmation(
    user: UserServerDocument,
    callback: (error: Error | null) => void,
  ): void;
  sendRemoveProfile(
    user: UserServerDocument | null,
    callback: (error?: Error | null) => void,
  ): void;
  sendRemoveProfileConfirmed(
    user: Pick<UserServerRecord, 'displayName' | 'email'>,
    callback: (error: Error | null) => void,
  ): void;
};
const fileRemovalService = fileRemovalServiceModule as {
  removeLocalPath(path: string): Promise<void>;
};
type PopulatedTribeDocument = CircleCountRecord & {
  _id: mongoose.Types.ObjectId;
};

function hasTribeId(
  tribe: CircleCountRecord | null | undefined,
): tribe is PopulatedTribeDocument {
  return Boolean(tribe && tribe._id);
}

/**
 * Module dependencies.
 */

const User = mongoose.model<UserServerRecord, UserServerModel>('User');

// Fields to send publicly about any user profile
// to make sure we're not sending unsecure content (eg. passwords)
// Pick here fields to send
service.userProfileFields = profileQueryFields.join(' ');

// Restricted set of profile fields when only really "miniprofile" is needed.
// Single source of truth lives in the user-mini service.
service.userMiniProfileFields = miniProfileFields;

// Mini + a few fields we'll need at listings
service.userListingProfileFields =
  service.userMiniProfileFields + ' member birthdate gender tagline';
service.userSearchProfileFields =
  service.userMiniProfileFields + ' gender locationFrom locationLiving tagline';

service.recordSafetyPageVisit = async function (req, res) {
  await User.updateOne(
    { _id: req.user._id },
    { $set: { safetyPageVisited: true } },
  );
  return res.status(204).send(undefined);
};

/**
 * Update user profile
 */
service.update = function (req, res) {
  if (!req.user) {
    return errorService.sendForbidden(res);
  }
  if (
    Object.prototype.hasOwnProperty.call(req.body, 'lastName') &&
    typeof req.body.lastName !== 'string'
  ) {
    return res.status(400).send({
      message: 'Please enter a valid last name.',
    });
  }
  if (
    Object.prototype.hasOwnProperty.call(req.body, 'email') &&
    (typeof req.body.email !== 'string' ||
      (req.body.email !== '' && !validator.isEmail(req.body.email)))
  ) {
    return res.status(400).send({
      message: 'Please enter a valid email address.',
    });
  }
  for (const [field, normalise, message] of [
    [
      'matrixUserId',
      normaliseMatrixUserId,
      'Enter a Matrix ID like @alice:example.org.',
    ],
    [
      'signalUsername',
      normaliseSignalUsername,
      'Enter a Signal username like alice.42.',
    ],
  ] as const) {
    if (!Object.hasOwn(req.body, field)) continue;

    const value = normalise(req.body[field]);
    if (value === undefined) {
      return res.status(400).send({ message });
    }

    req.body[field] = value;
  }

  const hasMastodonUpdate = Object.hasOwn(req.body, 'mastodonProfileUrl');
  const mastodonUrl = normaliseMastodonProfileUrl(req.body.mastodonProfileUrl);
  if (hasMastodonUpdate) {
    if (mastodonUrl === undefined) {
      return res.status(400).send({
        message:
          'Enter a Mastodon profile URL like https://social.example.org/@username.',
      });
    }
    req.body.mastodonProfileUrl = mastodonUrl;
  }
  let authenticatedUser = req.user;
  if (
    req.body.avatarSource === 'gravatar' &&
    authenticatedUser.avatarSource !== 'gravatar'
  ) {
    return res.status(400).send({
      message:
        'Gravatar can no longer be selected. Please upload a photo or choose no photo.',
    });
  }
  let usernameChange: UsernameHistoryRecord | undefined;
  const requestedEmail = req.body.email as string | undefined;

  if (Object.prototype.hasOwnProperty.call(req.body, 'username')) {
    if (typeof req.body.username !== 'string') {
      return res
        .status(400)
        .send({ message: authenticationService.usernameFormatMessage });
    }
    const selectedUsername = req.body.username.trim();
    req.body.username = selectedUsername.toLowerCase();
    if (
      req.body.username !== authenticatedUser.username &&
      !authenticationService.validateUsername(selectedUsername)
    ) {
      return res.status(400).send({
        message: authenticationService.isUsernameFormatValid(selectedUsername)
          ? 'Username is not available.'
          : authenticationService.usernameFormatMessage,
      });
    }
  }

  // validate locale
  // @TODO validation framework
  const localeCodes = locales.map(function (locale) {
    return locale.code;
  });
  if (
    req.body.locale &&
    // Stryker disable next-line ConditionalExpression: a non-string locale is never in localeCodes, so includes() below rejects it too
    (typeof req.body.locale !== 'string' ||
      !localeCodes.includes(req.body.locale))
  ) {
    return errorService.sendBadRequest(res, undefined);
  }
  // Stryker disable next-line ConditionalExpression: without languages the deprecation check below only sees [undefined], which is never a deprecated code
  if (req.body.languages) {
    const existingLanguages = new Set(authenticatedUser.languages!);
    const requestedLanguages = Array.isArray(req.body.languages)
      ? req.body.languages
      : [req.body.languages];
    const addedDeprecatedLanguage = requestedLanguages.some(
      code =>
        // Stryker disable next-line ConditionalExpression: deprecatedLanguages holds only strings, so has() is false for any other value; the typeof only narrows the type
        typeof code === 'string' &&
        deprecatedLanguages.has(code) &&
        !existingLanguages.has(code),
    );
    if (addedDeprecatedLanguage) {
      return res.status(400).send({
        message: 'This language can no longer be added to profiles.',
      });
    }
  }

  const selectedLanguages = Object.hasOwn(req.body, 'languages')
    ? req.body.languages
    : // Stryker disable next-line ArrayDeclaration: only a level keyed by the placeholder text itself could tell the lists apart, and no language code is that text
      authenticatedUser.languages || [];
  if (Object.hasOwn(req.body, 'languageLevels')) {
    if (
      !Array.isArray(selectedLanguages) ||
      !validLanguageLevels(req.body.languageLevels, selectedLanguages)
    ) {
      return res.status(400).send({
        message: 'Please select valid levels for your profile languages.',
      });
    }
  } else if (Array.isArray(req.body.languages)) {
    // Older clients can remove languages without knowing about levels.
    req.body.languageLevels = Object.fromEntries(
      Object.entries(authenticatedUser.languageLevels || {}).filter(([code]) =>
        (selectedLanguages as unknown[]).includes(code),
      ),
    );
  }

  // Validate nostr npub - must be a public key, not nsec (secret key)
  if (Object.prototype.hasOwnProperty.call(req.body, 'nostrNpub')) {
    if (typeof req.body.nostrNpub !== 'string') {
      return res.status(400).send({
        message:
          'Invalid nostr key. Please provide your npub (public key) starting with "npub". Never use your nsec (secret key).',
      });
    }
    const trimmedNpub = normaliseNpub(req.body.nostrNpub);
    req.body.nostrNpub = trimmedNpub;
    try {
      if (trimmedNpub) {
        const result = nip19.decode(trimmedNpub);
        if (result.type !== 'npub' || !/^[0-9a-f]{64}$/i.test(result.data)) {
          // Stryker disable next-line StringLiteral: the catch below replaces the error with a fixed response
          throw new Error('Invalid nostr npub.');
        }
        // Stryker disable next-line MethodExpression: npubEncode reads upper- and lowercase hex alike
        req.body.nostrNpub = nip19.npubEncode(result.data.toLowerCase());
      }
    } catch {
      return res.status(400).send({
        message:
          'Invalid nostr key. Please provide your npub (public key) starting with "npub". Never use your nsec (secret key).',
      });
    }
  }
  const requestedNostrNpub =
    // Stryker disable next-line ConditionalExpression: a present non-string nostrNpub was rejected above, so the value here is a string or undefined
    typeof req.body.nostrNpub === 'string' ? req.body.nostrNpub : undefined;
  if (
    (Object.hasOwn(req.body, 'messageEmailFrequency') &&
      !messageEmailFrequencies.some(
        value => value === req.body.messageEmailFrequency,
      )) ||
    (Object.hasOwn(req.body, 'hostingReminderEmails') &&
      typeof req.body.hostingReminderEmails !== 'boolean')
  ) {
    return res.status(400).send({ message: 'Invalid email preferences.' });
  }

  async function updateProfile(): Promise<void> {
    if (
      mastodonUrl &&
      mastodonUrl !== authenticatedUser.mastodonProfileUrl &&
      !(await verifyMastodonProfile(mastodonUrl))
    ) {
      res.status(400).send({
        message:
          'We could not verify this Mastodon profile. Check the URL and try again.',
      });
      return;
    }

    if (requestedEmail && requestedEmail !== authenticatedUser.email) {
      // Stryker disable MethodExpression,ArrowFunction: Mongoose lowercases email and emailTemporary filters itself (lowercase: true), and a failed lookup resolving to undefined instead of null still finds no other member
      const emailUser = await User.findOne(
        {
          $or: [
            { emailTemporary: String(requestedEmail).toLowerCase() },
            { email: String(requestedEmail).toLowerCase() },
          ],
        },
        // Stryker disable next-line StringLiteral: the projection only narrows the lookup; only _id is read
        'emailTemporary email',
      ).catch(() => null);
      // Stryker restore MethodExpression,ArrowFunction
      if (emailUser && !emailUser._id.equals(authenticatedUser._id)) {
        res.status(403).send({
          message: 'This email is already in use. Please use another one.',
        });
        return;
      }
    }
    if (requestedNostrNpub) {
      const existingNostrUser = await User.findOne(
        {
          _id: { $ne: authenticatedUser._id },
          nostrNpub: String(requestedNostrNpub),
        },
        // Stryker disable next-line StringLiteral: the projection only narrows the lookup; the result is only checked for presence
        '_id',
      );
      if (existingNostrUser) {
        res.status(403).send({
          message: 'This nostr npub is already in use. Please use another one.',
        });
        return;
      }
    }
    if (
      requestedNostrNpub &&
      requestedNostrNpub !== authenticatedUser.nostrNpub &&
      !(await consumeProof(
        authenticatedUser._id,
        requestedNostrNpub,
        req.body.nostrProof,
      ))
    ) {
      res.status(400).send({ message: proofError });
      return;
    }
    let token: string | false = false;
    const email =
      requestedEmail && requestedEmail !== authenticatedUser.email
        ? requestedEmail
        : false;
    if (email) {
      const buffer = await new Promise<Buffer>((resolve, reject) => {
        crypto.randomBytes(20, (err, buffer) =>
          err ? reject(err) : resolve(buffer),
        );
      });
      token = buffer.toString('hex');
    }
    if (
      // Stryker disable next-line ConditionalExpression,LogicalOperator: a present non-string username was rejected above, so the typeof only narrows the type; an empty username fails validateUsername above, so || and && agree
      typeof req.body.username === 'string' &&
      req.body.username &&
      req.body.username !== authenticatedUser.username
    ) {
      const requestedUsername = req.body.username;
      const user = await User.findById(authenticatedUser._id)
        .select('+usernameHistory')
        .exec();
      if (!user) {
        res.status(404).send({ message: 'User not found.' });
        return;
      }
      authenticatedUser = user;
      if (requestedUsername !== authenticatedUser.username) {
        if (!isUsernameUpdateAllowed(authenticatedUser)) {
          res
            .status(403)
            .send({ message: 'You cannot change your username at this time.' });
          return;
        }
        authenticatedUser.$where = { username: authenticatedUser.username };
        const changedAt = new Date();
        authenticatedUser.usernameUpdated = changedAt;
        usernameChange = {
          oldUsername: authenticatedUser.username,
          newUsername: requestedUsername,
          changedAt,
        };
      }
    }
    const user = Object.assign(
      authenticatedUser,
      selectProfileUpdateFields(req.body),
    );
    if (usernameChange) {
      user.usernameHistory ||= [];
      user.usernameHistory.push(usernameChange);
    }
    user.set('updated', Date.now());
    // Stryker disable next-line LogicalOperator: token is set exactly when email is truthy, so either operand decides alike
    if (token && email) {
      setEmailConfirmationToken(user, token);
      if (user.emailTemporary !== email) {
        user.publicReminderAttempts = undefined;
        user.publicReminderAttemptedAt = undefined;
      }
      user.emailTemporary = email;
    }
    try {
      await user.save();
    } catch (error) {
      if (
        error instanceof Error &&
        isConnectionHistoryWriteConflict(error, user)
      ) {
        res.status(409).send({
          message: CONNECTION_HISTORY_CONFLICT_MESSAGE,
        });
        return;
      }
      if (
        usernameChange &&
        (error instanceof mongoose.Error.DocumentNotFoundError ||
          error instanceof mongoose.Error.VersionError)
      ) {
        res.status(409).send({
          message:
            'Your username changed in another request. Please try again.',
        });
        return;
      }
      throw error;
    }
    req.user = user;
    if (token) {
      await new Promise<void>((resolve, reject) => {
        emailService.sendChangeEmailConfirmation(user, err =>
          err ? reject(err) : resolve(),
        );
      });
    }
    res.json(service.sanitizeProfile(user, authenticatedUser));
  }
  updateProfile().catch(err => errorService.sendBadRequest(res, err));
};

/**
 * Initialize profile removal
 */
service.initializeRemoveProfile = function (req, res) {
  if (!req.user) {
    return errorService.sendForbidden(res);
  }
  const authenticatedUser = req.user;

  // Don't let suspended or shadowbanned users remove themself, ask them to get in touch with support instead.
  if (
    req.user.roles.includes('suspended') ||
    req.user.roles.includes('shadowban')
  ) {
    return res.status(403).send({
      message:
        'Oops! Something went wrong. Please get in touch with support at trustroots.org/support',
    });
  }
  async function requestRemoval(): Promise<void> {
    const buffer = await new Promise<Buffer>((resolve, reject) => {
      crypto.randomBytes(20, (err, buffer) =>
        err ? reject(err) : resolve(buffer),
      );
    });
    const token = buffer.toString('hex');
    const user = await User.findOneAndUpdate(
      { _id: authenticatedUser._id },
      {
        $set: {
          removeProfileToken: hashToken(token),
          removeProfileExpires: Date.now() + 24 * 3600000,
        },
      },
      // Stryker disable next-line ObjectLiteral,BooleanLiteral: the removal email reads the token from $locals and the unchanged name and email, so the pre-update document sends the same mail
      { new: true },
    );
    if (user) user.$locals.actionTokens = { removeProfileToken: token };
    emailService.sendRemoveProfile(user, function (err?: Error | null) {
      // Stop on errors
      if (err) {
        return res.status(400).send({
          message:
            'Failure while sending confirmation email to you. Please try again later.',
        });
      }

      // Report successfull reset to stats
      return statService.stat(
        {
          namespace: 'profileRemoval',
          counts: {
            count: 1,
          },
          tags: {
            status: 'emailSent',
          },
        },
        function () {
          // Return success
          res.send({
            message: 'We sent you an email with further instructions.',
          });
        },
      );
    });
  }
  requestRemoval().catch(() =>
    res.status(400).send({ message: 'Removing your profile failed.' }),
  );
};

/** Return only the current member's pending deletion status. */
service.getProfileRemovalStatus = async function (req, res) {
  res.set('Cache-Control', 'no-store');
  if (!req.user) {
    return errorService.sendForbidden(res);
  }
  try {
    const pending = await User.exists({
      _id: req.user._id,
      removeProfileToken: { $type: 'string', $ne: '' },
      removeProfileExpires: { $gt: new Date() },
    });
    return res.json({ pending: Boolean(pending) });
  } catch (error) {
    return errorService.sendBadRequest(res, error);
  }
};

/** Withdraw the authenticated member's deletion request, including expired ones. */
service.cancelProfileRemoval = async function (req, res) {
  res.set('Cache-Control', 'no-store');
  if (!req.user) {
    return errorService.sendForbidden(res);
  }
  try {
    await User.updateOne(
      { _id: req.user._id },
      { $unset: { removeProfileToken: 1, removeProfileExpires: 1 } },
    );
    return res.json({ pending: false });
  } catch (error) {
    return errorService.sendBadRequest(res, error);
  }
};

/**
 * Remove profile DELETE from email token
 */
service.removeProfile = function (accountCleanup, req, res) {
  if (!req.user) {
    return errorService.sendForbidden(res);
  }
  const authenticatedUser = req.user;
  function report(status: string, message: string, failed = false) {
    statService.stat(
      { namespace: 'profileRemoval', counts: { count: 1 }, tags: { status } },
      () => {
        if (failed) res.status(400).send({ message });
        else res.json({ message });
      },
    );
  }
  async function remove(): Promise<void> {
    // Stryker disable ArrowFunction: undefined and null both mean no matching token
    const user = await User.findOne({
      _id: authenticatedUser._id,
      removeProfileToken: matchToken(String(req.params.token)),
      removeProfileExpires: { $gt: Date.now() },
    }).catch(() => null);
    // Stryker restore ArrowFunction
    if (!user) {
      report('failed', 'Profile remove token is invalid or has expired.', true);
      return;
    }
    await deleteUserAccount(user, accountCleanup);
    report('removed', 'Your profile has been removed.');
  }
  remove().catch(() => report('failed', 'Removing your profile failed.', true));
};

/** Shared cleanup for self-service removal and confirmed admin deletion. */
export async function deleteUserAccount(
  user: UserServerDocument,
  {
    clearMessageNotifications,
    removeOwnedOffers,
    removeAllContacts,
    updateCircleCount,
  }: UserAccountCleanup,
  adminDeletion = false,
): Promise<{ cleanupIncomplete: boolean }> {
  const removeActivity = () =>
    mongoose.model('AccountActivity').deleteMany({ user: user._id });
  if (!adminDeletion) await removeActivity();
  const deleted = await User.findOneAndDelete({
    _id: user._id,
    ...(adminDeletion
      ? {
          username: user.username,
          roles: { $all: ['suspended'], $nin: ['admin'] },
        }
      : {}),
  });
  if (!deleted)
    throw new Error(
      'Account changed or was already deleted. Refresh the member report.',
    );
  let cleanupIncomplete = false;
  async function cleanup(action: () => Promise<unknown>, bestEffort = false) {
    try {
      await action();
    } catch (error) {
      if (!adminDeletion && !bestEffort) throw error;
      cleanupIncomplete = true;
      log('error', 'Account removed but related cleanup failed.', {
        userId: String(user._id),
        error,
      });
    }
  }
  if (adminDeletion) await cleanup(removeActivity);
  await cleanup(async () => {
    await mongoose
      .model('UnifiedPushRegistration')
      .deleteMany({ user: user._id });
  }, true);
  await cleanup(
    () =>
      new Promise<void>((resolve, reject) => {
        removeOwnedOffers(user._id, err => {
          if (err) reject(err);
          else resolve();
        });
      }),
    true,
  );
  await cleanup(
    () =>
      new Promise<void>((resolve, reject) => {
        removeAllContacts(user._id, err => {
          if (err) reject(err);
          else resolve();
        });
      }),
    true,
  );
  await cleanup(
    () =>
      new Promise<void>((resolve, reject) => {
        clearMessageNotifications(user._id, err =>
          err ? reject(err) : resolve(),
        );
      }),
  );
  await Promise.all(
    user.member.map(membership =>
      cleanup(
        () =>
          new Promise<void>((resolve, reject) => {
            // Stryker disable next-line BooleanLiteral: the callback ignores the returned tribe, so asking for the updated one changes nothing
            updateCircleCount(membership.tribe, -1, false, err =>
              err ? reject(err) : resolve(),
            );
          }),
      ),
    ),
  );
  await cleanup(() =>
    fileRemovalService.removeLocalPath(
      path.resolve(config.uploadDir) + '/' + user._id,
    ),
  );
  if (!adminDeletion)
    await cleanup(
      () =>
        new Promise<void>((resolve, reject) => {
          emailService.sendRemoveProfileConfirmed(
            { displayName: user.displayName, email: user.email },
            err => {
              if (err) reject(err);
              else resolve();
            },
          );
        }),
      true,
    );
  return { cleanupIncomplete };
}

/**
 * Show the profile of the user
 */
service.getUser = function (req: SanitizedProfileRequest, res) {
  res.set('Cache-Control', 'private, no-store');
  // Not a profile of currently authenticated user:
  if (req.profile && !req.user._id.equals(req.profile._id)) {
    // 'public' isn't needed at frontend.
    // We had to bring it until here trough
    // ACL policy since it's needed there.
    // `req.profile.toObject()` is done at sanitizeProfile() before this.
    delete req.profile.public;
    res.json(req.profile);
  } else {
    // Profile of currently authenticated user:
    res.json(req.profile || {});
  }
  if (req.profile) queueProfileGravatarCheck(req.profile);
};

/**
 * Show the mini profile of the user
 */
service.getMiniUser = function (req, res) {
  if (req.profile) {
    const profile = req.profile.toObject();
    // 'public' and 'roles' are only used by access checks. The existing
    // endpoint also returns 'blocked', so keep that response field while
    // allowing only the explicit mini-profile projection through.
    return res.json(selectMiniProfileResponse(profile));
  }
  res.json({});
};
function classifyPermission(
  user: UserServerDocument,
  profile: UserServerDocument,
) {
  const isOwnProfile = user._id.equals(profile._id);
  const isBannedProfile =
    profile.roles.includes('suspended') || profile.roles.includes('shadowban');
  // Only full admins may view banned profiles; moderators no longer have this access.
  const isAdmin = user.roles.includes('admin');
  const isBlocked = !!profile.blocked && profile.blocked.indexOf(user._id) >= 0;
  const hasBlocked = !!user.blocked && user.blocked.indexOf(profile._id) >= 0;
  return {
    isOwnProfile,
    isBannedProfile,
    isAdmin,
    isBlocked,
    hasBlocked,
  };
}

/** Filter out users that has blocked the logged */
function createBlockingUserFilter(loggedUser: UserServerDocument) {
  /** check if blocked, a bit tricky because are mongoose ObjectID */
  const isBlocked = (blockedList: UserServerRecord['blocked'] | undefined) =>
    !!blockedList && blockedList.some(blc => blc.equals(loggedUser.id));
  return (users: UserServerDocument[]) => {
    const res: Array<Omit<UserServerRecord, 'blocked'>> = [];
    users.reduce((acc, cur) => {
      /** remove blocked field */
      const { blocked, ...rest } = cur.toObject();
      /** check if blocked*/
      if (!isBlocked(blocked)) {
        acc.push(rest); // not blocked
      }
      return acc;
    }, res);
    return res;
  };
}

/**
 * Mini profile middleware
 */
service.userMiniByID = function (req, res, next, userId) {
  // Not a valid ObjectId
  if (!mongoose.Types.ObjectId.isValid(userId)) {
    return errorService.sendInvalidId(res);
  }
  const miniLookup = User.findById(
    userId,
    service.userMiniProfileFields + ' public roles blocked',
  );
  const miniPending =
    // Stryker disable next-line ConditionalExpression,StringLiteral: a Mongoose query is thenable, so Promise.resolve settles it like exec() does
    miniLookup && typeof miniLookup.exec === 'function'
      ? miniLookup.exec()
      : miniLookup;
  Promise.resolve(miniPending).then(
    function (profile) {
      // Something went wrong or no profile
      if (!profile) {
        return errorService.sendNotFound(res);
      }
      const { isAdmin, isOwnProfile, isBannedProfile, isBlocked, hasBlocked } =
        classifyPermission(req.user, profile);
      // Not own profile, and not public, or suspended, or shadowbanned user
      if (
        !isAdmin &&
        !isOwnProfile &&
        (!profile.public || isBannedProfile || isBlocked || hasBlocked)
      ) {
        return errorService.sendNotFound(res);
      }
      req.profile = profile;
      next();
    },
    function () {
      return errorService.sendNotFound(res);
    },
  );
};

/**
 * Profile middleware
 */
service.userByUsername = function (readReplyStats, req, res, next, username) {
  // Require user
  if (!req.user) {
    return errorService.sendForbidden(res);
  }
  const authenticatedUser = req.user;

  // Proper 'username' value required
  if (
    typeof username !== 'string' ||
    username.trim() === '' ||
    username.length < 3
  ) {
    return res.status(400).send({
      message: 'Valid username required.',
    });
  }
  async function readProfile(): Promise<void> {
    const profileLookup = User.findOne(
      {
        // Stryker disable next-line MethodExpression: Mongoose lowercases username filters itself (lowercase: true)
        username: username.toLowerCase(),
      },
      service.userProfileFields + ' roles public blocked email',
    );
    const populatedProfile =
      profileLookup && typeof profileLookup.populate === 'function'
        ? profileLookup.populate(publicMemberTribePopulateOptions())
        : profileLookup;
    const profilePending =
      // Stryker disable next-line ConditionalExpression,StringLiteral: a Mongoose query is thenable, so Promise.resolve settles it like exec() does
      populatedProfile && typeof populatedProfile.exec === 'function'
        ? populatedProfile.exec()
        : populatedProfile;
    // Stryker disable next-line ArrowFunction: undefined and null both answer not found
    const profile = await Promise.resolve(profilePending).catch(() => null);
    if (!profile) {
      res
        .status(404)
        .send({ message: errorService.getErrorMessageByKey('not-found') });
      return;
    }
    const { isAdmin, isOwnProfile, isBannedProfile, isBlocked } =
      classifyPermission(authenticatedUser, profile);
    if (
      !isAdmin &&
      !isOwnProfile &&
      (isBlocked ||
        ((!profile.public || isBannedProfile) && !isSupportProfileRead(req)))
    ) {
      res
        .status(404)
        .send({ message: errorService.getErrorMessageByKey('not-found') });
      return;
    }
    const sanitizedProfile = service.sanitizeProfile(
      profile,
      authenticatedUser,
    )!;
    sanitizedProfile.nostrAddress = getPublicNip05Address(
      profile,
      sanitizedProfile.nostrNpub,
    );
    // The email selection is only used to check NIP-05 eligibility.
    Reflect.deleteProperty(sanitizedProfile, 'email');
    req.profile = sanitizedProfile;
    await new Promise<void>(resolve => {
      readReplyStats(profile._id, Date.now(), (err, stats) => {
        // Stryker disable next-line ConditionalExpression: the stats service passes no stats with an error, and picking from undefined assigns nothing
        if (!err)
          Object.assign(
            sanitizedProfile,
            pick(stats!, ['replyRate', 'replyTime']),
          );
        resolve();
      });
    });
    next();
  }
  readProfile().catch(next);
};

/**
 * Has 3 months passed since user changed their username OR signed up?
 *
 * @return {Bool}
 */
function isUsernameUpdateAllowed(
  user: Pick<UserServerRecord, 'usernameUpdated' | 'created'>,
) {
  const allowedDate = addMonths(
    (user.usernameUpdated || user.created) as Date,
    3,
  );
  return !isAfter(allowedDate, new Date());
}

// Some responses sanitize another member's public profile, while authenticated
// user responses need own-account fields such as usernameUpdateAllowed.
function sameUser(
  profile: UserServerDocument | ProfilePayload | null | undefined,
  authenticatedUser: UserServerDocument | null | undefined,
): boolean {
  if (
    !profile ||
    !authenticatedUser ||
    !profile._id ||
    !authenticatedUser._id
  ) {
    return false;
  }
  // Stryker disable next-line ConditionalExpression,BlockStatement: for ObjectId and string ids, comparing hex strings agrees with ObjectId.equals
  if (authenticatedUser._id.equals) {
    return authenticatedUser._id.equals(profile._id);
  }
  return authenticatedUser._id.toString() === profile._id.toString();
}
function sanitizeProfile(
  profile: UserServerDocument | null | undefined,
  isOwnProfile: true,
  authenticatedUser: UserServerDocument | null | undefined,
):
  | import('../../shared/profile.js').OwnProfile<mongoose.Types.ObjectId, Date>
  | undefined;
function sanitizeProfile(
  profile: UserServerDocument | null | undefined,
  isOwnProfile: false,
  authenticatedUser: UserServerDocument | null | undefined,
):
  | import('../../shared/profile.js').PublicProfile<
      mongoose.Types.ObjectId,
      Date
    >
  | undefined;
function sanitizeProfile(
  profile: UserServerDocument | null | undefined,
  isOwnProfile: boolean,
  authenticatedUser: UserServerDocument | null | undefined,
): ProfilePayload | undefined;
function sanitizeProfile(
  profileDocument: UserServerDocument | null | undefined,
  isOwnProfile: boolean,
  authenticatedUser: UserServerDocument | null | undefined,
): ProfilePayload | undefined {
  if (!profileDocument) {
    return;
  }

  // Destruct Mongoose object to regular object so that we can manipulate it
  const profile =
    profileDocument.toObject() as unknown as SanitizedProfileRecord;
  // Stryker disable next-line ArrayDeclaration: a placeholder role is neither shadowban nor admin
  const authenticatedRoles = authenticatedUser?.roles || [];
  const hideExternalContactDetails =
    !isOwnProfile &&
    authenticatedRoles.includes('shadowban') &&
    !authenticatedRoles.includes('admin');

  // We're sanitizing this already on saving/updating the profile, but here we do it again just in case.
  if (profile.description) {
    profile.description = sanitizeHtml(
      profile.description,
      textService.sanitizeOptions,
    );
    if (hideExternalContactDetails) {
      profile.description = textService.stripContactDetails(
        profile.description,
      );
    }
  }

  // Remove tribes without reference object (= they've been deleted from `tribes` table)
  // Stryker disable next-line ConditionalExpression,EqualityOperator: rejecting from an empty member list leaves it empty, so the length test decides nothing
  if (profile.member && profile.member.length > 0) {
    profile.member = profile.member.filter(o => o.tribe);
    if (!authenticatedUser) {
      profile.member.forEach(membership => {
        delete membership.joinReason;
      });
    }
  }

  // Create simple arrays of tribe id's
  profile.memberIds = [];
  // Stryker disable next-line ConditionalExpression,EqualityOperator: forEach over an empty member list adds no ids, so the length test decides nothing
  if (profile.member && profile.member.length > 0) {
    profile.member.forEach(function (obj) {
      const tribe = obj.tribe!;
      const tribeId = (tribe as { _id?: mongoose.Types.ObjectId })._id || tribe;
      profile.memberIds!.push(tribeId.toString());
    });
  }
  // Stryker disable BlockStatement: the public response selection leaves out the fields the else branch deletes
  // Stryker restore next-line BlockStatement
  // Stryker disable next-line ConditionalExpression: the public response leaves out usernameUpdateAllowed and the fields the other branch deletes
  if (isOwnProfile) {
    // Is user allowed to update their username?
    profile.usernameUpdateAllowed = isUsernameUpdateAllowed(profile);
  } else {
    // Remove data we don't need from other member's profile
    delete profile.updated;
    delete profile.passwordUpdated;
    delete profile.usernameUpdated;
  }
  // Stryker restore BlockStatement
  // Username history is visible only through the dedicated admin endpoint.
  delete profile.usernameHistory;

  profile.isGreeter = profile.roles!.includes('welcome-team');

  // Volunteer status
  if (profile.roles!.includes('volunteer-alumni')) {
    profile.isVolunteerAlumni = true;
  } else if (profile.roles!.includes('volunteer')) {
    profile.isVolunteer = true;
  }

  // This info totally shouldn't be at the frontend
  //
  // - They're not included on `service.userProfileFields`,
  //   but this is an additional layer of security
  //
  // - This step is required by `core.server.controller.js `
  //   as it would otherwise send authenticated user's profile "as is"
  delete profile.resetPasswordToken;
  delete profile.resetPasswordExpires;
  delete profile.removeProfileToken;
  delete profile.removeProfileExpires;
  delete profile.emailToken;
  delete profile.emailTokenIssuedAt;
  delete profile.emailTokenExpires;
  delete profile.password;
  delete profile.salt;
  delete profile.roles;

  // Legacy social connections are still shown so members can remove them.
  // Only the identifiers needed for those rows and existing public links may
  // reach the client; provider payloads can also contain credentials and PII.
  if (hideExternalContactDetails) {
    delete profile.additionalProvidersData;
    delete profile.extSitesBW;
    delete profile.extSitesCS;
    delete profile.extSitesCouchers;
    delete profile.extSitesWS;
    delete profile.extSitesServas;
    delete profile.mastodonProfileUrl;
    delete profile.matrixUserId;
    delete profile.signalUsername;
    delete profile.extSitesHitchwikiMaps;
    delete profile.extSitesHitchwiki;
    delete profile.nostrNpub;
  } else if (
    typeof profile.additionalProvidersData === 'object' &&
    profile.additionalProvidersData !== null
  ) {
    const providerIdentityFields = {
      facebook: ['id'],
      github: ['login'],
      twitter: ['screen_name'],
    };
    const sanitizedProviders: Record<string, unknown> = {};
    for (const [provider, fields] of Object.entries(providerIdentityFields)) {
      if (Object.hasOwn(profile.additionalProvidersData, provider)) {
        sanitizedProviders[provider] = pick(
          Reflect.get(profile.additionalProvidersData, provider),
          fields,
        );
      }
    }
    profile.additionalProvidersData = sanitizedProviders;
  }

  // This information is not sensitive, but isn't needed at frontend
  delete profile.publicReminderCount;
  delete profile.publicReminderSent;
  delete profile.welcomeSequenceStep;
  delete profile.welcomeSequenceSent;

  // Hide Mongoose document revision aka `versionKey`
  // http://mongoosejs.com/docs/guide.html#versionKey
  // http://aaronheckmann.tumblr.com/post/48943525537/mongoose-v3-part-1-versioning
  delete profile.__v;
  return selectProfileResponse(profile, isOwnProfile);
}

/**
 * Sanitize profile before sending it to frontend
 * - Ensures certain fields are removed before publishing
 * - Collects tribe id's into one simple array
 * - Removes tribe references that don't exist anymore (i.e. they are removed from `tribes` table but reference ID remains in the user's table)
 * - Sanitize description in case
 *
 * @param {Object} profile - User profile to sanitize
 * @param {Object} authenticatedUser - Currently authenticated user profile. Allows some fields if this matches to `profile`
 * @return {Object} Sanitized profile.
 */
service.sanitizeProfile = function (
  profile: UserServerDocument | null | undefined,
  authenticatedUser?: UserServerDocument | null,
) {
  return sanitizeProfile(
    profile,
    sameUser(profile, authenticatedUser),
    authenticatedUser,
  );
};
service.sanitizeOwnProfile = function (
  profile: UserServerDocument | null | undefined,
) {
  return sanitizeProfile(profile, true, profile);
};

type TribeMembershipAction = 'join' | 'leave';

/** Validate and normalise a circle membership reason. */
function normaliseJoinReason(value: unknown): string | undefined | null {
  if (value === undefined) return undefined;
  if (typeof value !== 'string') return null;
  const reason = value.trim();
  if (
    Array.from(reason).length > 160 ||
    /[\r\n\u0085\u2028\u2029]/.test(reason)
  ) {
    return null;
  }
  return reason;
}

const invalidJoinReasonMessage =
  'Please use a single line of up to 160 characters.';

function changeTribeMembership(
  updateCircleCount: UpdateCircleCount,
  req: ProfileRequest,
  res: ProfileResponse,
  action: TribeMembershipAction,
) {
  const isJoining = action === 'join';
  if (!req.user) {
    return errorService.sendForbidden(res);
  }
  const authenticatedUser = req.user;
  const tribeId = req.params.tribeId;

  // Not a valid ObjectId
  if (!tribeId || !mongoose.Types.ObjectId.isValid(tribeId)) {
    return errorService.sendInvalidId(res);
  }
  const isMember = isUserMemberOfTribe(authenticatedUser, tribeId);
  if (isMember === isJoining) {
    return res.status(409).send({
      message: isJoining
        ? 'You are already a member of this tribe.'
        : 'You are not a member of this tribe.',
    });
  }
  const joinReason = isJoining
    ? normaliseJoinReason(req.body?.joinReason)
    : undefined;
  if (joinReason === null) {
    return res.status(400).send({
      message: invalidJoinReasonMessage,
    });
  }
  async function change(): Promise<void> {
    const tribe = await new Promise<CircleCountRecord | null | undefined>(
      resolve => {
        updateCircleCount(tribeId!, isJoining ? 1 : -1, true, (_err, tribe) => {
          // updateCount returns no tribe on failure; both a missing tribe and
          // a failed lookup receive the existing bad-request response below.
          resolve(tribe);
        });
      },
    );
    if (!hasTribeId(tribe)) {
      res
        .status(400)
        .send({ message: errorService.getErrorMessageByKey('bad-request') });
      return;
    }
    const memberUpdate = isJoining
      ? {
          $push: {
            member: {
              tribe: tribe._id,
              since: Date.now(),
              ...(joinReason ? { joinReason } : {}),
            },
          },
        }
      : {
          $pull: {
            member: {
              tribe: tribeId,
            },
          },
        };
    const user = await User.findByIdAndUpdate(
      authenticatedUser._id,
      memberUpdate,
      // Stryker disable next-line BooleanLiteral: Mongoose ignores the legacy safe option
      { safe: true, new: true },
    ).exec();
    const pickedTribe = pick(tribe, publicTribeFields.split(' '));
    const sanitizedUser = service.sanitizeProfile(user, authenticatedUser);
    statService.stat(
      {
        namespace: 'tagAction',
        counts: { count: isJoining ? 1 : -1 },
        tags: { type: 'tribe' },
        meta: { slug: tribe.slug },
      },
      () => {
        res.send({
          message: isJoining ? 'Joined tribe.' : 'Left tribe.',
          tribe: pickedTribe,
          user: sanitizedUser,
        });
      },
    );
  }
  change().catch(() =>
    res.status(400).send({
      message: isJoining ? 'Failed to join tribe.' : 'Failed to leave tribe.',
    }),
  );
}

/** Join tribe. */
service.joinTribe = function (updateCircleCount, req, res) {
  return changeTribeMembership(updateCircleCount, req, res, 'join');
};

/** Update only the authenticated member's reason for this circle. */
service.updateTribeJoinReason = async function (req, res) {
  if (!req.user) {
    return errorService.sendForbidden(res);
  }
  const tribeId = req.params.tribeId;
  if (!tribeId || !mongoose.Types.ObjectId.isValid(tribeId)) {
    return errorService.sendInvalidId(res);
  }
  const reason = normaliseJoinReason(req.body?.joinReason);
  if (reason == null) {
    return res.status(400).send({ message: invalidJoinReasonMessage });
  }

  const user = await User.findOneAndUpdate(
    { _id: req.user._id, 'member.tribe': new mongoose.Types.ObjectId(tribeId) },
    reason
      ? { $set: { 'member.$.joinReason': reason } }
      : { $unset: { 'member.$.joinReason': '' } },
    { returnDocument: 'after' },
  )
    .populate(publicMemberTribePopulateOptions())
    .exec();
  if (!user) {
    return res.status(409).send({
      message: 'You are not a member of this tribe.',
    });
  }
  return res.send({
    message: 'Circle join reason saved.',
    user: service.sanitizeOwnProfile(user),
  });
};

/** Leave tribe. */
service.leaveTribe = function (updateCircleCount, req, res) {
  // Stryker disable next-line StringLiteral: only 'join' is compared, so any other action leaves
  return changeTribeMembership(updateCircleCount, req, res, 'leave');
};

/**
 * Get user's tribes
 */
service.getUserMemberships = function (req, res) {
  if (!req.user) {
    return errorService.sendForbidden(res);
  }
  // Stryker disable next-line StringLiteral: the projection only narrows the lookup; the response only reads member
  User.findById(req.user._id, 'member')
    .populate(publicMemberTribePopulateOptions())
    .exec()
    .then(
      function (profile: UserServerDocument | null) {
        return res.send(profile!.member || []);
      },
      function () {
        return res.status(400).send({
          message: 'Failed to get list of tribes.',
        });
      },
    );
};

/**
 * Remove push registration
 */
service.removePushRegistration = function (req, res) {
  if (!req.user) {
    return errorService.sendForbidden(res);
  }
  const user = req.user;
  const token = req.params.token;
  const query = {
    $pull: {
      pushRegistration: {
        token,
      },
    },
  };
  // Stryker disable next-line ObjectLiteral: the sanitized response omits push registrations and Mongoose ignores safe, so the returned version does not matter
  User.findByIdAndUpdate(user._id, query, {
    // Stryker disable next-line BooleanLiteral: Mongoose ignores the legacy safe option
    safe: true,
    // @link http://stackoverflow.com/a/4975054/1984644
    // Stryker disable next-line BooleanLiteral: the sanitized response omits push registrations, so the pre-update document answers the same
    new: true, // get the updated document in return
  })
    .exec()
    .then(
      function (user: UserServerDocument | null) {
        return res.send({
          message: 'Removed registration.',
          user: service.sanitizeOwnProfile(user),
        });
      },
      function (err: Error) {
        return res.status(400).send({
          message:
            errorService.getErrorMessage(err) ||
            'Failed to remove registration, please try again.',
        });
      },
    );
};

/**
 * Add push registration
 *
 * Push delivery is retired. Keep this endpoint as a deliberate rejection so
 * older clients fail clearly. Reintroduce registration here if push returns.
 * Historical tokens remain removable via `removePushRegistration`.
 */
service.addPushRegistration = function (req, res) {
  if (!req.user) {
    return errorService.sendForbidden(res);
  }
  return res.status(400).send({
    message: 'Push notifications are no longer available.',
  });
};

/**
 * Is user member of tribe?
 *
 * @param object user User
 * @param String tribeId Tribe ID
 * @return boolean
 */
function isUserMemberOfTribe(
  user: UserServerDocument,
  tribeId: string,
): boolean {
  // Stryker disable next-line ConditionalExpression,BlockStatement: `some` over a missing or empty member list also gives false
  if (!user.member || !user.member.length) {
    return false;
  }

  return user.member.some(membership => membership.tribe.equals(tribeId));
}

function getMemberSearchOfferStages(
  query: Record<string, unknown>,
  user: UserServerDocument,
): mongoose.PipelineStage[] {
  const types = new Set(
    typeof query.types === 'string' ? query.types.split(',') : undefined,
  );
  const volunteering = query.volunteering === 'true';
  const availability: mongoose.PipelineStage.Match['$match'][] = [];
  const activeStatus = {
    $or: [
      { status: { $in: ['yes', 'maybe'] } },
      { status: { $exists: false } },
    ],
  };
  if (types.has('host')) {
    availability.push({ type: 'host', ...activeStatus });
  }
  if (types.has('meet')) {
    availability.push(
      { type: 'meet', ...activeStatus },
      { type: 'host', meetingStatus: { $in: ['yes', 'maybe'] } },
    );
  }
  if (!availability.length && !volunteering) {
    return [];
  }

  const offerConditions = {
    $and: [
      {
        $or: [
          { validUntil: { $gte: new Date() } },
          { validUntil: { $exists: false } },
        ],
      },
      ...(availability.length ? [{ $or: availability }] : []),
      ...(volunteering
        ? [{ type: 'host', volunteering: true, ...activeStatus }]
        : []),
    ],
  };

  return [
    {
      $lookup: {
        from: 'offers',
        localField: '_id',
        foreignField: 'user',
        as: 'searchOffers',
      },
    },
    {
      $match: {
        $or: [
          {
            searchOffers: {
              $elemMatch: { ...offerConditions, showOnlyInMyCircles: false },
            },
          },
          {
            'member.tribe': {
              $in: user.member.map(({ tribe }) => tribe),
            },
            searchOffers: { $elemMatch: offerConditions },
          },
        ],
      },
    },
  ];
}

/*
 * This middleware sends response with an array of found users
 * We assume that req.query.search exists
 */
service.search = async function (findSearchConnectionIds, req, res, next) {
  // check that the search string is provided
  if (!Object.hasOwn(req.query!, 'search')) {
    return next();
  }

  // validate the query string
  if (
    typeof req.query.search !== 'string' ||
    req.query.search.trim().length < 3 ||
    req.query.search.length > 120
  ) {
    const errorMessage = errorService.getErrorMessageByKey('bad-request');
    return res.status(400).send({
      message: errorMessage,
      detail: 'Query string should contain between 3 and 120 characters.',
    });
  }
  if (req.skip > 1000) {
    return res.status(400).send({
      message:
        'Please refine your member search instead of requesting more pages.',
    });
  }
  const user = req.user!;
  const blocked = user.blocked || [];
  const tribes =
    typeof req.query.tribes === 'string'
      ? String(req.query.tribes).split(',').filter(Boolean)
      : [];
  if (tribes.some(tribe => !mongoose.Types.ObjectId.isValid(tribe))) {
    return errorService.sendInvalidId(res);
  }
  const languages =
    typeof req.query.languages === 'string'
      ? String(req.query.languages).split(',').filter(Boolean)
      : [];

  let connectionIds: mongoose.Types.ObjectId[] | undefined;
  if (req.query.connectionsOnly === 'true') {
    try {
      connectionIds = await findSearchConnectionIds(user._id);
    } catch (error) {
      return next(error);
    }
  }

  const memberMatch = {
    $and: [
      {
        public: true,
      },
      // only public users
      {
        _id: { $nin: blocked, ...(connectionIds && { $in: connectionIds }) },
      },
      // remove ones that I blocked
      {
        roles: {
          $nin: ['suspended', 'shadowban'],
        },
      },
      {
        $text: {
          $search: String(req.query.search).trim(),
        },
      },
      ...(tribes.length
        ? [
            {
              'member.tribe': {
                $in: tribes.map(tribe => new mongoose.Types.ObjectId(tribe)),
              },
            },
          ]
        : []),
      ...(languages.length ? [{ languages: { $in: languages } }] : []),
      ...(req.query.onlineRecently === 'true'
        ? [{ seen: { $gte: subMonths(new Date(), 6) } }]
        : []),
    ],
  };
  const limit = Math.min(
    (req.query.limit || config.limits.paginationLimit) as number,
    50,
  );
  const offerStages = getMemberSearchOfferStages(req.query, user);
  if (offerStages.length) {
    try {
      const users = await User.aggregate<Omit<UserServerRecord, 'blocked'>>([
        { $match: { ...memberMatch, blocked: { $ne: user._id } } },
        ...offerStages,
        { $sort: { score: { $meta: 'textScore' } } },
        { $skip: req.skip },
        { $limit: limit },
        {
          $project: {
            ...Object.fromEntries(
              service.userSearchProfileFields
                .split(' ')
                .map(field => [field, 1]),
            ),
            score: { $meta: 'textScore' },
          },
        },
      ])
        .option({ maxTimeMS: 2000 })
        .exec();
      return res.json(users);
    } catch (error) {
      return next(error);
    }
  }

  User.find(memberMatch, {
    score: {
      $meta: 'textScore',
    },
  })
    // select only the right profile properties
    .select(service.userSearchProfileFields + ' blocked')
    .sort({
      score: {
        $meta: 'textScore',
      },
    })
    // limit the amount of found users
    .limit(limit)
    // skip to the page, automatically handles invalid page number
    .skip(req.skip)
    .maxTimeMS(2000)
    .exec()
    .then(
      function (users) {
        /** filter ones that have blocked me */
        const filterFnc = createBlockingUserFilter(req.user!);
        return res.send(filterFnc(users));
      },
      function (err) {
        return next(err);
      },
    );
};
export default service;
/** @esmNamed */
export const addPushRegistration = service.addPushRegistration;
/** @esmNamed */
export const getMiniUser = service.getMiniUser;
/** @esmNamed */
export const getUser = service.getUser;
/** @esmNamed */
export const getUserMemberships = service.getUserMemberships;
/** @esmNamed */
export const initializeRemoveProfile = service.initializeRemoveProfile;
/** @esmNamed */
export const joinTribe = service.joinTribe;
/** @esmNamed */
export const leaveTribe = service.leaveTribe;
/** @esmNamed */
export const removeProfile = service.removeProfile;
/** @esmNamed */
export const removePushRegistration = service.removePushRegistration;
/** @esmNamed */
export const sanitizeOwnProfile = service.sanitizeOwnProfile;
const __exportedSanitizeProfile = service.sanitizeProfile;
/** @esmNamed */
export { __exportedSanitizeProfile as sanitizeProfile };
/** @esmNamed */
export const search = service.search;
/** @esmNamed */
export const update = service.update;
/** @esmNamed */
export const userByUsername = service.userByUsername;
/** @esmNamed */
export const userListingProfileFields = service.userListingProfileFields;
/** @esmNamed */
export const userMiniByID = service.userMiniByID;
/** @esmNamed */
export const userMiniProfileFields = service.userMiniProfileFields;
/** @esmNamed */
export const userProfileFields = service.userProfileFields;
/** @esmNamed */
export const userSearchProfileFields = service.userSearchProfileFields;
/** @esmNamed */
export const getProfileRemovalStatus = service.getProfileRemovalStatus;
/** @esmNamed */
export const cancelProfileRemoval = service.cancelProfileRemoval;
