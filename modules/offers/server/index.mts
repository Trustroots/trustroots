import type { ServerModule } from '../../core/server/server-module.mts';
import type { FindOfferMemberIds } from './controllers/offers.server.controller.mts';

export default {
  directory: import.meta.dirname,
  registerRoutes: async (app, services) =>
    (await import('./routes/offers.server.routes.mts')).default(
      app,
      services.findSearchConnectionIds,
      services.findAwaitingReplyIds,
    ),
} satisfies ServerModule<{
  findSearchConnectionIds: FindOfferMemberIds;
  findAwaitingReplyIds: FindOfferMemberIds;
}>;
