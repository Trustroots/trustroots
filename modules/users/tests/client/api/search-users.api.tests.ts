import axios, { type AxiosResponse } from 'axios';

import { searchUsers } from '@/modules/users/client/api/search-users.api';

vi.mock(
  'axios',
  async () => await import('@/modules/core/tests/client/api/axios.mock'),
);

const axiosMock = vi.mocked(axios);
const AxiosHeaders = (await vi.importActual<typeof import('axios')>('axios'))
  .AxiosHeaders;

function response<T>(data: T): AxiosResponse<T> {
  const headers = new AxiosHeaders();
  return { data, status: 200, statusText: 'OK', headers, config: { headers } };
}

afterEach(() => {
  vi.clearAllMocks();
});

describe('search-users api', () => {
  it('searches users by query string', async () => {
    const result = response([{ _id: 'user-1' }]);
    axiosMock.get.mockResolvedValueOnce(result);

    await expect(searchUsers('alice')).resolves.toBe(result.data);
    expect(axiosMock.get).toHaveBeenCalledWith('/api/users?search=alice', {
      timeout: 10000,
    });
  });
});

it('encodes punctuation in the query as data', async () => {
  axiosMock.get.mockResolvedValueOnce(response([]));
  await searchUsers('Alex & Sam');
  expect(axiosMock.get).toHaveBeenCalledWith(
    '/api/users?search=Alex%20%26%20Sam',
    {
      timeout: 10000,
    },
  );
});

it('scopes a member query to confirmed contacts when requested', async () => {
  axiosMock.get.mockResolvedValueOnce(response([]));
  await searchUsers('Exampleville', true);
  expect(axiosMock.get).toHaveBeenCalledWith(
    '/api/users?search=Exampleville&connectionsOnly=true',
    { timeout: 10000 },
  );
});

it('sends member filters with the text query', async () => {
  axiosMock.get.mockResolvedValueOnce(response([]));
  await searchUsers('Exampleville', {
    connectionsOnly: true,
    types: ['host', 'meet'],
    volunteering: true,
    onlineRecently: true,
    tribes: ['55df2def94b599e21d251c05'],
    languages: ['en', 'fr'],
  });
  expect(axiosMock.get).toHaveBeenCalledWith(
    '/api/users?search=Exampleville&connectionsOnly=true&types=host%2Cmeet&volunteering=true&onlineRecently=true&tribes=55df2def94b599e21d251c05&languages=en%2Cfr',
    { timeout: 10000 },
  );
});

it('omits inactive member filters', async () => {
  axiosMock.get.mockResolvedValueOnce(response([]));
  await searchUsers('Exampleville', {
    connectionsOnly: false,
    types: [],
    volunteering: false,
    onlineRecently: false,
    tribes: [],
    languages: [],
  });
  expect(axiosMock.get).toHaveBeenCalledWith('/api/users?search=Exampleville', {
    timeout: 10000,
  });
});
