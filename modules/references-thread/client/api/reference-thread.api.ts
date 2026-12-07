import { api } from '@trustroots/core/http-client';

export interface ReferenceThreadData {
  reference: 'yes' | 'no';
  created: string | Date;
}

export interface ReferenceAnswer {
  answer: boolean;
  message?: string;
}

export async function get(userTo: string): Promise<ReferenceThreadData | null> {
  return api.get(`/api/references-thread/${userTo}`);
}

export async function send(
  answer: 'yes' | 'no',
  userTo: string,
): Promise<unknown> {
  return api.post(`/api/references-thread`, {
    reference: answer,
    userTo,
  });
}
