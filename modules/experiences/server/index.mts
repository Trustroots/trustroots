import { defineServerModule } from '../../core/server/server-module.mts';
import { memberExperiences } from './services/member-experiences.server.service.mts';

export default defineServerModule({
  directory: import.meta.dirname,
  memberData: memberExperiences,
  registerRoutes: async app => {
    (await import('./routes/experiences.server.routes.mts')).default(app);
  },
});
