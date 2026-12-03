import contacts, {
  removePendingBetweenUsers,
} from '../../modules/contacts/server/controllers/contacts.server.controller.mts';
import { readWrittenExperiences } from '../../modules/experiences/server/services/member-experiences.server.service.mts';
import { findSearchConnectionIds } from '../../modules/experiences/server/services/search-connections.server.service.mts';
import messages from '../../modules/messages/server/controllers/messages.server.controller.mts';
import messageStats from '../../modules/messages/server/services/message-stat.server.service.mts';
import { readWrittenMessages } from '../../modules/messages/server/services/member-messages.server.service.mts';
import offers from '../../modules/offers/server/controllers/offers.server.controller.mts';
import { findDiscoveryOfferLocations } from '../../modules/offers/server/services/discovery-offers.server.service.mts';
import { readOwnedOffers } from '../../modules/offers/server/services/member-offers.server.service.mts';
import tribes from '../../modules/tribes/server/controllers/tribes.server.controller.mts';
import userProfile from '../../modules/users/server/controllers/users.profile.server.controller.mts';
import type { UserServerDocument } from '../../modules/users/server/models/user.server.types.mts';
import authenticationService from '../../modules/users/server/services/authentication.server.service.mts';
import {
  findNostrUsersByNpubs,
  findPublicNip05User,
  findPublicNip05Usernames,
} from '../../modules/users/server/services/nostr-identity.server.service.mts';
import type { CoreRouteDependencies } from '../../modules/core/server/routes/core.server.routes.mts';
import type { UserAccountServices } from '../../modules/users/server/services/user-account.server.contract.mts';
import type { RemovePendingContacts } from '../../modules/users/server/services/user-contacts.server.contract.mts';
import type { ReadDiscoveryOfferLocations } from '../../modules/tribes/server/controllers/tribes.server.controller.mts';

export const services = {
  clearMessageNotifications: (userId, callback) =>
    messages.markAllMessagesToUserNotified(userId, callback),
  readReplyStats: messageStats.readFormattedMessageStatsOfUser,
  readWrittenMessages,
  updateCircleCount: (id, difference, returnUpdated, callback) =>
    tribes.updateCount(id, difference, returnUpdated, callback),
  loadExportContacts: (req, res, next, userId) =>
    contacts.contactListByUser(req, res, next, userId),
  removeAllContacts: (userId, callback) =>
    contacts.removeAllByUserId(userId, callback),
  readOwnedOffers,
  removeOwnedOffers: (userId, callback) =>
    offers.removeAllByUserId(userId, callback),
  findSearchConnectionIds,
  readWrittenExperiences,
  removePendingContacts: removePendingBetweenUsers,
  readDiscoveryOfferLocations: findDiscoveryOfferLocations,
  sanitizeOwnProfile: user =>
    userProfile.sanitizeOwnProfile(user as UserServerDocument),
  isLegacyUsernameLookupValid:
    authenticationService.isLegacyUsernameLookupValid,
  findNostrUsers: findNostrUsersByNpubs,
  findNip05User: findPublicNip05User,
  findPublicNip05Usernames,
} satisfies UserAccountServices &
  CoreRouteDependencies & {
    removePendingContacts: RemovePendingContacts;
    readDiscoveryOfferLocations: ReadDiscoveryOfferLocations;
  };
