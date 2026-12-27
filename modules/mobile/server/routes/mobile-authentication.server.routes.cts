import type { Express } from 'express';
import type { ReadDiscoveryOfferLocations } from '../../../tribes/server/controllers/tribes.server.controller.mts';
import type {
  FindSearchConnectionIds,
  ReadReplyStats,
} from '../../../users/server/controllers/users.profile.server.contracts.mts';
import type {
  RemovePendingContacts,
  FindConversationPeers,
} from '../../../users/server/controllers/users.block.server.controller.mts';
const mobileAuthentication = require('../controllers/mobile-authentication.server.controller.cts');
const browserHandoff = require('../controllers/mobile-browser-handoff.server.controller.cts');
const mobileMfa: import('../controllers/mobile-mfa.server.controller.cts').MobileMfaController = require('../controllers/mobile-mfa.server.controller.cts');
const mobileAuthenticationThrottle = require('../middleware/mobile-authentication-throttle.server.middleware.cts');
const signinChallenge =
  require('../../../users/server/services/signin-challenge.server.service.mts').default;
const targetedRequestLimit =
  require('../../../core/server/middleware/targeted-request-limit.server.middleware.mts').default;
const translationAlerts = require('../controllers/mobile-nostranslation-alerts.server.controller.cts');
const offers =
  require('../../../offers/server/controllers/offers.server.controller.mts').default;
const {
  getOfferSearchLimit,
} = require('../../../offers/server/middleware/offer-search-limit.server.middleware.mts');
const tribes =
  require('../../../tribes/server/controllers/tribes.server.controller.mts').default;
const {
  updateCount,
} = require('../../../tribes/server/services/member-circles.server.service.mts');
const userProfile =
  require('../../../users/server/controllers/users.profile.server.controller.mts').default;
const {
  challenge: nostrChallenge,
} = require('../../../users/server/controllers/users.nostr.server.controller.mts');
const contacts =
  require('../../../contacts/server/controllers/contacts.server.controller.mts').default;
const experiences =
  require('../../../experiences/server/controllers/experiences.server.controller.mts').default;
const messages =
  require('../../../messages/server/controllers/messages.server.controller.mts').default;
const support =
  require('../../../support/server/controllers/support.server.controller.mts').default;
const userPassword =
  require('../../../users/server/controllers/users.password.server.controller.mts').default;
const resourcePolicy = require('../middleware/mobile-resource-policy.server.middleware.cts');
const offersPolicy =
  require('../../../offers/server/policies/offers.server.policy.mts').default;
const tribesPolicy =
  require('../../../tribes/server/policies/tribes.server.policy.mts').default;
const usersPolicy =
  require('../../../users/server/policies/users.server.policy.mts').default;
const contactsPolicy =
  require('../../../contacts/server/policies/contacts.server.policy.mts').default;
const experiencesPolicy =
  require('../../../experiences/server/policies/experiences.server.policy.mts').default;
const messagesPolicy =
  require('../../../messages/server/policies/messages.server.policy.mts').default;
const userBlock =
  require('../../../users/server/controllers/users.block.server.controller.mts').default;
const userAvatar =
  require('../../../users/server/controllers/users.avatar.server.controller.mts').default;
const unifiedPush =
  require('../../../users/server/controllers/users.unified-push.server.controller.mts').default;

export interface MobileRouteDependencies {
  readReplyStats: ReadReplyStats;
  findSearchConnectionIds: FindSearchConnectionIds;
  readDiscoveryOfferLocations: ReadDiscoveryOfferLocations;
  removePendingContacts: RemovePendingContacts;
  findConversationPeers: FindConversationPeers;
}
export type RegisterMobileRoutes = (
  app: Express,
  dependencies: MobileRouteDependencies,
) => void;

module.exports = function (
  app: Express,
  {
    readReplyStats,
    readDiscoveryOfferLocations,
    findSearchConnectionIds,
    removePendingContacts,
    findConversationPeers,
  }: MobileRouteDependencies,
) {
  app.post(
    '/api/mobile/v0/nostranslation/alerts/challenge',
    mobileAuthentication.authenticate,
    mobileAuthentication.prepareResource,
    translationAlerts.allowWrite,
    translationAlerts.challenge,
  );
  app.post(
    '/api/mobile/v0/nostranslation/alerts/pending',
    mobileAuthentication.authenticate,
    mobileAuthentication.prepareResource,
    translationAlerts.pending,
  );
  app
    .route('/api/mobile/v0/nostranslation/alerts')
    .all(
      mobileAuthentication.authenticate,
      mobileAuthentication.prepareResource,
    )
    .get(translationAlerts.configuration)
    .put(translationAlerts.allowWrite, translationAlerts.register)
    .delete(translationAlerts.unregister);
  app
    .route('/api/mobile/v0/users/unified-push')
    .all(
      mobileAuthentication.authenticate,
      mobileAuthentication.prepareResource,
      resourcePolicy(usersPolicy.isAllowed, '/api/users/unified-push'),
    )
    .get(unifiedPush.configuration)
    .post(unifiedPush.add)
    .delete(unifiedPush.remove);
  app.post(
    '/api/mobile/v0/users/unified-push/test',
    mobileAuthentication.authenticate,
    mobileAuthentication.prepareResource,
    resourcePolicy(usersPolicy.isAllowed, '/api/users/unified-push/test'),
    unifiedPush.test,
  );
  app.route('/api/mobile/v0/members/:mobileMemberId').get(
    mobileAuthentication.authenticate,
    mobileAuthentication.prepareResource,
    function (req, res, next) {
      return userProfile.userMiniByID(
        req,
        res,
        next,
        req.params.mobileMemberId,
      );
    },
    resourcePolicy(usersPolicy.isAllowed, '/api/users/mini/:userId'),
    userProfile.getMiniUser,
  );
  app.post(
    '/api/mobile/v0/contact',
    mobileAuthentication.authenticate,
    mobileAuthentication.prepareResource,
    resourcePolicy(contactsPolicy.isAllowed, '/api/contact'),
    targetedRequestLimit.contactRequest,
    contacts.add,
  );
  app.route('/api/mobile/v0/contact-by/:mobileContactUserId').get(
    mobileAuthentication.authenticate,
    mobileAuthentication.prepareResource,
    function (req, res, next) {
      return contacts.contactByUserId(
        req,
        res,
        next,
        req.params.mobileContactUserId,
      );
    },
    resourcePolicy(contactsPolicy.isAllowed, '/api/contact-by/:contactUserId'),
    contacts.get,
  );
  app.route('/api/mobile/v0/contact/:mobileContactId').delete(
    mobileAuthentication.authenticate,
    mobileAuthentication.prepareResource,
    function (req, res, next) {
      return contacts.contactById(req, res, next, req.params.mobileContactId);
    },
    resourcePolicy(contactsPolicy.isAllowed, '/api/contact/:contactId'),
    contacts.remove,
  );
  app
    .route('/api/mobile/v0/members')
    .get(
      mobileAuthentication.authenticate,
      mobileAuthentication.prepareResource,
      resourcePolicy(usersPolicy.isAllowed, '/api/users'),
      userProfile.search.bind(null, findSearchConnectionIds),
    );
  app.route('/api/mobile/v0/members/:mobileAvatarId/avatar').get(
    mobileAuthentication.authenticate,
    mobileAuthentication.prepareResource,
    function (req, res, next) {
      return userAvatar.userForAvatarByUserId(
        req,
        res,
        next,
        req.params.mobileAvatarId,
      );
    },
    resourcePolicy(usersPolicy.isAllowed, '/api/users/:avatarUserId/avatar'),
    userAvatar.getAvatar,
  );
  app.route('/api/mobile/v0/offers-by/:mobileOfferUserId').get(
    mobileAuthentication.authenticate,
    mobileAuthentication.prepareResource,
    resourcePolicy(offersPolicy.isAllowed, '/api/offers-by/:offerUserId'),
    function (req, res, next) {
      return offers.offersByUserId(
        req,
        res,
        next,
        req.params.mobileOfferUserId,
      );
    },
    offers.listOffersByUser,
  );
  app
    .route('/api/mobile/v0/blocked-users')
    .get(
      mobileAuthentication.authenticate,
      mobileAuthentication.prepareResource,
      resourcePolicy(usersPolicy.isAllowed, '/api/blocked-users'),
      userBlock.getBlockedUsers.bind(null, findConversationPeers),
    );
  app
    .route('/api/mobile/v0/blocked-users/:profileUsername')
    .all(
      mobileAuthentication.authenticate,
      mobileAuthentication.prepareResource,
      mobileAuthentication.loadProfile.bind(null, readReplyStats),
      resourcePolicy(usersPolicy.isAllowed, '/api/blocked-users/:username'),
    )
    .put(userBlock.blockUser.bind(null, removePendingContacts))
    .delete(userBlock.unblockUser);
  app.route('/api/mobile/v0/status').get(mobileAuthentication.status);
  app.get(
    '/auth/mobile/start',
    mobileAuthenticationThrottle.browserHandoff,
    browserHandoff.start,
  );
  app
    .route('/auth/mobile/confirm/:requestId')
    .get(browserHandoff.confirmation)
    .post(browserHandoff.issue);
  app.post(
    '/api/mobile/v0/auth/browser/exchange',
    mobileAuthenticationThrottle.browserHandoff,
    browserHandoff.exchange,
  );
  app.get('/mobile-auth/complete', browserHandoff.androidFallback);
  app
    .route('/api/mobile/v0/auth/signin')
    .post(
      mobileAuthenticationThrottle.signin,
      signinChallenge,
      mobileAuthentication.signin,
    );
  app.post(
    '/api/mobile/v0/auth/mfa/options',
    mobileAuthenticationThrottle.nativeMfa,
    mobileMfa.options,
  );
  app.post(
    '/api/mobile/v0/auth/mfa/code',
    mobileAuthenticationThrottle.nativeMfa,
    mobileMfa.code,
  );
  app.post(
    '/api/mobile/v0/auth/mfa/passkey',
    mobileAuthenticationThrottle.nativeMfa,
    mobileMfa.passkey,
  );
  app
    .route('/api/mobile/v0/auth/refresh')
    .post(mobileAuthenticationThrottle.refresh, mobileAuthentication.refresh);
  app
    .route('/api/mobile/v0/auth/signout')
    .post(mobileAuthentication.authenticate, mobileAuthentication.signout);
  app
    .route('/api/mobile/v0/me')
    .get(mobileAuthentication.authenticate, mobileAuthentication.me);
  app
    .route('/api/mobile/v0/profiles/:profileUsername')
    .get(
      mobileAuthentication.authenticate,
      mobileAuthentication.prepareResource,
      mobileAuthentication.loadProfile.bind(null, readReplyStats),
      resourcePolicy(usersPolicy.isAllowed, '/api/users/:username'),
      mobileAuthentication.profile,
    );

  // These routes deliberately reuse the established domain controllers while
  // the mobile API establishes its own representations. Authentication is
  // always the bearer middleware above: no browser-session cookie is read.
  app
    .route('/api/mobile/v0/offers')
    .get(
      mobileAuthentication.authenticate,
      mobileAuthentication.prepareResource,
      resourcePolicy(offersPolicy.isAllowed, '/api/offers'),
      getOfferSearchLimit(app),
      offers.createListHandler(findSearchConnectionIds),
    )
    .post(
      mobileAuthentication.authenticate,
      mobileAuthentication.prepareResource,
      resourcePolicy(offersPolicy.isAllowed, '/api/offers'),
      offers.create,
    );
  app
    .route('/api/mobile/v0/offers/:mobileOfferId')
    .all(
      mobileAuthentication.authenticate,
      mobileAuthentication.prepareResource,
      resourcePolicy(offersPolicy.isAllowed, '/api/offers/:offerId'),
      function (req, res, next) {
        return offers.offerById(req, res, next, req.params.mobileOfferId);
      },
    )
    .get(offers.getOffer)
    .put(offers.update);
  app.route('/api/mobile/v0/connections').get(
    mobileAuthentication.authenticate,
    mobileAuthentication.prepareResource,
    resourcePolicy(tribesPolicy.isAllowed, '/api/tribes/discovery/connections'),
    function (_req, res, next) {
      res.set('Cache-Control', 'private, no-store');
      return next();
    },
    tribes.listConnections.bind(null, readDiscoveryOfferLocations),
  );
  app
    .route('/api/mobile/v0/circles')
    .get(
      mobileAuthentication.authenticate,
      mobileAuthentication.prepareResource,
      resourcePolicy(tribesPolicy.isAllowed, '/api/tribes'),
      tribes.listTribes,
    );
  app.route('/api/mobile/v0/circles/:slug').get(
    mobileAuthentication.authenticate,
    mobileAuthentication.prepareResource,
    function (req, res, next) {
      Object.assign(req.params, { tribe: req.params.slug });
      return resourcePolicy(tribesPolicy.isAllowed, '/api/tribes/:tribe')(
        req,
        res,
        next,
      );
    },
    function (req, res, next) {
      return tribes.tribeBySlug(
        req,
        res,
        next,
        (req.params as typeof req.params & { tribe: string }).tribe,
      );
    },
    tribes.getTribe,
  );
  app.route('/api/mobile/v0/circles/:slug/members').get(
    mobileAuthentication.authenticate,
    mobileAuthentication.prepareResource,
    function (req, res, next) {
      Object.assign(req.params, { tribe: req.params.slug });
      return resourcePolicy(
        tribesPolicy.isAllowed,
        '/api/tribes/:tribe/members',
      )(req, res, next);
    },
    function (req, res, next) {
      return tribes.tribeBySlug(
        req,
        res,
        next,
        (req.params as typeof req.params & { tribe: string }).tribe,
      );
    },
    tribes.listMembers.bind(null, readDiscoveryOfferLocations),
  );
  app
    .route('/api/mobile/v0/memberships')
    .get(
      mobileAuthentication.authenticate,
      mobileAuthentication.prepareResource,
      resourcePolicy(usersPolicy.isAllowed, '/api/users/memberships'),
      userProfile.getUserMemberships,
    );
  app
    .route('/api/mobile/v0/memberships/:tribeId')
    .post(
      mobileAuthentication.authenticate,
      mobileAuthentication.prepareResource,
      resourcePolicy(usersPolicy.isAllowed, '/api/users/memberships/:tribeId'),
      (req, res) => userProfile.joinTribe(updateCount, req, res),
    )
    .delete(
      mobileAuthentication.authenticate,
      mobileAuthentication.prepareResource,
      resourcePolicy(usersPolicy.isAllowed, '/api/users/memberships/:tribeId'),
      (req, res) => userProfile.leaveTribe(updateCount, req, res),
    );

  app.route('/api/mobile/v0/contacts/:memberId').get(
    mobileAuthentication.authenticate,
    mobileAuthentication.prepareResource,
    resourcePolicy(contactsPolicy.isAllowed, '/api/contacts/:listUserId'),
    function (req, res, next) {
      return contacts.contactListByUser(req, res, next, req.params.memberId);
    },
    contacts.list,
  );
  app
    .route('/api/mobile/v0/experiences')
    .get(
      mobileAuthentication.authenticate,
      mobileAuthentication.prepareResource,
      resourcePolicy(experiencesPolicy.isAllowed, '/api/experiences'),
      experiences.readMany,
    )
    .post(
      mobileAuthentication.authenticate,
      mobileAuthentication.prepareResource,
      resourcePolicy(experiencesPolicy.isAllowed, '/api/experiences'),
      experiences.create,
    );
  app
    .route('/api/mobile/v0/experiences/with/:memberId')
    .get(
      mobileAuthentication.authenticate,
      mobileAuthentication.prepareResource,
      resourcePolicy(experiencesPolicy.isAllowed, '/api/my-experience'),
      function (req, res, next) {
        req.query.userWith = req.params.memberId;
        return experiences.readMine(req, res, next);
      },
    );

  app
    .route('/api/mobile/v0/messages')
    .get(
      mobileAuthentication.authenticate,
      mobileAuthentication.prepareResource,
      resourcePolicy(messagesPolicy.isAllowed, '/api/messages'),
      messages.inbox,
    )
    .post(
      mobileAuthentication.authenticate,
      mobileAuthentication.prepareResource,
      resourcePolicy(messagesPolicy.isAllowed, '/api/messages'),
      messages.send,
    );
  app
    .route('/api/mobile/v0/messages-hosting')
    .get(
      mobileAuthentication.authenticate,
      mobileAuthentication.prepareResource,
      resourcePolicy(messagesPolicy.isAllowed, '/api/messages-hosting'),
      messages.hostingContext,
    );
  app.route('/api/mobile/v0/messages/:memberId').get(
    mobileAuthentication.authenticate,
    mobileAuthentication.prepareResource,
    resourcePolicy(messagesPolicy.isAllowed, '/api/messages/:messageUserId'),
    function (req, res, next) {
      return messages.threadByUser(
        req,
        res,
        next,
        req.params.memberId,
        req.query.markRead !== 'false',
      );
    },
    messages.thread,
  );
  app
    .route('/api/mobile/v0/messages-read')
    .post(
      mobileAuthentication.authenticate,
      mobileAuthentication.prepareResource,
      resourcePolicy(messagesPolicy.isAllowed, '/api/messages-read'),
      mobileAuthentication.validateMessageIds,
      messages.markRead,
    );
  app
    .route('/api/mobile/v0/account')
    .put(
      mobileAuthentication.authenticate,
      mobileAuthentication.prepareResource,
      resourcePolicy(usersPolicy.isAllowed, '/api/users'),
      userProfile.update,
    );
  app
    .route('/api/mobile/v0/profile')
    .put(
      mobileAuthentication.authenticate,
      mobileAuthentication.prepareResource,
      resourcePolicy(usersPolicy.isAllowed, '/api/users'),
      userProfile.update,
    );
  app.post(
    '/api/mobile/v0/profile/nostr/challenge',
    mobileAuthentication.authenticate,
    mobileAuthentication.prepareResource,
    resourcePolicy(usersPolicy.isAllowed, '/api/users/nostr/challenge'),
    nostrChallenge,
  );
  app
    .route('/api/mobile/v0/account/password')
    .post(
      mobileAuthentication.authenticate,
      mobileAuthentication.prepareResource,
      resourcePolicy(usersPolicy.isAllowed, '/api/users/password'),
      targetedRequestLimit.passwordChange,
      userPassword.changePassword,
    );
  app
    .route('/api/mobile/v0/support')
    .post(
      mobileAuthentication.authenticate,
      mobileAuthentication.prepareResource,
      targetedRequestLimit.support,
      support.supportRequest,
    );
};
