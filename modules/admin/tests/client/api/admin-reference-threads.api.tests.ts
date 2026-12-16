import axios from 'axios';
import { response } from '@/modules/core/tests/client/api/axios-response';

import {
  getReferenceThreads,
  type ReferenceThread,
} from '@/modules/admin/client/api/admin-reference-threads.api';

vi.mock(
  'axios',
  async () => await import('@/modules/core/tests/client/api/axios.mock'),
);

const axiosMock = vi.mocked(axios);

afterEach(() => {
  vi.clearAllMocks();
});

describe('admin reference-threads api', () => {
  it('fetches reference threads', async () => {
    const data: ReferenceThread[] = [
      { _id: 'ref-1', created: '2025-01-02T00:00:00.000Z' },
    ];
    axiosMock.get.mockResolvedValueOnce(response(data));

    await expect(getReferenceThreads()).resolves.toBe(data);
    expect(axiosMock.get).toHaveBeenCalledWith('/api/admin/reference-threads');
  });
});
