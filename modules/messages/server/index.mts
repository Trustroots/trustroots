import type { ServerModule } from '../../core/server/server-module.mts';

export default {
  directory: import.meta.dirname,
  registerRoutes: async app =>
    (await import('./routes/messages.server.routes.mts')).default(app),
} satisfies ServerModule;
