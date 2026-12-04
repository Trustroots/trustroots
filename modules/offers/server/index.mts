import { defineServerModule } from '../../core/server/server-module.mts';

type Routes = typeof import('./routes/offers.server.routes.mts');

export default defineServerModule<{
  findSearchConnectionIds: Parameters<Routes['default']>[1];
}>({
  directory: import.meta.dirname,
  registerRoutes: async (app, services) => {
    (await import('./routes/offers.server.routes.mts')).default(
      app,
      services.findSearchConnectionIds,
    );
  },
});
