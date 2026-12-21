import type { CoreRouteDependencies } from './routes/core.server.routes.mts';
import type { ServerModule } from './server-module.mts';

export default {
  directory: import.meta.dirname,
  registerRoutes: async (app, services) =>
    (await import('./routes/core.server.routes.mts')).default(app, services),
} satisfies ServerModule<CoreRouteDependencies>;
