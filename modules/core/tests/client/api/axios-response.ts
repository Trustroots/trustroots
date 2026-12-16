import type { AxiosResponse } from 'axios';

const { AxiosHeaders } = await vi.importActual<typeof import('axios')>('axios');

export function response<T>(data: T): AxiosResponse<T> {
  const headers = new AxiosHeaders();
  return { data, status: 200, statusText: 'OK', headers, config: { headers } };
}
