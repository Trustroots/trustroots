import { api } from '@trustroots/core/http-client';

export interface Volunteer {
  _id: string;
  firstName?: string;
  username: string;
}

export interface VolunteersResponse {
  alumni: Volunteer[];
  volunteers: Volunteer[];
}

export async function getVolunteers(): Promise<VolunteersResponse> {
  return api.get<VolunteersResponse>('/api/volunteers');
}
