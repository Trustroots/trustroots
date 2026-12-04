import { defineServerModule } from '../../core/server/server-module.mts';

export default defineServerModule({
  directory: import.meta.dirname,
  registerRoutes: async app => {
    (await import('./routes/sparkpost.server.routes.mts')).default(app);
  },
});
