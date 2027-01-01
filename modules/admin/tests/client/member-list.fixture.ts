import type { MemberList } from '../../client/api/member-list';

export function makeMemberList(
  users: MemberList['users'],
  overrides: Partial<MemberList> = {},
): MemberList {
  return {
    pagination: {
      page: 1,
      pageSize: 150,
      total: users.length,
      totalPages: users.length ? 1 : 0,
    },
    sort: { column: 'username', direction: 'ascending' },
    users,
    ...overrides,
  };
}
