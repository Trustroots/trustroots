import type { ServerModule } from '../../core/server/server-module.mts';
import type { UserAccountServices } from './services/user-account.server.contract.mts';
import type { RemovePendingContacts } from './services/user-contacts.server.contract.mts';

export default {
  directory: import.meta.dirname,
  configure: async app =>
    (await import('./config/users.config.server.mts')).default(app as never),
  registerRoutes: async (expressApp, services) => {
    const app = expressApp as never;
    (await import('./routes/auth.server.routes.mts')).default(app);
    (await import('./routes/passkeys.server.routes.mts')).default(expressApp);
    (await import('./routes/sessions.server.routes.mts')).default(app);
    (await import('./routes/users-block.server.routes.mts')).default(
      app,
      services.removePendingContacts,
    );
    (await import('./routes/users.server.routes.mts')).default(app, services);
  },
} satisfies ServerModule<
  UserAccountServices & { removePendingContacts: RemovePendingContacts }
>;
