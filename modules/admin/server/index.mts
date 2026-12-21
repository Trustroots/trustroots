import type { ServerModule } from '../../core/server/server-module.mts';
import type { CoreRouteDependencies } from '../../core/server/routes/core.server.routes.mts';
import type { UserAccountCleanup } from '../../users/server/services/user-account.server.contract.mts';

export default {
  directory: import.meta.dirname,
  registerRoutes: async (app, services) => {
    (await import('./routes/admin.email-replies.server.routes.mts')).default(
      app,
    );
    (await import('./routes/admin.server.routes.mts')).default(
      app as never,
      services,
      services.findPublicNip05Usernames,
    );
  },
} satisfies ServerModule<UserAccountCleanup & CoreRouteDependencies>;
