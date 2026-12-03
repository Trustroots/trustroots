import { defineServerModule } from '../../core/server/server-module.mts';
import { memberContacts } from './services/member-contacts.server.service.mts';

export default defineServerModule({
  directory: import.meta.dirname,
  memberData: memberContacts,
  registerRoutes: async app => {
    (await import('./routes/contacts.server.routes.mts')).default(app);
  },
});
