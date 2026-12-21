import type { Express } from 'express';

import { routeHandler } from '../../../core/server/middleware/handlers.mts';
import statistics from './../controllers/statistics.server.controller.mts';

export default function (app: Express) {
  // Setting up the statistics api
  app
    .route('/api/statistics')
    .post(routeHandler(statistics.collectStatistics))
    .get(routeHandler(statistics.getPublicStatistics));
}
