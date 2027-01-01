import { api } from '@trustroots/core/http-client';
import type { MemberList, MemberSort } from './member-list';

export interface UserSearchOptions {
  page?: number;
  role?: string;
  sort?: MemberSort;
  [key: string]: string | number | boolean | null | undefined | object;
}

export async function searchUsers(
  search: string,
  options: UserSearchOptions = {},
) {
  return api.post<MemberList>('/api/admin/users', {
    search,
    ...options,
  });
}

export async function listUsersByRole(
  role: string,
  options: UserSearchOptions = {},
) {
  return api.post<MemberList>('/api/admin/users/by-role', {
    role,
    ...options,
  });
}

export async function listUsersByLastIpHash(
  ipHash: string | null,
  options: UserSearchOptions = {},
) {
  return api.post<MemberList>('/api/admin/users/by-last-ip-hash', {
    ipHash,
    ...options,
  });
}

export async function getUser(id: string) {
  return api.post('/api/admin/user', { id });
}

export async function getUserByUsername(
  username: string,
  signal?: AbortSignal,
) {
  return api.post(
    '/api/admin/user',
    { username },
    ...(signal ? [{ signal }] : []),
  );
}

export async function setUserRole(id: string, role: string, action?: string) {
  return api.post('/api/admin/user/change-role', {
    id,
    role,
    ...(action === undefined ? {} : { action }),
  });
}

export async function deleteMember(
  id: string,
  username: string,
  reason: string,
  keywords: string[] = [],
): Promise<DeleteMemberResult> {
  return api.post('/api/admin/user/delete', {
    id,
    username,
    reason,
    keywords,
  });
}

export interface DeleteMemberResult {
  message: string;
  cleanupIncomplete: boolean;
}

export async function unsuspendMember(
  id: string,
  reason: string,
): Promise<{ changed: boolean; message: string }> {
  return api.post('/api/admin/user/unsuspend', {
    id,
    reason,
    confirmed: true,
  });
}
