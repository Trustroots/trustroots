import { api } from '@trustroots/core/http-client';

export async function getMessages(user1: string, user2: string) {
  return api.post('/api/admin/messages', { user1, user2 });
}

export async function getScammerRecipients(username: string) {
  return api.post('/api/admin/messages/scammer-recipients', {
    username,
  });
}

export async function sendScammerWarning(
  username: string,
  content: string,
  requestId: string,
) {
  return api.post('/api/admin/messages/scammer-warning', {
    username,
    content,
    requestId,
  });
}
