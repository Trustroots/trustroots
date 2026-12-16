import axios from 'axios';
import { response } from '@/modules/core/tests/client/api/axios-response';

import {
  getThreads,
  type AdminThread,
} from '@/modules/admin/client/api/threads.api';

vi.mock(
  'axios',
  async () => await import('@/modules/core/tests/client/api/axios.mock'),
);

const axiosMock = vi.mocked(axios);

afterEach(() => {
  vi.clearAllMocks();
});

describe('admin threads api', () => {
  it('fetches threads by user id and username', async () => {
    const data: AdminThread[] = [
      {
        _id: 'thread-1',
        userFromProfile: [],
        userToProfile: [],
        read: false,
        updated: '2025-01-02T00:00:00.000Z',
      },
    ];
    axiosMock.post.mockResolvedValueOnce(response(data));

    const options: Parameters<typeof getThreads>[0] = {
      userId: 'user-1',
      username: 'alice',
    };
    await expect(getThreads(options)).resolves.toBe(data);
    expect(axiosMock.post).toHaveBeenCalledWith('/api/admin/threads', {
      userId: 'user-1',
      username: 'alice',
    });
  });

  it('defaults user id and username to empty strings', async () => {
    axiosMock.post.mockResolvedValueOnce(response([]));

    await getThreads({});
    expect(axiosMock.post).toHaveBeenCalledWith('/api/admin/threads', {
      userId: '',
      username: '',
    });
  });
});
