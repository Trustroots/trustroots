import { api } from '@trustroots/core/http-client';

// Block member
export async function block(username: string): Promise<unknown> {
  return api.put(`/api/blocked-users/${username}`);
}

// Unblock member
export async function unblock(username: string): Promise<unknown> {
  return api.delete(`/api/blocked-users/${username}`);
}

// List authenticated user's blocked members
export type BlockedMember = {
  _id: string;
  username: string;
  displayName?: string;
  hasConversation?: boolean;
};

export async function list(): Promise<BlockedMember[]> {
  return api.get<BlockedMember[]>('/api/blocked-users');
}
