import type { FindPublicNip05Usernames } from '../../core/server/controllers/featured-nostr-notes.server.controller.mts';
import {
  defineServerModule,
  type MemberDataProvider,
} from '../../core/server/server-module.mts';

export default defineServerModule<{
  memberData: readonly MemberDataProvider[];
  findPublicNip05Usernames: FindPublicNip05Usernames;
}>({
  directory: import.meta.dirname,
  registerRoutes: async (app, services) => {
    (await import('./routes/admin.email-replies.server.routes.mts')).default(
      app,
    );
    (await import('./routes/admin.server.routes.mts')).default(
      app,
      services.memberData,
      services.findPublicNip05Usernames,
    );
  },
});
