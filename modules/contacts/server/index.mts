import { defineServerModule } from '../../core/server/server-module.mts';
import type { EffectiveMetInRealLifeForPairs } from './controllers/contacts.server.controller.mts';
import { memberContacts } from './services/member-contacts.server.service.mts';

export default defineServerModule<{
  effectiveMetInRealLifeForPairs: EffectiveMetInRealLifeForPairs;
}>({
  directory: import.meta.dirname,
  memberData: memberContacts,
  registerRoutes: async (app, services) => {
    (await import('./routes/contacts.server.routes.mts')).default(
      app,
      services.effectiveMetInRealLifeForPairs,
    );
  },
});
