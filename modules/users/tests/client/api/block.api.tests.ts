import { axiosMock } from '@/modules/core/tests/client/api/axios-fixture';
import { response } from '@/modules/core/tests/client/api/axios-response';

import { block, unblock, list } from '@/modules/users/client/api/block.api';

describe('block api', () => {
  it('blocks a member', async () => {
    const data = { blocked: true };
    axiosMock.put.mockResolvedValueOnce(response(data));

    await expect(block('spammer')).resolves.toBe(data);
    expect(axiosMock.put).toHaveBeenCalledWith('/api/blocked-users/spammer');
  });

  it('unblocks a member', async () => {
    const data = { blocked: false };
    axiosMock.delete.mockResolvedValueOnce(response(data));

    await expect(unblock('spammer')).resolves.toBe(data);
    expect(axiosMock.delete).toHaveBeenCalledWith('/api/blocked-users/spammer');
  });

  it('lists blocked members', async () => {
    const data = ['spammer', 'troll'];
    axiosMock.get.mockResolvedValueOnce(response(data));

    await expect(list()).resolves.toBe(data);
    expect(axiosMock.get).toHaveBeenCalledWith('/api/blocked-users');
  });
});
