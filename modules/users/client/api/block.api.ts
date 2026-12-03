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
export async function list(): Promise<unknown> {
  return api.get(`/api/blocked-users`);
}
