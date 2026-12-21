import type { Express } from 'express';

import { routeHandler } from '../../../core/server/middleware/handlers.mts';
import support from './../controllers/support.server.controller.mts';
import targetedRequestLimit from '../../../core/server/middleware/targeted-request-limit.server.middleware.mts';

/**
 * Module dependencies.
 */

const registerRoutes = function (app: Express) {
  app
    .route('/api/support')
    .post(
      routeHandler(targetedRequestLimit.support),
      routeHandler(support.supportRequest),
    );
};
export { registerRoutes };
export default registerRoutes;
