import { defineServerModule } from '../../core/server/server-module.mts';
import { memberOffers } from './services/member-offers.server.service.mts';

type Routes = typeof import('./routes/offers.server.routes.mts');

export default defineServerModule<{
  findSearchConnectionIds: Parameters<Routes['default']>[1];
  findAwaitingReplyIds: Parameters<Routes['default']>[2];
}>({
  directory: import.meta.dirname,
  memberData: memberOffers,
  registerRoutes: async (app, services) => {
    (await import('./routes/offers.server.routes.mts')).default(
      app,
      services.findSearchConnectionIds,
      services.findAwaitingReplyIds,
    );
  },
});
