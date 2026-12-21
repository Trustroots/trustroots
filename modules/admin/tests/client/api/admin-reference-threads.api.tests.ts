import { axiosMock } from '@/modules/core/tests/client/api/axios-fixture';
import { response } from '@/modules/core/tests/client/api/axios-response';

import {
  getReferenceThreads,
  type ReferenceThread,
} from '@/modules/admin/client/api/admin-reference-threads.api';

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
