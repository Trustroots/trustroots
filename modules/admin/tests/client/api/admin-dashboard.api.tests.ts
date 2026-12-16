import axios from 'axios';
import { response } from '@/modules/core/tests/client/api/axios-response';

import {
  getAdminDashboard,
  type AdminDashboard,
} from '@/modules/admin/client/api/admin-dashboard.api';

const axiosMock = vi.mocked(axios);

vi.mock(
  'axios',
  async () => await import('@/modules/core/tests/client/api/axios.mock'),
);

afterEach(() => {
  vi.clearAllMocks();
});

describe('admin dashboard api', () => {
  it('fetches dashboard stats', async () => {
    const data: AdminDashboard = {
      negativeExperiences: [],
      threadVotes: [],
      topMessengers: [],
    };
    axiosMock.get.mockResolvedValueOnce(response(data));

    await expect(getAdminDashboard()).resolves.toBe(data);
    expect(axiosMock.get).toHaveBeenCalledWith('/api/admin/dashboard');
  });
});
