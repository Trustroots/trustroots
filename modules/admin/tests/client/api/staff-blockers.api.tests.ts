import axios from 'axios';
import { response } from '@/modules/core/tests/client/api/axios-response';
import { getStaffBlockers } from '@/modules/admin/client/api/staff-blockers.api';
import type { StaffBlocker } from '@/modules/admin/shared/staff-blockers';

vi.mock(
  'axios',
  async () => await import('@/modules/core/tests/client/api/axios.mock'),
);

const axiosMock = vi.mocked(axios);

it('gets the staff blocker list allowed for the current user', async () => {
  const data: StaffBlocker[] = [
    { _id: 'staff-1', username: 'staff', blockedBy: [] },
  ];
  axiosMock.get.mockResolvedValueOnce(response(data));

  await expect(getStaffBlockers()).resolves.toBe(data);
  expect(axiosMock.get).toHaveBeenCalledWith('/api/admin/staff-blockers');
});
