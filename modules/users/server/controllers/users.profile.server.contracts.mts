import type { NextFunction } from 'express';
import type {
  MiniProfile,
  ProfileTribe,
  PublicProviderIdentities,
} from '../../shared/profile.js';
import type { UserServerDocument } from '../models/user.server.types.mts';
import type {
  UpdateCircleCount,
  UserAccountCleanup,
  UserAccountServices,
} from '../services/user-account.server.contract.mts';
import type { UserMessaging } from '../services/user-messaging.server.contract.mts';
import type {
  ProfileResponseDto,
  ServerProfileMembership,
  ServerPublicProfileResponse,
} from '../services/profile-response.server.service.mts';

export interface ProfileRequest {
  method?: string;
  route?: { path: string };
  body: Record<string, unknown>;
  params: Record<string, string | undefined>;
  query: Record<string, unknown>;
  skip: number;
  user?: UserServerDocument | null;
  profile?: UserServerDocument | ProfilePayload | null;
  login?: (
    user: UserServerDocument,
    callback: (error?: Error | null) => void,
  ) => void;
}

type AuthenticatedProfileRequest = ProfileRequest & {
  user: UserServerDocument;
};

type MiniProfileRequest = Omit<ProfileRequest, 'profile'> & {
  profile?: UserServerDocument | null;
};

interface ProfileErrorResponse {
  message: string | true;
  detail?: string;
}

export type ProfilePayload =
  | ProfileResponseDto<import('mongoose').Types.ObjectId, Date>
  | ServerPublicProfileResponse<import('mongoose').Types.ObjectId, Date>;

export interface SanitizedProfileRecord {
  [field: string]: unknown;
  _id: import('mongoose').Types.ObjectId;
  username: string;
  displayName?: string;
  description?: string;
  roles?: string[];
  member?: Array<{
    tribe:
      | import('mongoose').Types.ObjectId
      | ProfileTribe<import('mongoose').Types.ObjectId>
      | null;
    since?: Date;
    joinReason?: string;
  }>;
  memberIds?: string[];
  additionalProvidersData?: PublicProviderIdentities;
  blocked?: import('mongoose').Types.ObjectId[];
  isGreeter?: boolean;
  isVolunteer?: boolean;
  isVolunteerAlumni?: boolean;
  usernameUpdateAllowed?: boolean;
  updated?: Date;
  passwordUpdated?: Date;
  usernameUpdated?: Date;
  usernameHistory?: import('../models/user.server.types.mts').UsernameHistoryRecord[];
}

interface ProfileMembershipResponse {
  message: string;
  tribe?: Partial<
    import('../../shared/profile.js').ProfileTribe<
      import('mongoose').Types.ObjectId
    >
  >;
  user?: ProfilePayload;
}

export interface SanitizedProfileRequest extends Omit<
  ProfileRequest,
  'profile'
> {
  user: UserServerDocument;
  profile?: ProfilePayload | null;
}

export type ProfileResponseBody =
  | undefined
  | { hasConnections: boolean }
  | { pending: boolean }
  | ProfileErrorResponse
  | Record<string, never>
  | ProfileResponseDto<import('mongoose').Types.ObjectId, Date>
  | ServerPublicProfileResponse<import('mongoose').Types.ObjectId, Date>
  | MiniProfile<import('mongoose').Types.ObjectId, Date>
  | ServerProfileMembership<import('mongoose').Types.ObjectId, Date>[]
  | ProfileMembershipResponse
  | Array<
      | ProfileResponseDto<import('mongoose').Types.ObjectId, Date>
      | ServerPublicProfileResponse<import('mongoose').Types.ObjectId, Date>
      | MiniProfile<import('mongoose').Types.ObjectId, Date>
    >;

export interface ProfileResponse {
  set(field: string, value: string): ProfileResponse;
  status(code: number): ProfileResponse;
  send(body: ProfileResponseBody): unknown;
  json(body: ProfileResponseBody): unknown;
  redirect(url: string): unknown;
}
type ProfileNext = NextFunction;

export interface UserProfileController {
  userProfileFields: string;
  userMiniProfileFields: string;
  userListingProfileFields: string;
  userSearchProfileFields: string;
  update(req: ProfileRequest, res: ProfileResponse): unknown;
  recordSafetyPageVisit(
    req: AuthenticatedProfileRequest,
    res: ProfileResponse,
  ): unknown;
  getProfileRemovalStatus(req: ProfileRequest, res: ProfileResponse): unknown;
  cancelProfileRemoval(req: ProfileRequest, res: ProfileResponse): unknown;
  initializeRemoveProfile(req: ProfileRequest, res: ProfileResponse): unknown;
  removeProfile(
    accountCleanup: UserAccountCleanup,
    req: ProfileRequest,
    res: ProfileResponse,
  ): unknown;
  getUser(req: SanitizedProfileRequest, res: ProfileResponse): unknown;
  getMiniUser(req: MiniProfileRequest, res: ProfileResponse): unknown;
  userMiniByID(
    req: AuthenticatedProfileRequest,
    res: ProfileResponse,
    next: ProfileNext,
    userId: string,
  ): unknown;
  userByUsername(
    readReplyStats: UserMessaging['readReplyStats'],
    req: ProfileRequest,
    res: ProfileResponse,
    next: ProfileNext,
    username: string,
  ): unknown;
  sanitizeProfile(
    profile: UserServerDocument | null | undefined,
    authenticatedUser?: UserServerDocument | null,
  ): ProfilePayload | undefined;
  sanitizeOwnProfile(
    profile: UserServerDocument | null | undefined,
  ): ProfilePayload | undefined;
  joinTribe(
    updateCircleCount: UpdateCircleCount,
    req: ProfileRequest,
    res: ProfileResponse,
  ): unknown;
  leaveTribe(
    updateCircleCount: UpdateCircleCount,
    req: ProfileRequest,
    res: ProfileResponse,
  ): unknown;
  updateTribeJoinReason(req: ProfileRequest, res: ProfileResponse): unknown;
  getUserMemberships(req: ProfileRequest, res: ProfileResponse): unknown;
  removePushRegistration(req: ProfileRequest, res: ProfileResponse): unknown;
  addPushRegistration(req: ProfileRequest, res: ProfileResponse): unknown;
  searchConnections(
    findSearchConnectionIds: UserAccountServices['findSearchConnectionIds'],
    req: AuthenticatedProfileRequest,
    res: ProfileResponse,
  ): unknown;
  search(
    findSearchConnectionIds: UserAccountServices['findSearchConnectionIds'],
    req: ProfileRequest,
    res: ProfileResponse,
    next: ProfileNext,
  ): unknown;
}
