import { defineServerModule } from '../../core/server/server-module.mts';
import { memberMessages } from './services/member-messages.server.service.mts';

export default defineServerModule({
  directory: import.meta.dirname,
  memberData: memberMessages,
  registerRoutes: async app => {
    (await import('./routes/messages.server.routes.mts')).default(app);
  },
});
