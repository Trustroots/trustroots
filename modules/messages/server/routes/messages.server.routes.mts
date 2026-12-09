import type { Application } from 'express';
import messagesPolicy from '../policies/messages.server.policy.mts';
import messages from '../controllers/messages.server.controller.mts';

function register(app: Application): void {
  app
    .route('/api/messages-hosting')
    .all(messagesPolicy.isAllowed)
    .get(messages.hostingContext);
  app
    .route('/api/messages')
    .all(messagesPolicy.isAllowed)
    .get(messages.inbox)
    .post(messages.send);
  app
    .route('/api/messages/:messageUserId')
    .all(messagesPolicy.isAllowed)
    .get(messages.thread);
  app
    .route('/api/messages/:conversationUserId/met-in-real-life')
    .all(messagesPolicy.isAllowed)
    .get(messages.metInRealLife)
    .put(messages.metInRealLife);
  app
    .route('/api/messages-read')
    .all(messagesPolicy.isAllowed)
    .post(messages.markRead);
  app
    .route('/api/messages-count')
    .all(messagesPolicy.isAllowed)
    .get(messages.messagesCount);
  app
    .route('/api/messages-sync')
    .all(messagesPolicy.isAllowed)
    .get(messages.sync);

  app
    .route('/api/messages-preview')
    .all(messagesPolicy.isAllowed)
    .post(messages.preview);

  // Finish by binding the message middleware
  app.param('messageUserId', (req, res, next, userId) =>
    messages.threadByUser(req, res, next, userId),
  );
}

export { register };
export default register;
