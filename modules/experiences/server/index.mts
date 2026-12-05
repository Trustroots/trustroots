import type { ServerModule } from '../../core/server/server-module.mts';

export default {
  directory: import.meta.dirname,
  registerRoutes: async app =>
    (await import('./routes/experiences.server.routes.mts')).default(app),
} satisfies ServerModule;
