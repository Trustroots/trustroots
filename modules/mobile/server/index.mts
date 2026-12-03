import { defineServerModule } from '../../core/server/server-module.mts';
import type {
  MobileRouteDependencies,
  RegisterMobileRoutes,
} from './routes/mobile-authentication.server.routes.cts';

export default defineServerModule<MobileRouteDependencies>({
  directory: import.meta.dirname,
  registerRoutes: async (app, services) => {
    // TypeScript does not type a CommonJS `module.exports` assignment.
    const routes =
      (await import('./routes/mobile-authentication.server.routes.cts')) as unknown as {
        default: RegisterMobileRoutes;
      };
    routes.default(app, services);
  },
});
