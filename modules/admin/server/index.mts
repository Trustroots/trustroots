import { defineServerModule } from '../../core/server/server-module.mts';
import type { FindPublicNip05Usernames } from '../../core/server/controllers/featured-nostr-notes.server.controller.mts';
import type { UserAccountCleanup } from '../../users/server/services/user-account.server.contract.mts';

export default defineServerModule<
  UserAccountCleanup & { findPublicNip05Usernames: FindPublicNip05Usernames }
>({
  directory: import.meta.dirname,
  registerRoutes: async (app, services) => {
    (await import('./routes/admin.email-replies.server.routes.mts')).default(
      app,
    );
    (await import('./routes/admin.server.routes.mts')).default(
      app,
      services,
      services.findPublicNip05Usernames,
    );
  },
});
