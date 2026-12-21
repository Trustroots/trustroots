import type { Express } from 'express';

import {
  parameterHandler,
  routeHandler,
} from '../../../core/server/middleware/handlers.mts';
import offersPolicy from './../policies/offers.server.policy.mts';
import offers, {
  type FindOfferMemberIds,
} from '../controllers/offers.server.controller.mts';
import { getOfferSearchLimit } from '../middleware/offer-search-limit.server.middleware.mts';

/**
 * Module dependencies.
 */
function register(
  app: Express,
  findConnections: FindOfferMemberIds,
  findAwaitingReplyIds: FindOfferMemberIds,
) {
  app
    .route('/api/offers-by/:offerUserId')
    .all(routeHandler(offersPolicy.isAllowed))
    .get(routeHandler(offers.listOffersByUser));
  app
    .route('/api/offers')
    .all(routeHandler(offersPolicy.isAllowed))
    .get(
      getOfferSearchLimit(app),
      routeHandler(
        offers.createListHandler(findConnections, findAwaitingReplyIds),
      ),
    )
    .post(routeHandler(offers.create));
  app
    .route('/api/offers/:offerId')
    .all(routeHandler(offersPolicy.isAllowed))
    .get(routeHandler(offers.getOffer))
    .delete(routeHandler(offers.delete))
    .put(routeHandler(offers.update));

  // Finish by binding the middleware
  app.param('offerUserId', parameterHandler(offers.offersByUserId));
  app.param('offerId', parameterHandler(offers.offerById));
}
export { register };
export default register;
