import { defineServerModule } from '../../core/server/server-module.mts';
import type { UserAccountServices } from './services/user-account.server.contract.mts';
import type { RemovePendingContacts } from './services/user-contacts.server.contract.mts';

export default defineServerModule<
  UserAccountServices & { removePendingContacts: RemovePendingContacts }
>({
  directory: import.meta.dirname,
  configure: async app => {
    await (await import('./config/users.config.server.mts')).default(app);
  },
  registerRoutes: async (app, services) => {
    (await import('./routes/auth.server.routes.mts')).default(app);
    (await import('./routes/passkeys.server.routes.mts')).default(app);
    (await import('./routes/sessions.server.routes.mts')).default(app);
    (await import('./routes/users-block.server.routes.mts')).default(
      app,
      services.removePendingContacts,
    );
    (await import('./routes/users.server.routes.mts')).default(app, services);
  },
});
