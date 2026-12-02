import crypto from 'node:crypto';
import mongoose from 'mongoose';
import {
  generateRegistrationOptions,
  verifyRegistrationResponse,
  generateAuthenticationOptions,
  verifyAuthenticationResponse,
} from '@simplewebauthn/server';
import config from '../../../../config/config.mts';
import mfa from './mfa.server.service.mts';

export const webauthn = {
  generateRegistrationOptions,
  verifyRegistrationResponse,
  generateAuthenticationOptions,
  verifyAuthenticationResponse,
};

type CeremonyType = 'registration' | 'authentication' | 'admin-confirmation';

type CeremonyMember = { _id: unknown; authVersion?: number };
type PasskeySession = { mfaChallenge?: unknown; browserSigninAt?: number };
export interface PasskeyRequest {
  body: {
    currentPassword?: unknown;
    code?: unknown;
    label?: unknown;
    ceremonyId?: unknown;
    response?: unknown;
  };
  params: { id?: string };
  sessionID: string;
  session?: PasskeySession;
  user?:
    | (CeremonyMember & {
        roles?: readonly string[];
        mfaEnabled?: boolean;
        $locals?: { mfaVerified?: boolean };
      })
    | null;
}

function fail(message: string, status = 400): never {
  const error = new Error(message);
  Object.assign(error, { status });
  throw error;
}

function deployment() {
  const { rpId, origins } = config.passkeys;
  if (!rpId || !Array.isArray(origins) || origins.length === 0) {
    fail(
      'Passkeys are not configured for this site. Contact a site administrator.',
      503,
    );
  }
  return { rpId, origins };
}

function sessionBinding(req: PasskeyRequest): string {
  return crypto
    .createHmac('sha256', config.sessionSecret)
    .update('passkey-session:' + req.sessionID)
    .digest('hex');
}

async function confirmedStaff(req: PasskeyRequest) {
  if (
    !req.user ||
    !mfa.isPrivileged(req.user) ||
    req.user.mfaEnabled !== true ||
    req.user.$locals?.mfaVerified !== true
  ) {
    fail('A verified staff account is required.', 403);
  }
  const user = await mongoose.model('User').findById(req.user._id);
  if (
    !user ||
    (user.authVersion || 0) !== (req.user.authVersion || 0) ||
    !mfa.isPrivileged(user) ||
    user.mfaEnabled !== true
  ) {
    fail('Sign in again.', 403);
  }
  const password = req.body.currentPassword;
  if (
    typeof password !== 'string' ||
    !password ||
    password.length > 1024 ||
    !(await user.authenticate(password))
  ) {
    fail('Password confirmation failed.');
  }
  if (
    !(await mfa.verifyAndConsume(
      user._id,
      req.body.code,
      Date.now(),
      user.authVersion || 0,
    ))
  ) {
    fail('Authenticator or recovery code is invalid.');
  }
  return user;
}

async function challengedStaff(req: PasskeyRequest) {
  const challenge = req.session?.mfaChallenge;
  if (!mfa.challengeIsValid(challenge)) fail('Sign in again.', 401);
  const user = await mongoose.model('User').findOne({
    _id: challenge.userId,
    authVersion: challenge.authVersion,
    mfaEnabled: true,
    roles: { $nin: ['suspended'] },
  });
  if (!user || !mfa.isPrivileged(user)) fail('Sign in again.', 401);
  return user;
}

async function saveCeremony<Options extends { challenge: string }>(
  req: PasskeyRequest,
  user: CeremonyMember,
  type: CeremonyType,
  options: Options,
  extra: Record<string, unknown> = {},
) {
  const ceremonyId = crypto.randomBytes(32).toString('hex');
  await mongoose.model('PasskeyCeremony').create({
    _id: ceremonyId,
    user: user._id,
    session: sessionBinding(req),
    authVersion: user.authVersion || 0,
    type,
    challenge: options.challenge,
    expiresAt: new Date(Date.now() + 5 * 60 * 1000),
    ...extra,
  });
  return { ceremonyId, options };
}

async function consumeCeremony(
  req: PasskeyRequest,
  user: CeremonyMember,
  type: CeremonyType,
) {
  const ceremony = await mongoose.model('PasskeyCeremony').findOneAndDelete({
    _id: String(
      typeof req.body.ceremonyId === 'string' ? req.body.ceremonyId : '',
    ),
    user: user._id,
    session: sessionBinding(req),
    authVersion: user.authVersion || 0,
    type,
    expiresAt: { $gt: new Date() },
  });
  if (!ceremony) fail('Passkey request has expired. Try again.');
  return ceremony;
}

export async function list(req: PasskeyRequest) {
  if (!req.user || !mfa.isPrivileged(req.user))
    fail('Staff account required.', 403);
  deployment();
  const rows = await mongoose
    .model('MemberPasskey')
    .find({ user: req.user._id })
    .sort({ createdAt: -1 });
  return rows.map(row => ({
    id: row.id,
    label: row.label,
    createdAt: row.createdAt,
    lastUsedAt: row.lastUsedAt,
  }));
}

export async function registrationOptions(req: PasskeyRequest) {
  const { rpId } = deployment();
  const user = await confirmedStaff(req);
  const keys = await mongoose.model('MemberPasskey').find({ user: user._id });
  if (keys.length >= 10) fail('Remove a passkey before adding another.');
  const label = typeof req.body.label === 'string' ? req.body.label.trim() : '';
  if (!label || label.length > 64)
    fail('Enter a passkey name of 1–64 characters.');
  // The user handle is stable across this member's credentials and is unrelated
  // to their email or username.
  const userHandle = crypto
    .createHash('sha256')
    .update('trustroots-passkey:' + rpId + ':' + user.id)
    .digest('base64url');
  const options = await webauthn.generateRegistrationOptions({
    rpName: 'Trustroots',
    rpID: rpId,
    userID: Buffer.from(userHandle, 'base64url'),
    userName: user.username,
    attestationType: 'none',
    authenticatorSelection: {
      residentKey: 'preferred',
      userVerification: 'required',
    },
    excludeCredentials: keys.map(key => ({
      id: key.id,
      transports: key.transports,
    })),
  });
  return saveCeremony(req, user, 'registration', options, {
    label,
    userHandle,
  });
}

export async function register(req: PasskeyRequest) {
  const { rpId, origins } = deployment();
  // Fresh credential confirmation took place when options were issued; the
  // consumed ceremony binds that confirmation to this session and authVersion.
  if (
    !req.user ||
    !mfa.isPrivileged(req.user) ||
    req.user.mfaEnabled !== true ||
    req.user.$locals?.mfaVerified !== true
  ) {
    fail('A verified staff account is required.', 403);
  }
  const user = await currentStaff(req.user._id, req.user.authVersion, 403);
  const ceremony = await consumeCeremony(req, user, 'registration');
  const result = await webauthn.verifyRegistrationResponse({
    response: req.body.response as Parameters<
      typeof webauthn.verifyRegistrationResponse
    >[0]['response'],
    expectedChallenge: ceremony.challenge,
    expectedOrigin: origins,
    expectedRPID: rpId,
    requireUserVerification: true,
  });
  if (!result.verified) fail('Passkey registration was not accepted.');
  const { credential, credentialDeviceType, credentialBackedUp } =
    result.registrationInfo!;
  await mongoose.model('MemberPasskey').create({
    _id: credential.id,
    user: user._id,
    userHandle: ceremony.userHandle,
    label: ceremony.label,
    publicKey: Buffer.from(credential.publicKey),
    counter: credential.counter,
    transports: credential.transports,
    deviceType: credentialDeviceType,
    backedUp: credentialBackedUp,
  });
  return { registered: true };
}

async function currentStaff(id: unknown, authVersion = 0, status = 401) {
  const user = await mongoose.model('User').findOne({
    _id: id,
    authVersion,
    mfaEnabled: true,
    roles: { $nin: ['suspended'] },
  });
  if (!user || !mfa.isPrivileged(user)) fail('Sign in again.', status);
  return user;
}

async function adminConfirmationMember(req: PasskeyRequest) {
  if (
    !req.user ||
    !mfa.isPrivileged(req.user) ||
    req.user.mfaEnabled !== true ||
    req.user.$locals?.mfaVerified !== true
  ) {
    fail('A verified staff account is required to use a passkey.', 403);
  }
  return currentStaff(req.user._id, req.user.authVersion, 403);
}

type AuthenticationPurpose = 'authentication' | 'admin-confirmation';

async function getAuthenticationOptions(
  req: PasskeyRequest,
  purpose: AuthenticationPurpose,
) {
  const { rpId } = deployment();
  const user =
    purpose === 'authentication'
      ? await challengedStaff(req)
      : await adminConfirmationMember(req);
  return createAuthenticationOptions(req, user, rpId, purpose);
}

async function createAuthenticationOptions(
  req: PasskeyRequest,
  user: CeremonyMember,
  rpId: string,
  purpose: AuthenticationPurpose,
) {
  const keys = await mongoose.model('MemberPasskey').find({ user: user._id });
  if (!keys.length) {
    fail(
      purpose === 'authentication'
        ? 'No passkey is available. Use your authenticator or recovery code.'
        : 'No passkey is available. Use your current password.',
    );
  }
  const options = await webauthn.generateAuthenticationOptions({
    rpID: rpId,
    userVerification: 'required',
    allowCredentials: keys.map(key => ({
      id: key.id,
      transports: key.transports,
    })),
  });
  return saveCeremony(req, user, purpose, options);
}

async function verifyBrowserAuthentication(
  req: PasskeyRequest,
  purpose: AuthenticationPurpose,
) {
  const { rpId, origins } = deployment();
  const user =
    purpose === 'authentication'
      ? await challengedStaff(req)
      : await adminConfirmationMember(req);
  return verifyAuthentication(req, user, rpId, origins, purpose);
}

async function verifyAuthentication(
  req: PasskeyRequest,
  user: CeremonyMember,
  rpId: string,
  origins: string[],
  purpose: AuthenticationPurpose,
) {
  const ceremony = await consumeCeremony(req, user, purpose);
  const response = req.body.response as { id?: unknown } | null | undefined;
  const key = await mongoose
    .model('MemberPasskey')
    .findOne({
      _id: String(typeof response?.id === 'string' ? response.id : ''),
      user: user._id,
    })
    .select('+publicKey');
  if (!key) fail('Passkey verification was not accepted.');
  const result = await webauthn
    .verifyAuthenticationResponse({
      response: req.body.response as Parameters<
        typeof webauthn.verifyAuthenticationResponse
      >[0]['response'],
      expectedChallenge: ceremony.challenge,
      expectedOrigin: origins,
      expectedRPID: rpId,
      requireUserVerification: true,
      credential: {
        id: key.id,
        publicKey: new Uint8Array(key.publicKey),
        counter: key.counter,
        transports: key.transports,
      },
    })
    .catch(error => {
      if (purpose === 'admin-confirmation') throw error;
      fail('Passkey verification was not accepted.');
    });
  if (!result.verified) fail('Passkey verification was not accepted.');
  const updated = await mongoose.model('MemberPasskey').findOneAndUpdate(
    {
      _id: key.id,
      user: user._id,
      counter: key.counter,
    },
    {
      $set: {
        counter: result.authenticationInfo.newCounter,
        backedUp: result.authenticationInfo.credentialBackedUp,
        lastUsedAt: new Date(),
      },
    },
  );
  if (!updated) fail('Passkey changed. Try again.');
  return currentStaff(user._id, user.authVersion);
}

export function authenticationOptions(req: PasskeyRequest) {
  return getAuthenticationOptions(req, 'authentication');
}

export function adminConfirmationOptions(req: PasskeyRequest) {
  return getAuthenticationOptions(req, 'admin-confirmation');
}

export async function verifyAdminConfirmation(req: PasskeyRequest) {
  await verifyBrowserAuthentication(req, 'admin-confirmation');
}

export async function authenticate(req: PasskeyRequest) {
  const current = await verifyBrowserAuthentication(req, 'authentication');
  delete req.session!.mfaChallenge;
  current.$locals.mfaVerified = true;
  return current;
}

function mobilePasskeyRequest(
  binding: string,
  body: PasskeyRequest['body'],
): PasskeyRequest {
  return { sessionID: 'native-mobile:' + binding, params: {}, body };
}

export function mobileAuthenticationOptions(
  binding: string,
  user: CeremonyMember,
) {
  return createAuthenticationOptions(
    mobilePasskeyRequest(binding, {}),
    user,
    deployment().rpId,
    'authentication',
  );
}

export function verifyMobileAuthentication(
  binding: string,
  user: CeremonyMember,
  body: Pick<PasskeyRequest['body'], 'ceremonyId' | 'response'>,
  origins: string[],
) {
  return verifyAuthentication(
    mobilePasskeyRequest(binding, body),
    user,
    deployment().rpId,
    origins,
    'authentication',
  );
}

export async function remove(req: PasskeyRequest) {
  const user = await confirmedStaff(req);
  const key = await mongoose.model('MemberPasskey').findOneAndDelete({
    _id: String(req.params.id),
    user: user._id,
  });
  if (!key) fail('Passkey not found.', 404);
  // TOTP enrolment remains required, so removing the last optional passkey
  // never removes the account's established second factor.
  return { removed: true };
}

export default {
  list,
  registrationOptions,
  register,
  authenticationOptions,
  adminConfirmationOptions,
  authenticate,
  remove,
};
