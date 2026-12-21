import type { Express } from 'express';

import { routeHandler } from '../../../core/server/middleware/handlers.mts';
import { list as listVolunteers } from './../controllers/pages.volunteers.server.controller.mts';
import { list as listGreeters } from './../controllers/pages.greeters.server.controller.mts';

/**
 * Public pages APIs (team volunteers, greeters roster). Not admin-only routes.
 */

const registerRoutes = (app: Express) => {
  app.route('/api/volunteers').get(routeHandler(listVolunteers));
  app.route('/api/greeters').get(routeHandler(listGreeters));
};
export default registerRoutes;
