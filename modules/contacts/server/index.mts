import type { ServerModule } from '../../core/server/server-module.mts';
import type { EffectiveMetInRealLifeForPairs } from './controllers/contacts.server.controller.mts';

export default {
  directory: import.meta.dirname,
  registerRoutes: async (app, services) =>
    (await import('./routes/contacts.server.routes.mts')).default(
      app,
      services.effectiveMetInRealLifeForPairs,
    ),
} satisfies ServerModule<{
  effectiveMetInRealLifeForPairs: EffectiveMetInRealLifeForPairs;
}>;
