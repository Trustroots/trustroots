import { axiosMock } from '@/modules/core/tests/client/api/axios-fixture';
import { response } from '@/modules/core/tests/client/api/axios-response';

import {
  getAdminDashboard,
  type AdminDashboard,
} from '@/modules/admin/client/api/admin-dashboard.api';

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
