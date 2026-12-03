import { api } from '@trustroots/core/http-client';
import type { StaffBlocker } from '../../shared/staff-blockers';

export async function getStaffBlockers(): Promise<StaffBlocker[]> {
  return api.get<StaffBlocker[]>('/api/admin/staff-blockers');
}
