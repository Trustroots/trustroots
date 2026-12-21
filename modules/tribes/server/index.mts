import { defineServerModule } from '../../core/server/server-module.mts';
import { memberCircles } from './services/member-circles.server.service.mts';
import type { ReadDiscoveryOfferLocations } from './controllers/tribes.server.controller.mts';

export default defineServerModule<{
  readDiscoveryOfferLocations: ReadDiscoveryOfferLocations;
}>({
  directory: import.meta.dirname,
  memberData: memberCircles,
  registerRoutes: async (app, services) => {
    (await import('./routes/tribes.server.routes.mts')).default(
      app,
      services.readDiscoveryOfferLocations,
    );
  },
});
