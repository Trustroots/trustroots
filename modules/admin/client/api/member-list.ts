export interface MemberSort {
  column: 'created' | 'displayName' | 'email' | 'lastIpHash' | 'username';
  direction: 'ascending' | 'descending';
}

export const DEFAULT_MEMBER_LIST_SORT: MemberSort = {
  column: 'username',
  direction: 'ascending',
};

/** List endpoints return flat rows. The member report has a separate profile. */
export interface MemberListRow {
  _id: string;
  created?: string | number;
  displayName?: string;
  email?: string;
  emailTemporary?: string;
  lastIpHash?: string;
  public?: boolean;
  removeProfileExpires?: string;
  removeProfileToken?: string;
  resetPasswordExpires?: string;
  resetPasswordToken?: string;
  roles?: string[];
  username?: string;
}

export interface MemberList {
  users: MemberListRow[];
  pagination: {
    page: number;
    pageSize: number;
    total: number;
    totalPages: number;
  };
  sort: MemberSort;
}
