import { api } from '@trustroots/core/http-client';

export interface Greeter {
  _id: string;
  username: string;
  displayName: string;
}

export async function getGreeters(): Promise<{ greeters: Greeter[] }> {
  return api.get<{ greeters: Greeter[] }>('/api/greeters');
}
