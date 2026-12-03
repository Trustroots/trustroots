import axios from '@trustroots/core/http-client';
import {
  getGreeters,
  type Greeter,
} from '@/modules/pages/client/api/greeters.api';

vi.mock(
  'axios',
  async () => await import('@/modules/core/tests/client/api/axios.mock'),
);

const mockedGet = vi.mocked(axios.get);

describe('greeters api', () => {
  it('fetches the public greeter roster', async () => {
    const data: { greeters: Greeter[] } = {
      greeters: [
        {
          _id: 'g1',
          username: 'river',
          displayName: 'River Host',
        },
      ],
    };
    mockedGet.mockResolvedValueOnce({ data });

    await expect(getGreeters()).resolves.toBe(data);
    expect(mockedGet).toHaveBeenCalledWith('/api/greeters');
  });
});
