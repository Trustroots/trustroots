import axios from '@trustroots/core/http-client';
import {
  getGravatarPhotoCheck,
  getGravatarUsage,
  startGravatarPhotoCheck,
} from '@/modules/admin/client/api/gravatar.api';
vi.mock(
  'axios',
  async () => await import('@/modules/core/tests/client/api/axios.mock'),
);
it('requests the selected page of Gravatar members', async () => {
  const data = {
    accounts: 0,
    members: [],
    page: 2,
    hasNextPage: false,
    measuredAt: '2026-11-06T12:00:00Z',
  };
  vi.mocked(axios.get).mockResolvedValue({ data });
  await expect(getGravatarUsage(2)).resolves.toEqual(data);
  expect(axios.get).toHaveBeenCalledWith('/api/admin/gravatar', {
    params: { page: 2 },
  });
  await expect(
    getGravatarUsage(2, { column: 'seen', direction: 'descending' }),
  ).resolves.toEqual(data);
  expect(axios.get).toHaveBeenLastCalledWith('/api/admin/gravatar', {
    params: { page: 2, sort: 'seen', direction: 'descending' },
  });
});

it('reads and starts the Gravatar photo check', async () => {
  const url = '/api/admin/gravatar/photo-check';
  const data = {
    state: 'running',
    startedAt: '2026-11-06T12:00:00Z',
    counts: { available: 0, unavailable: 0, inconclusive: 0 },
  };
  vi.mocked(axios.get).mockResolvedValue({ data: null });
  vi.mocked(axios.post).mockResolvedValue({ data });
  await expect(getGravatarPhotoCheck()).resolves.toBeNull();
  expect(axios.get).toHaveBeenLastCalledWith(url);
  await expect(startGravatarPhotoCheck()).resolves.toEqual(data);
  expect(axios.post).toHaveBeenLastCalledWith(url);
  await expect(startGravatarPhotoCheck(true)).resolves.toEqual(data);
  expect(axios.post).toHaveBeenLastCalledWith(`${url}?cleanup=1`);
});
