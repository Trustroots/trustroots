import {
  removePendingBetweenUsers,
  type EffectiveMetInRealLifeForPairs,
} from '../../modules/contacts/server/controllers/contacts.server.controller.mts';
import type { CoreRouteDependencies } from '../../modules/core/server/routes/core.server.routes.mts';
import { findSearchConnectionIds } from '../../modules/experiences/server/services/search-connections.server.service.mts';
import {
  findAwaitingReplyIds,
  findConversationPeers,
} from '../../modules/messages/server/services/member-messages.server.service.mts';
import { effectiveMetInRealLifeForPairs } from '../../modules/messages/server/services/met-in-real-life.server.service.mts';
import messageStats from '../../modules/messages/server/services/message-stat.server.service.mts';
import { findDiscoveryOfferLocations } from '../../modules/offers/server/services/discovery-offers.server.service.mts';
import type { ReadDiscoveryOfferLocations } from '../../modules/tribes/server/controllers/tribes.server.controller.mts';
import type { RemovePendingContacts } from '../../modules/users/server/controllers/users.block.server.controller.mts';
import userProfile from '../../modules/users/server/controllers/users.profile.server.controller.mts';
import type {
  FindSearchConnectionIds,
  ReadReplyStats,
} from '../../modules/users/server/controllers/users.profile.server.contracts.mts';
import type { UserServerDocument } from '../../modules/users/server/models/user.server.types.mts';
import authenticationService from '../../modules/users/server/services/authentication.server.service.mts';
import {
  findNostrUsersByNpubs,
  findPublicNip05User,
  findPublicNip05Usernames,
} from '../../modules/users/server/services/nostr-identity.server.service.mts';

export const services = {
  readReplyStats: messageStats.readFormattedMessageStatsOfUser,
  findSearchConnectionIds,
  findAwaitingReplyIds,
  findConversationPeers,
  removePendingContacts: removePendingBetweenUsers,
  effectiveMetInRealLifeForPairs,
  readDiscoveryOfferLocations: findDiscoveryOfferLocations,
  sanitizeOwnProfile: user =>
    userProfile.sanitizeOwnProfile(user as UserServerDocument),
  isLegacyUsernameLookupValid:
    authenticationService.isLegacyUsernameLookupValid,
  findNostrUsers: findNostrUsersByNpubs,
  findNip05User: findPublicNip05User,
  findPublicNip05Usernames,
} satisfies CoreRouteDependencies & {
  readReplyStats: ReadReplyStats;
  findSearchConnectionIds: FindSearchConnectionIds;
  findAwaitingReplyIds: typeof findAwaitingReplyIds;
  findConversationPeers: typeof findConversationPeers;
  removePendingContacts: RemovePendingContacts;
  effectiveMetInRealLifeForPairs: EffectiveMetInRealLifeForPairs;
  readDiscoveryOfferLocations: ReadDiscoveryOfferLocations;
};
