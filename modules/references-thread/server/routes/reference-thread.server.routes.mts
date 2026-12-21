import type { Express } from 'express';

import {
  parameterHandler,
  routeHandler,
} from '../../../core/server/middleware/handlers.mts';
import referenceThreadPolicy from './../policies/reference-thread.server.policy.mts';
import referenceThread from './../controllers/reference-thread.server.controller.mts';

/**
 * Module dependencies.
 */
function register(app: Express) {
  app
    .route('/api/references-thread/:referenceThreadUserToId')
    .all(routeHandler(referenceThreadPolicy.isAllowed))
    .get(routeHandler(referenceThread.readReferenceThread));
  app
    .route('/api/references-thread')
    .all(routeHandler(referenceThreadPolicy.isAllowed))
    .post(routeHandler(referenceThread.createReferenceThread));

  // Finish by binding the middleware
  app.param(
    'referenceThreadUserToId',
    parameterHandler(referenceThread.readReferenceThreadById),
  );
}
export { register };
export default register;
