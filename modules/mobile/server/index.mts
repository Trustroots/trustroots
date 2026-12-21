import type { ServerModule } from '../../core/server/server-module.mts';
import type {
  MobileRouteDependencies,
  RegisterMobileRoutes,
} from './routes/mobile-authentication.server.routes.cts';

export default {
  directory: import.meta.dirname,
  registerRoutes: async (app, services) => {
    const routes =
      (await import('./routes/mobile-authentication.server.routes.cts')) as unknown as {
        default: RegisterMobileRoutes;
      };
    routes.default(app, services);
  },
} satisfies ServerModule<MobileRouteDependencies>;
