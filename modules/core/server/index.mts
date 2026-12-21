import type { CoreRouteDependencies } from './routes/core.server.routes.mts';
import { defineServerModule } from './server-module.mts';

export default defineServerModule<CoreRouteDependencies>({
  directory: import.meta.dirname,
  catchAll: true,
  registerRoutes: async (app, services) => {
    (await import('./routes/core.server.routes.mts')).default(app, services);
  },
});
