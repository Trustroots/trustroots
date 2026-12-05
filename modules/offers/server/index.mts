import type { ServerModule } from '../../core/server/server-module.mts';
import type { UserAccountServices } from '../../users/server/services/user-account.server.contract.mts';

export default {
  directory: import.meta.dirname,
  registerRoutes: async (app, services) =>
    (await import('./routes/offers.server.routes.mts')).default(
      app,
      services.findSearchConnectionIds,
    ),
} satisfies ServerModule<Pick<UserAccountServices, 'findSearchConnectionIds'>>;
