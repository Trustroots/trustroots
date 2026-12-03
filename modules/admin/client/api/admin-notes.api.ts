import { api } from '@trustroots/core/http-client';

export async function addNote({
  note,
  userId,
}: {
  note: string;
  userId: string;
}) {
  return api.post('/api/admin/notes', { note, userId });
}

export async function listNotes(userId: string) {
  return api.get(`/api/admin/notes?userId=${userId}`);
}
