import type { ServerModule } from '../../core/server/server-module.mts';
import type { ReadDiscoveryOfferLocations } from './controllers/tribes.server.controller.mts';

export default {
  directory: import.meta.dirname,
  registerRoutes: async (app, services) =>
    (await import('./routes/tribes.server.routes.mts')).default(
      app,
      services.readDiscoveryOfferLocations,
    ),
} satisfies ServerModule<{
  readDiscoveryOfferLocations: ReadDiscoveryOfferLocations;
}>;
