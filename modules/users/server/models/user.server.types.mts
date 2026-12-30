import type { HydratedDocument, Model, Types } from 'mongoose';
import type { ConnectionHistoryEntry } from '../../shared/network-connections.js';
import type { SignupExperience } from '../../shared/signup-experience.ts';

export interface UserMemberRecord {
  tribe: Types.ObjectId;
  since: Date;
  joinReason?: string;
}

export interface UserPushRegistrationRecord {
  platform: 'android' | 'ios' | 'web' | 'expo';
  token: string;
  created: Date;
  deviceId?: string;
}

export interface UsernameHistoryRecord {
  oldUsername: string;
  newUsername: string;
  changedAt: Date;
}

export interface UserProviderData {
  facebook?: { id?: string };
  twitter?: { screen_name?: string };
  github?: { id?: string; login?: string };
  [provider: string]: unknown;
}

export interface UserServerRecord {
  _id: Types.ObjectId;
  firstName: string;
  lastName?: string;
  displayName?: string;
  email: string;
  emailTemporary?: string;
  emailHash?: string;
  username: string;
  usernameUpdated?: Date;
  usernameHistory?: UsernameHistoryRecord[];
  tagline?: string;
  description?: string;
  birthdate?: Date;
  gender?: '' | 'female' | 'male' | 'non-binary' | 'other';
  languages?: string[];
  languageLevels?: import('../../shared/language-levels.js').LanguageLevels;
  locationLiving?: string;
  locationFrom?: string;
  extSitesCouchers?: string;
  extSitesBW?: string;
  extSitesCS?: string;
  extSitesWS?: string;
  extSitesServas?: string;
  mastodonProfileUrl?: string;
  matrixUserId?: string;
  signalUsername?: string;
  extSitesHitchwikiMaps?: string;
  extSitesHitchwiki?: string;
  nostrNpub?: string;
  nostrChallenge?: string;
  nostrChallengeExpiresAt?: Date;
  connectionHistory?: ConnectionHistoryEntry[];
  connectionSearchKeys?: string[];
  connectionHistoryInitialised?: boolean;
  connectionHistoryRevision?: number;
  password?: string;
  salt?: string;
  authVersion?: number;
  mfaEnabled?: boolean;
  mfaSecretEncrypted?: string;
  mfaPendingSecretEncrypted?: string;
  mfaPendingSecretExpires?: Date;
  mfaPendingLastTotpCounter?: number;
  mfaLastTotpCounter?: number;
  mfaRecoveryCodeHashes?: string[];
  provider: string;
  providerData?: Record<string, unknown>;
  additionalProvidersData?: UserProviderData;
  roles: string[];
  seen?: Date;
  safetyPageVisited?: boolean;
  lastIpHash?: string;
  updated?: Date;
  created?: Date;
  avatarSource?: 'none' | 'gravatar' | 'local' | 'facebook';
  gravatarImport?: {
    version: string;
    previousVersion?: string;
    previousUploaded?: boolean;
  };
  avatarUploaded?: boolean;
  avatarVersion?: string;
  newsletter?: boolean;
  messageEmailFrequency?: import('../../../core/shared/email-preferences.mts').MessageEmailFrequency;
  hostingReminderEmails?: boolean;
  dailyMessageDigestPeriod?: Date;
  weeklyMessageDigestPeriod?: Date;
  locale?: string;
  passwordUpdated?: Date;
  emailToken?: string;
  emailTokenIssuedAt?: Date;
  emailTokenExpires?: Date;
  public?: boolean;
  publicReminderCount?: number;
  publicReminderSent?: Date;
  publicReminderAttempts?: number;
  publicReminderAttemptedAt?: Date;
  welcomeSequenceSent?: Date;
  welcomeSequenceStep?: number;
  resetPasswordToken?: string;
  resetPasswordExpires?: Date | number;
  removeProfileToken?: string;
  removeProfileExpires?: Date;
  member: UserMemberRecord[];
  pushRegistration: UserPushRegistrationRecord[];
  blocked: Types.ObjectId[];
  acquisitionStory?: string;
  hostingExperience?: SignupExperience;
  stayingExperience?: SignupExperience;
}

export interface UserServerMethods {
  authenticate(password: unknown): Promise<boolean>;
  hashPassword(password: string): Promise<string>;
}

export interface UserServerStatics {
  hashPassword(password: string): Promise<string>;
  isValidPassword(password: unknown): password is string;
}

export type UserServerModel = Model<
  UserServerRecord,
  Record<string, never>,
  UserServerMethods
> &
  UserServerStatics;

export type UserServerDocument = HydratedDocument<
  UserServerRecord,
  UserServerMethods
>;
