import * as supportApi from '@/modules/admin/client/api/support.api';
import React from 'react';
import {
  act,
  fireEvent,
  renderHook,
  screen,
  within,
  waitFor,
} from '@testing-library/react';
import { renderWithQueries } from '@/testutils/client/query.testutil';

import { useNavigate } from '@tanstack/react-router';
import MemberAdmin, {
  useAdminUserReport,
  type MemberRecord as AdminUserRecord,
  InfoTable,
} from '@/modules/admin/client/components/AdminUser.component';
import AdminUserResultsTable from '@/modules/admin/client/components/AdminUserResultsTable.component';
import * as usersApi from '@/modules/admin/client/api/users.api';

vi.mock('@/modules/admin/client/api/support.api');
function AdminUser(
  props: Omit<React.ComponentProps<typeof MemberAdmin>, 'MemberProfile'>,
) {
  return <MemberAdmin {...props} MemberProfile={MockProfilePage} />;
}

vi.mock('@trustroots/core/auth', async () =>
  (await import('@/testutils/client/auth.testutil')).mockAuthModule(),
);

type MemberList = {
  users: AdminUserRecord[];
  pagination: NonNullable<
    React.ComponentProps<typeof AdminUserResultsTable>['pagination']
  >;
  sort: React.ComponentProps<typeof AdminUserResultsTable>['sort'];
};
type MemberListRow = React.ComponentProps<
  typeof AdminUserResultsTable
>['userResults'][number] & { displayName?: string; public?: boolean };
type ReportCardFixture = Omit<
  Partial<AdminUserRecord>,
  'profile' | 'contacts' | 'offers' | 'threadReferences'
> & {
  profile: Omit<Partial<AdminUserRecord['profile']>, 'seen'> & {
    seen?: string | number | null;
  };
  contacts?: Array<
    Omit<AdminUserRecord['contacts'][number], 'user'> & {
      user?: string | { displayName?: string; _id?: string; username?: string };
    }
  >;
  offers?: Array<
    Omit<AdminUserRecord['offers'][number], 'location' | 'updated'> & {
      location?: Array<string | number>;
      updated?: string | number | null;
    }
  >;
  threadReferences?: Array<
    Omit<
      NonNullable<AdminUserRecord['threadReferences']>[number],
      'created' | 'userFrom' | 'userTo'
    > & {
      created?: string | number | null;
      userFrom?:
        | string
        | { _id: string; displayName?: string; username?: string };
      userTo?:
        | string
        | { _id: string; displayName?: string; username?: string };
    }
  >;
};
type ReportCardOverrides = Omit<ReportCardFixture, 'profile'> & {
  profile?: ReportCardFixture['profile'];
};

const mockedUsersApi = vi.mocked(usersApi);

vi.mock('@tanstack/react-router', async () =>
  (
    await import('@/testutils/client/router-location.testutil')
  ).mockRouterModule(),
);
vi.mock('@/modules/admin/client/api/users.api');
function MockProfilePage({
  embedded,
  profileUsername,
  user,
}: {
  embedded?: boolean;
  profileUsername?: string;
  user: { _id: string; displayName?: string; username?: string };
}) {
  return React.createElement('div', {
    'data-testid': 'embedded-profile',
    'data-embedded': String(embedded),
    'data-profile-username': profileUsername,
    'data-viewer-id': user._id,
  });
}

vi.mock('@/modules/admin/client/components/AdminNotes', async () => {
  const React = await vi.importActual<typeof import('react')>('react');

  function MockAdminNotes({ id }: { id: string }) {
    return <section>Notes for {id}</section>;
  }

  return { default: MockAdminNotes };
});
vi.mock(
  '@/modules/admin/client/components/NetworkConnections.component',
  () => ({
    NetworkConnectionsPanel: () => <div>External connection history</div>,
  }),
);
vi.mock('@/modules/admin/client/components/Json.component', async () => {
  const React = await vi.importActual<typeof import('react')>('react');

  function MockJson({ content }: { content: unknown }) {
    return <pre>{JSON.stringify(content)}</pre>;
  }

  return { default: MockJson };
});
vi.mock(
  '@/modules/admin/client/components/UserEmailConfirmLink.component',
  async () => {
    const React = await vi.importActual<typeof import('react')>('react');

    function MockUserEmailConfirmLink({
      user,
    }: {
      user: { emailTemporary?: string; email?: string };
    }) {
      return (
        <div>Email confirmation for {user.emailTemporary || user.email}</div>
      );
    }

    return { default: MockUserEmailConfirmLink };
  },
);
vi.mock('@/modules/admin/client/components/UserState.component', async () => {
  const React = await vi.importActual<typeof import('react')>('react');

  function MockUserState({ user }: { user: { username?: string } }) {
    return <div>State for {user.username}</div>;
  }

  return { default: MockUserState };
});

const userId = '111111111111111111111111';
const otherUserId = '222222222222222222222222';

afterEach(() => {
  vi.clearAllMocks();
  window.history.pushState({}, '', '/');
});

function confirmRoleChange(label: string) {
  fireEvent.click(
    within(screen.getByRole('dialog')).getByRole('button', { name: label }),
  );
}

const makeReportCard = (
  overrides: ReportCardOverrides = {},
): ReportCardFixture => ({
  contacts: [],
  messageFromCount: 3,
  messageToCount: 4,
  offers: [],
  profile: {
    _id: userId,
    displayName: 'Alice Example',
    email: 'alice@example.org',
    emailTemporary: 'alice-new@example.org',
    roles: ['user'],
    username: 'alice',
  },
  threadCount: 5,
  threadReferencesReceivedNo: 1,
  threadReferencesReceivedYes: 2,
  threadReferencesSentNo: 3,
  threadReferencesSentYes: 4,
  ...overrides,
});

const makeMemberList = (
  users: MemberListRow[],
  overrides: Partial<MemberList> = {},
) => ({
  pagination: {
    page: 1,
    pageSize: 150,
    total: users.length,
    totalPages: users.length ? 1 : 0,
  },
  sort: {
    column: 'username',
    direction: 'ascending',
  },
  users,
  ...overrides,
});

function submitMemberSearch(value: string) {
  const input = screen.getByLabelText('Member username, email or ID');
  fireEvent.change(input, { target: { value } });
  fireEvent.submit(input.closest('form')!);
}

describe('<AdminUser />', () => {
  it('omits an information table when it has no visible rows', () => {
    const { container } = renderWithQueries(<InfoTable rows={[]} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('guards report actions before a member has loaded', async () => {
    const { result } = renderHook(() =>
      useAdminUserReport({ navigate: useNavigate(), search: {} }),
    );

    await act(async () => {
      result.current.handleUserRoleChange('volunteer');
      await result.current.confirmUserRoleChange();
      await result.current.confirmDeleteMember();
    });

    expect(result.current.state.pendingRoleChange).toBeNull();
    expect(mockedUsersApi.setUserRole).not.toHaveBeenCalled();
    expect(mockedUsersApi.deleteMember).not.toHaveBeenCalled();
  });

  it('keeps dialogs open when cancellation races a pending request', () => {
    const { result } = renderHook(() =>
      useAdminUserReport({ navigate: useNavigate(), search: {} }),
    );
    act(() =>
      result.current.updateState({
        isSettingUserRole: true,
        pendingRoleChange: { role: 'volunteer', action: 'add' },
        deleteDialogOpen: true,
        deletingMember: true,
      }),
    );

    act(() => {
      result.current.cancelUserRoleChange();
      result.current.cancelDeleteDialog();
    });

    expect(result.current.state.pendingRoleChange).toEqual({
      role: 'volunteer',
      action: 'add',
    });
    expect(result.current.state.deleteDialogOpen).toBe(true);
  });

  it('keeps role actions unavailable before a profile loads', () => {
    renderWithQueries(<AdminUser />);

    expect(
      screen.queryByRole('button', { name: 'Suspend' }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Make volunteer' }),
    ).not.toBeInTheDocument();
    expect(mockedUsersApi.setUserRole).not.toHaveBeenCalled();
  });

  it('loads a valid member id from the URL and renders the report card', async () => {
    window.history.pushState({}, '', `/admin/user?id=${userId}`);
    let resolveUser!: (user: ReportCardFixture) => void;
    mockedUsersApi.getUser.mockReturnValueOnce(
      new Promise<ReportCardFixture>(resolve => {
        resolveUser = resolve;
      }),
    );

    renderWithQueries(<AdminUser />);

    expect(screen.getByLabelText('Member username, email or ID')).toHaveValue(
      '',
    );
    expect(screen.getByText('Loading member...')).toBeInTheDocument();

    await act(async () => {
      resolveUser(
        makeReportCard({
          contacts: [{ _id: 'contact-1', user: 'bob' }],
          offers: [
            {
              _id: 'offer-1',
              location: [24.94, 60.17],
              type: 'host',
            },
          ],
          threadReferences: [
            {
              _id: 'reference-1',
              reference: 'yes',
              userFrom: {
                _id: otherUserId,
                displayName: 'Bob Example',
                username: 'bob',
              },
              userTo: {
                _id: userId,
                displayName: 'Alice Example',
                username: 'alice',
              },
            },
            {
              _id: 'reference-2',
              reference: 'no',
              userFrom: {
                _id: userId,
                displayName: 'Alice Example',
                username: 'alice',
              },
              userTo: {
                _id: otherUserId,
                displayName: 'Bob Example',
                username: 'bob',
              },
            },
          ],
          profile: {
            _id: userId,
            displayName: 'Alice Example',
            email: 'alice@example.org',
            emailTemporary: 'alice-new@example.org',
            lastIpHash:
              'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
            public: true,
            roles: ['user'],
            username: 'alice',
          },
        }),
      );
    });
    expect(
      screen.queryByLabelText('Member username, email or ID'),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole('heading', { name: 'Member report card' }),
    ).not.toBeInTheDocument();
    expect(
      await screen.findByRole('heading', {
        name: 'alice: Alice Example',
      }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Delete member' }),
    ).toBeDisabled();
    expect(mockedUsersApi.getUser).toHaveBeenCalledWith(userId);
    expect(screen.getByText('State for alice')).toBeInTheDocument();
    expect(
      within(screen.getByRole('group', { name: 'Account access' })).getByRole(
        'button',
        { name: 'Suspend' },
      ),
    ).toBeInTheDocument();
    expect(
      within(screen.getByRole('group', { name: 'Team roles' })).getByRole(
        'button',
        { name: 'Make volunteer' },
      ),
    ).toBeInTheDocument();
    expect(screen.queryByText('Role management')).not.toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Make greeter' }),
    ).toHaveAccessibleDescription(
      'Greeters can view acquisition stories and see members who blocked their account.',
    );
    expect(
      screen.queryByText('Standard Trustroots member access.'),
    ).not.toBeInTheDocument();
    expect(screen.getByText('3 sent')).toBeInTheDocument();
    expect(screen.getByText('4 received')).toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: 'Public profile' }),
    ).toHaveAttribute('href', '/profile/alice');
    expect(
      screen.getAllByRole('link', {
        name: 'Find accounts using the same IP',
      })[0],
    ).toHaveAttribute(
      'href',
      '/admin/user?ipHash=aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
    );
    expect(
      screen.getAllByRole('link', {
        name: 'Find accounts using the same IP',
      })[0],
    ).toHaveAttribute('target', '_self');
    expect(
      screen.getByRole('row', { name: /Email alice@example.org/ }),
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'alice' })).toHaveAttribute(
      'href',
      '/profile/alice',
    );
    expect(screen.getByText('raw data')).toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: '5 threads total' }),
    ).toHaveAttribute('href', '/admin/threads?username=alice');
    expect(screen.getByRole('link', { name: '2 positive' })).toHaveAttribute(
      'href',
      '/admin/threads?username=alice&vote=received-positive',
    );
    expect(screen.getByRole('link', { name: '3 negative' })).toHaveAttribute(
      'href',
      '/admin/threads?username=alice&vote=given-negative',
    );
    expect(screen.getByText('Positive votes received')).toBeInTheDocument();
    expect(screen.getByText('Negative votes gave')).toBeInTheDocument();
    expect(
      screen.getAllByRole('link', { name: 'Read messages' })[0],
    ).toHaveAttribute('href', '/admin/messages?username1=bob&username2=alice');
    expect(
      screen.getAllByRole('link', { name: 'Read messages' })[1],
    ).toHaveAttribute('href', '/admin/messages?username1=alice&username2=bob');
    expect(
      screen.getByText('Notes for 111111111111111111111111'),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: 'Show offer on map' }),
    ).toHaveAttribute('href', '/search?offer=offer-1');
    expect(
      screen.getByRole('link', { name: 'Show location on map' }),
    ).toHaveAttribute('href', '/search?location=60.17,24.94');
  });

  it('shows experience totals and publication-aware recommendation counts in separate activity cards', async () => {
    mockedUsersApi.getUserByUsername.mockResolvedValueOnce(
      makeReportCard({
        experiencesReceived: {
          total: 10,
          positive: 4,
          negative: 2,
          neutral: 1,
          unpublished: 3,
        },
        experiencesWritten: {
          total: 5,
          positive: 1,
          negative: 0,
          neutral: 2,
          unpublished: 2,
        },
      }),
    );
    renderWithQueries(<AdminUser username="alice" />);
    const received = within(
      await screen.findByRole('region', { name: 'Experiences received' }),
    );
    for (const label of [
      '10 total',
      '4 positive',
      '2 negative',
      '1 neutral',
      '3 unpublished',
    ]) {
      expect(received.getByText(label)).toBeInTheDocument();
    }
    const written = within(
      screen.getByRole('region', { name: 'Experiences written' }),
    );
    for (const label of [
      '5 total',
      '1 positive',
      '0 negative',
      '2 neutral',
      '2 unpublished',
    ]) {
      expect(written.getByText(label)).toBeInTheDocument();
    }
    expect(
      within(screen.getByRole('region', { name: 'Stats' })).getAllByRole(
        'region',
      ),
    ).toHaveLength(6);
  });

  it('shows zero experience counts when the member response has no experience statistics', async () => {
    mockedUsersApi.getUserByUsername.mockResolvedValueOnce(makeReportCard());
    renderWithQueries(<AdminUser username="alice" />);
    await screen.findByRole('heading', { name: 'alice: Alice Example' });
    for (const title of ['Experiences received', 'Experiences written']) {
      const card = within(screen.getByRole('region', { name: title }));
      for (const label of [
        '0 total',
        '0 positive',
        '0 negative',
        '0 neutral',
        '0 unpublished',
      ]) {
        expect(card.getByText(label)).toBeInTheDocument();
      }
    }
  });

  it('links listable roles and describes recognised and historical roles', async () => {
    mockedUsersApi.getUser.mockResolvedValueOnce(
      makeReportCard({
        profile: {
          _id: userId,
          email: 'alice@example.org',
          roles: ['admin', 'moderator', 'shadowban', 'custom-legacy-role'],
          username: 'alice',
        },
      }),
    );

    window.history.pushState({}, '', `/admin/user?id=${userId}`);
    renderWithQueries(<AdminUser />);

    await screen.findByRole('heading', { name: 'alice' });
    expect(
      screen.getByText('admin', { selector: '.admin-user-roles li > span' }),
    ).toHaveAccessibleDescription(
      'Full access to administration and moderation tools.',
    );
    expect(
      screen.getByText('moderator', {
        selector: '.admin-user-roles li > span',
      }),
    ).toHaveAccessibleDescription(
      'Legacy moderation role retained for historical accounts.',
    );
    expect(
      screen.getByText('shadowban', {
        selector: '.admin-user-roles li > span',
      }),
    ).toHaveAccessibleDescription(
      'Member can use the site, but their profile and outreach are hidden from others.',
    );
    expect(
      screen.getByText('custom-legacy-role', {
        selector: '.admin-user-roles li > span',
      }),
    ).toHaveAccessibleDescription('Role stored on this member.');
    const roleHelp = screen.getByText('admin', {
      selector: '.admin-user-roles li > span',
    });
    expect(roleHelp).toHaveAttribute('tabindex', '0');
    fireEvent.focus(roleHelp);
    expect(await screen.findByRole('tooltip')).toHaveTextContent(
      'Full access to administration and moderation tools.',
    );
    fireEvent.blur(roleHelp);
    expect(
      screen.queryByText('user', { selector: '.admin-user-roles li > span' }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByText('Standard Trustroots member access.'),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /remove role/i }),
    ).not.toBeInTheDocument();
  });

  it('links greeter and volunteer role badges to their filtered lists', async () => {
    mockedUsersApi.getUser.mockResolvedValueOnce(
      makeReportCard({
        profile: {
          _id: userId,
          roles: ['user', 'welcome-team', 'volunteer', 'volunteer-alumni'],
          username: 'alice',
        },
      }),
    );
    window.history.pushState({}, '', `/admin/user?id=${userId}`);
    renderWithQueries(<AdminUser />);

    await screen.findByRole('heading', { name: 'alice' });
    expect(screen.getByRole('link', { name: 'Greeter' })).toHaveAttribute(
      'href',
      '/admin/search-users?role=welcome-team',
    );
    expect(screen.getByRole('link', { name: 'volunteer' })).toHaveAttribute(
      'href',
      '/admin/search-users?role=volunteer',
    );
    expect(
      screen.getByRole('link', { name: 'volunteer-alumni' }),
    ).toHaveAttribute('href', '/admin/search-users?role=volunteer-alumni');
  });

  it('lists members with the selected current IP address from the URL', async () => {
    window.history.pushState(
      {},
      '',
      '/admin/user?ipHash=aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
    );
    const matchingUser = {
      _id: userId,
      created: '2026-01-01T00:00:00.000Z',
      displayName: 'Alice Example',
      email: 'alice@example.org',
      lastIpHash:
        'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
      username: 'alice',
    };
    mockedUsersApi.listUsersByLastIpHash
      .mockResolvedValueOnce(
        makeMemberList([matchingUser], {
          pagination: {
            page: 1,
            pageSize: 150,
            total: 151,
            totalPages: 2,
          },
        }),
      )
      .mockResolvedValueOnce(
        makeMemberList([matchingUser], {
          pagination: {
            page: 2,
            pageSize: 150,
            total: 151,
            totalPages: 2,
          },
        }),
      )
      .mockResolvedValueOnce(
        makeMemberList([matchingUser], {
          sort: { column: 'lastIpHash', direction: 'ascending' },
        }),
      );

    renderWithQueries(<AdminUser />);

    expect(
      await screen.findByRole('link', { name: 'alice (Alice Example)' }),
    ).toBeInTheDocument();
    expect(mockedUsersApi.listUsersByLastIpHash).toHaveBeenCalledWith(
      'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
      {
        page: 1,
        sort: { column: 'username', direction: 'ascending' },
      },
    );

    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(
      await screen.findByText('151 user(s). Page 2 of 2.'),
    ).toBeInTheDocument();
    expect(mockedUsersApi.listUsersByLastIpHash).toHaveBeenCalledTimes(2);
    expect(mockedUsersApi.listUsersByLastIpHash).toHaveBeenNthCalledWith(
      2,
      'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
      {
        page: 2,
        sort: { column: 'username', direction: 'ascending' },
      },
    );

    fireEvent.click(screen.getByRole('button', { name: 'Shared IP' }));
    await waitFor(() =>
      expect(mockedUsersApi.listUsersByLastIpHash).toHaveBeenCalledTimes(3),
    );
    expect(
      await screen.findByRole('button', { name: 'Shared IP ▲' }),
    ).toBeInTheDocument();
    expect(mockedUsersApi.listUsersByLastIpHash).toHaveBeenNthCalledWith(
      3,
      'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
      {
        page: 1,
        sort: { column: 'lastIpHash', direction: 'ascending' },
      },
    );
  });

  it('hides public profile and role actions for suspended members', async () => {
    mockedUsersApi.getUser.mockResolvedValueOnce(
      makeReportCard({
        profile: {
          _id: userId,
          email: 'alice@example.org',
          roles: ['user', 'suspended'],
          username: 'alice',
        },
        messageFromCount: 0,
        messageToCount: 0,
        threadCount: 0,
        threadReferencesReceivedNo: 0,
        threadReferencesReceivedYes: 0,
        threadReferencesSentNo: 0,
        threadReferencesSentYes: 0,
        offers: [],
        contacts: [],
      }),
    );

    window.history.pushState({}, '', `/admin/user?id=${userId}`);
    renderWithQueries(<AdminUser />);

    expect(
      await screen.findByRole('heading', { name: 'alice' }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('link', { name: 'Public profile' }),
    ).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Delete member' })).toBeEnabled();
    expect(
      screen.queryByRole('button', { name: 'Shadow ban' }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Make volunteer' }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Make volunteer alumni' }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: 'Potential related accounts' }),
    ).toBeInTheDocument();
    expect(
      screen.getByText('No potential related accounts found.'),
    ).toBeInTheDocument();
  });

  it.each([false, true])(
    'deletes only a suspended member after exact username confirmation (cleanup incomplete: %s)',
    async cleanupIncomplete => {
      mockedUsersApi.getUser.mockResolvedValueOnce(
        makeReportCard({
          profile: {
            _id: userId,
            username: 'alice',
            roles: ['user', 'suspended'],
          },
        }),
      );
      mockedUsersApi.deleteMember.mockResolvedValueOnce({
        message: 'Member deleted',
        cleanupIncomplete,
      });
      window.history.pushState({}, '', `/admin/user?id=${userId}`);
      renderWithQueries(<AdminUser />);
      await screen.findByRole('heading', { name: 'alice' });
      fireEvent.click(screen.getByRole('button', { name: 'Delete member' }));
      const dialog = screen.getByRole('dialog');
      expect(
        within(dialog).getByText(/suspended member account/),
      ).toBeInTheDocument();
      expect(
        within(dialog).getByText(
          'No confirmation email is sent to the member.',
        ),
      ).toBeInTheDocument();
      fireEvent.change(within(dialog).getByLabelText('Confirm username'), {
        target: { value: 'alice' },
      });
      fireEvent.change(within(dialog).getByLabelText('Reason'), {
        target: { value: 'confirmed request' },
      });
      fireEvent.change(within(dialog).getByLabelText('Audit keywords'), {
        target: { value: 'spam, repeat abuse' },
      });
      fireEvent.click(
        within(dialog).getByRole('button', { name: 'Delete permanently' }),
      );
      await waitFor(() =>
        expect(mockedUsersApi.deleteMember).toHaveBeenCalledWith(
          userId,
          'alice',
          'confirmed request',
          ['spam', 'repeat abuse'],
        ),
      );
      if (cleanupIncomplete) {
        expect(await screen.findByRole('alert')).toHaveTextContent(
          'Member account deleted, but some cleanup is incomplete. Staff follow-up is required.',
        );
      } else {
        expect(await screen.findByRole('status')).toHaveTextContent(
          'Member deleted successfully',
        );
      }
      expect(
        screen.queryByRole('heading', { name: 'alice' }),
      ).not.toBeInTheDocument();
      expect(
        screen.queryByRole('button', { name: 'Delete member' }),
      ).not.toBeInTheDocument();
    },
  );

  it('prevents closing the delete dialog while deletion is pending', async () => {
    mockedUsersApi.getUser.mockResolvedValueOnce(
      makeReportCard({
        profile: { _id: userId, username: 'alice', roles: ['suspended'] },
      }),
    );
    mockedUsersApi.deleteMember.mockReturnValueOnce(new Promise(() => {}));
    renderWithQueries(<AdminUser />);
    submitMemberSearch(userId);

    fireEvent.click(
      await screen.findByRole('button', { name: 'Delete member' }),
    );
    const dialog = screen.getByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Confirm username'), {
      target: { value: 'alice' },
    });
    fireEvent.change(within(dialog).getByLabelText('Reason'), {
      target: { value: 'confirmed request' },
    });
    fireEvent.click(
      within(dialog).getByRole('button', { name: 'Delete permanently' }),
    );
    expect(
      within(dialog).getByRole('button', { name: 'Cancel' }),
    ).toBeDisabled();
    fireEvent.keyDown(dialog, { key: 'Escape' });

    expect(dialog).toBeVisible();
    expect(mockedUsersApi.deleteMember).toHaveBeenCalledTimes(1);
  });

  it('does not offer deletion before loading a suspended member', () => {
    renderWithQueries(<AdminUser />);

    expect(
      screen.queryByRole('button', { name: 'Delete member' }),
    ).not.toBeInTheDocument();
    expect(mockedUsersApi.deleteMember).not.toHaveBeenCalled();
  });

  it('does not delete a suspended record without a username', async () => {
    mockedUsersApi.getUser.mockResolvedValueOnce(
      makeReportCard({ profile: { _id: userId, roles: ['suspended'] } }),
    );
    renderWithQueries(<AdminUser />);
    submitMemberSearch(userId);

    fireEvent.click(
      await screen.findByRole('button', { name: 'Delete member' }),
    );
    const dialog = screen.getByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Reason'), {
      target: { value: 'confirmed request' },
    });
    expect(
      within(dialog).getByRole('button', { name: 'Delete permanently' }),
    ).toBeDisabled();
    expect(mockedUsersApi.deleteMember).not.toHaveBeenCalled();
  });

  it('rejects audit keyword lists over the limit before deletion', async () => {
    mockedUsersApi.getUser.mockResolvedValueOnce(
      makeReportCard({
        profile: { _id: userId, username: 'alice', roles: ['suspended'] },
      }),
    );
    window.history.pushState({}, '', `/admin/user?id=${userId}`);
    renderWithQueries(<AdminUser />);
    await screen.findByRole('heading', { name: 'alice' });
    fireEvent.click(screen.getByRole('button', { name: 'Delete member' }));
    const dialog = screen.getByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Confirm username'), {
      target: { value: 'alice' },
    });
    fireEvent.change(within(dialog).getByLabelText('Reason'), {
      target: { value: 'confirmed request' },
    });
    fireEvent.change(within(dialog).getByLabelText('Audit keywords'), {
      target: {
        value: Array.from({ length: 21 }, (_, index) => `tag-${index}`).join(
          ', ',
        ),
      },
    });
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(
      'Use at most 20 keywords',
    );
    expect(
      within(dialog).getByRole('button', { name: 'Delete permanently' }),
    ).toBeDisabled();
    expect(mockedUsersApi.deleteMember).not.toHaveBeenCalled();
  });

  it.each([
    ['administrator accounts', ['user', 'admin'], undefined],
    ['the current administrator account', ['user', 'suspended'], userId],
  ])('protects %s from deletion', async (_label, roles, viewerId) => {
    mockedUsersApi.getUser.mockResolvedValueOnce(
      makeReportCard({
        profile: { _id: userId, username: 'alice', roles },
      }),
    );
    window.history.pushState({}, '', `/admin/user?id=${userId}`);
    renderWithQueries(
      <AdminUser
        viewer={viewerId ? ({ _id: viewerId } as never) : undefined}
      />,
    );
    await screen.findByRole('heading', { name: 'alice' });
    expect(
      screen.getByRole('button', { name: 'Delete member' }),
    ).toBeDisabled();
    expect(mockedUsersApi.deleteMember).not.toHaveBeenCalled();
  });

  it('keeps the dialog open on delete failure and allows cancellation', async () => {
    mockedUsersApi.getUser.mockResolvedValueOnce(
      makeReportCard({
        profile: { _id: userId, username: 'alice', roles: ['suspended'] },
      }),
    );
    mockedUsersApi.deleteMember.mockRejectedValueOnce(new Error('failed'));
    window.history.pushState({}, '', `/admin/user?id=${userId}`);
    renderWithQueries(<AdminUser />);
    await screen.findByRole('heading', { name: 'alice' });
    fireEvent.click(screen.getByRole('button', { name: 'Delete member' }));
    const dialog = screen.getByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Confirm username'), {
      target: { value: 'wrong' },
    });
    fireEvent.change(within(dialog).getByLabelText('Reason'), {
      target: { value: 'reason' },
    });
    expect(
      within(dialog).getByRole('button', { name: 'Delete permanently' }),
    ).toBeDisabled();
    fireEvent.change(within(dialog).getByLabelText('Confirm username'), {
      target: { value: 'alice' },
    });
    fireEvent.click(
      within(dialog).getByRole('button', { name: 'Delete permanently' }),
    );
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(
      'Could not delete this member',
    );
    // The page stays behind the modal, which hides it from the accessibility tree.
    expect(
      screen.getByRole('heading', { name: 'alice', hidden: true }),
    ).toBeInTheDocument();
    fireEvent.keyDown(dialog, { key: 'Escape', code: 'Escape' });
    await waitFor(() =>
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument(),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Delete member' }));
    fireEvent.click(
      within(screen.getByRole('dialog')).getByRole('button', {
        name: 'Cancel',
      }),
    );
    await waitFor(() =>
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument(),
    );
  });

  it('shows acquisition context and potential matches for a shadowbanned member', async () => {
    mockedUsersApi.getUser.mockResolvedValueOnce(
      makeReportCard({
        potentialMatches: [
          {
            _id: otherUserId,
            acquisitionStory: 'A fictional club introduced me.',
            displayName: 'Related Example',
            email: 'related@example.org',
            matchReasons: ['Email identifier', 'Acquisition story'],
            roles: ['user'],
            username: 'related',
          },
          {
            _id: '333333333333333333333333',
            acquisitionStory: '',
            displayName: '',
            email: 'username-lead@example.org',
            matchReasons: ['Username identifier'],
            roles: ['user', 'suspended'],
            username: 'username-lead',
          },
        ],
        profile: {
          _id: userId,
          acquisitionStory: 'A fictional club introduced me.',
          email: 'alice@example.org',
          roles: ['user', 'shadowban'],
          username: 'alice',
        },
      }),
    );

    window.history.pushState({}, '', `/admin/user?id=${userId}`);
    renderWithQueries(<AdminUser />);

    expect(
      await screen.findByRole('link', { name: 'Potential related accounts' }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('row', {
        name: /Related Example.*related@example.org.*Email identifier, Acquisition story.*A fictional club introduced me/,
      }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: 'Related Example' }),
    ).toHaveAttribute('href', `/admin/user/related`);
    expect(screen.getByRole('link', { name: 'username-lead' })).toHaveAttribute(
      'href',
      '/admin/user/username-lead',
    );
    expect(
      screen.getAllByRole('row', {
        name: /Acquisition story A fictional club introduced me/,
      }),
    ).toHaveLength(2);
  });

  it('updates the URL while typing and queries valid member ids', async () => {
    mockedUsersApi.getUser.mockResolvedValueOnce(makeReportCard());

    renderWithQueries(<AdminUser />);

    const input = screen.getByLabelText('Member username, email or ID');

    fireEvent.change(input, { target: { value: 'short-id' } });

    expect(window.location.search).toBe('?q=short-id');
    expect(mockedUsersApi.getUser).not.toHaveBeenCalled();

    fireEvent.change(input, { target: { value: '' } });

    expect(window.location.search).toBe('');

    submitMemberSearch(userId);

    await waitFor(() =>
      expect(mockedUsersApi.getUser).toHaveBeenCalledWith(userId),
    );
  });

  it('ignores an invalid member ID returned by search', async () => {
    mockedUsersApi.searchUsers.mockResolvedValueOnce(
      makeMemberList([{ _id: 'not-a-mongo-id', username: 'alice' }]),
    );

    renderWithQueries(<AdminUser />);
    await act(async () => submitMemberSearch('alice'));

    expect(mockedUsersApi.searchUsers).toHaveBeenCalledWith(
      'alice',
      expect.anything(),
    );
    expect(mockedUsersApi.getUser).not.toHaveBeenCalled();
  });

  it('loads a query from the URL', async () => {
    window.history.pushState({}, '', '/admin/user?q=alice');
    mockedUsersApi.searchUsers.mockResolvedValueOnce(
      makeMemberList([
        {
          _id: userId,
          username: 'alice',
        },
      ]),
    );
    mockedUsersApi.getUser.mockResolvedValueOnce(makeReportCard());

    renderWithQueries(<AdminUser />);

    expect(screen.getByLabelText('Member username, email or ID')).toHaveValue(
      'alice',
    );
    await waitFor(() =>
      expect(mockedUsersApi.searchUsers).toHaveBeenCalledWith('alice', {
        page: 1,
        sort: { column: 'username', direction: 'ascending' },
      }),
    );
    await waitFor(() =>
      expect(mockedUsersApi.getUser).toHaveBeenCalledWith(userId),
    );
  });

  it('loads a deep-link username exactly, independent of search pagination', async () => {
    window.history.pushState({}, '', '/admin/user/alex');
    mockedUsersApi.getUserByUsername.mockResolvedValueOnce(
      makeReportCard({
        profile: { _id: userId, roles: ['user'], username: 'alex' },
      }),
    );
    renderWithQueries(<AdminUser username="alex" />);
    await screen.findByRole('heading', { name: 'alex' });
    expect(mockedUsersApi.getUserByUsername).toHaveBeenCalledWith('alex');
    expect(mockedUsersApi.searchUsers).not.toHaveBeenCalled();
    expect(mockedUsersApi.getUser).not.toHaveBeenCalled();
    expect(
      screen.queryByLabelText('Member username, email or ID'),
    ).not.toBeInTheDocument();
  });

  it.each([
    'npub1qqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqzqujme',
    '',
    undefined,
  ])('shows the member npub only when present (%s)', async nostrNpub => {
    window.history.pushState({}, '', '/admin/user/alex');
    mockedUsersApi.getUserByUsername.mockResolvedValueOnce(
      makeReportCard({
        profile: { _id: userId, roles: ['user'], username: 'alex', nostrNpub },
      }),
    );
    renderWithQueries(<AdminUser username="alex" />);
    await screen.findByRole('heading', { name: 'alex' });

    if (nostrNpub) {
      expect(
        screen.getByRole('row', { name: `Nostr npub ${nostrNpub}` }),
      ).toBeInTheDocument();
    } else {
      expect(screen.queryByText('Nostr npub')).not.toBeInTheDocument();
    }
  });

  it('embeds the reported username using the signed-in viewer', async () => {
    window.history.pushState({}, '', '/admin/user/alex');
    mockedUsersApi.getUserByUsername.mockResolvedValueOnce(
      makeReportCard({
        profile: {
          _id: userId,
          roles: ['user'],
          username: 'alex',
          public: true,
        },
      }),
    );
    renderWithQueries(
      <AdminUser
        username="alex"
        viewer={{ _id: 'admin-1', roles: ['admin'], public: true }}
      />,
    );

    const embeddedProfile = await screen.findByTestId('embedded-profile');
    expect(embeddedProfile).toHaveAttribute('data-profile-username', 'alex');
    expect(embeddedProfile).toHaveAttribute('data-viewer-id', 'admin-1');
    expect(embeddedProfile).toHaveAttribute('data-embedded', 'true');
    expect(
      screen.getByRole('heading', { name: 'Public profile' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'alex' })).toBeInTheDocument();
  });

  it('shows the hidden profile preview and unconfirmed signup reason', async () => {
    mockedUsersApi.getUserByUsername.mockResolvedValueOnce(
      makeReportCard({
        profile: {
          _id: userId,
          username: 'alex',
          email: 'alex@example.test',
          emailTemporary: 'alex@example.test',
          public: false,
          roles: ['user'],
        },
      }),
    );

    renderWithQueries(
      <AdminUser
        username="alex"
        viewer={{ _id: 'admin-1', roles: ['admin'], public: true }}
      />,
    );

    expect(
      await screen.findByRole('row', {
        name: 'Visibility restrictions Signup email has not been confirmed',
      }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { name: 'Hidden profile preview' }),
    ).toBeInTheDocument();
    expect(screen.getByTestId('embedded-profile')).toBeInTheDocument();
  });

  it.each([
    [true, ['user', 'shadowban'], 'Account shadowbanned'],
    [false, ['user', 'suspended'], 'Account suspended'],
    [false, ['user'], 'Reason unknown'],
  ])(
    'shows visibility restrictions for public=%s and roles=%j',
    async (isPublic, roles, reason) => {
      mockedUsersApi.getUserByUsername.mockResolvedValueOnce(
        makeReportCard({
          profile: {
            _id: userId,
            username: 'alex',
            email: 'alex@example.test',
            emailTemporary: 'pending@example.test',
            public: isPublic,
            roles,
          },
        }),
      );
      renderWithQueries(<AdminUser username="alex" />);

      expect(
        await screen.findByRole('row', {
          name: `Visibility restrictions ${reason}`,
        }),
      ).toBeInTheDocument();
      expect(
        screen.getByRole('row', { name: 'Profile visible No' }),
      ).toBeInTheDocument();
      expect(
        screen.queryByRole('link', { name: 'Public profile' }),
      ).not.toBeInTheDocument();
    },
  );

  it('shows the no-match state when a deep-link username does not exist', async () => {
    window.history.pushState({}, '', '/admin/user/missing-member');
    mockedUsersApi.getUserByUsername.mockRejectedValueOnce(
      new Error('Not found'),
    );

    renderWithQueries(<AdminUser username="missing-member" />);

    expect(
      await screen.findByText('No matching members found.'),
    ).toBeInTheDocument();
    expect(mockedUsersApi.searchUsers).not.toHaveBeenCalled();
    expect(screen.queryByText('Loading member...')).not.toBeInTheDocument();
  });

  it('submits short queries without querying the API', () => {
    renderWithQueries(<AdminUser />);

    const input = screen.getByLabelText('Member username, email or ID');
    fireEvent.change(input, { target: { value: 'ab' } });
    fireEvent.submit(input.closest('form')!);

    expect(mockedUsersApi.getUser).not.toHaveBeenCalled();
    expect(mockedUsersApi.searchUsers).not.toHaveBeenCalled();
  });

  it('loads an exact username match', async () => {
    mockedUsersApi.searchUsers.mockResolvedValueOnce(
      makeMemberList([
        {
          _id: userId,
          displayName: 'Alice Example',
          email: 'alice@example.org',
          username: 'alice',
        },
      ]),
    );
    mockedUsersApi.getUser.mockResolvedValueOnce(makeReportCard());

    renderWithQueries(<AdminUser />);

    submitMemberSearch('alice');

    await waitFor(() =>
      expect(mockedUsersApi.searchUsers).toHaveBeenCalledWith('alice', {
        page: 1,
        sort: { column: 'username', direction: 'ascending' },
      }),
    );
    await waitFor(() =>
      expect(mockedUsersApi.getUser).toHaveBeenCalledWith(userId),
    );
    expect(
      await screen.findByRole('heading', {
        name: 'alice: Alice Example',
      }),
    ).toBeInTheDocument();
  });

  it('loads an exact email match ignoring case', async () => {
    mockedUsersApi.searchUsers.mockResolvedValueOnce(
      makeMemberList([
        {
          _id: userId,
          displayName: 'Alice Example',
          email: 'alice@example.org',
          username: 'alice',
        },
      ]),
    );
    mockedUsersApi.getUser.mockResolvedValueOnce(makeReportCard());

    renderWithQueries(<AdminUser />);

    submitMemberSearch('ALICE@EXAMPLE.ORG');

    await waitFor(() =>
      expect(mockedUsersApi.searchUsers).toHaveBeenCalledWith(
        'ALICE@EXAMPLE.ORG',
        {
          page: 1,
          sort: { column: 'username', direction: 'ascending' },
        },
      ),
    );
    await waitFor(() =>
      expect(mockedUsersApi.getUser).toHaveBeenCalledWith(userId),
    );
    expect(
      await screen.findByRole('heading', {
        name: 'alice: Alice Example',
      }),
    ).toBeInTheDocument();
  });

  it('shows matching users when there is no exact match', async () => {
    mockedUsersApi.searchUsers.mockResolvedValueOnce(
      makeMemberList([
        {
          _id: otherUserId,
          created: '2024-02-03T04:05:06.000Z',
          displayName: 'Alice Similar',
          email: 'similar@example.org',
          emailTemporary: 'pending@example.org',
          username: 'alice-similar',
        },
        {
          _id: '333333333333333333333333',
          created: '2021-07-06T00:00:00.000Z',
          displayName: 'Suspended Example',
          email: 'suspended@example.org',
          emailTemporary: 'suspended@example.org',
          public: false,
          roles: ['user', 'suspended'],
          username: 'suspended-example',
        },
      ]),
    );

    renderWithQueries(<AdminUser />);

    submitMemberSearch('alice');

    expect(
      await screen.findByText('alice-similar (Alice Similar)'),
    ).toHaveAttribute('href', `/admin/user/alice-similar`);
    expect(screen.getByText('alice-similar')).toBeInTheDocument();
    expect(screen.getByText(/similar@example\.org/)).toBeInTheDocument();
    expect(screen.getByText(/pending@example\.org/)).toBeInTheDocument();
    expect(screen.getByText('2024-02-03 04:05')).toBeInTheDocument();
    expect(screen.queryByText('ID')).not.toBeInTheDocument();
    expect(
      screen.getByText('suspended-example (Suspended Example)'),
    ).toBeInTheDocument();
    expect(mockedUsersApi.getUser).not.toHaveBeenCalled();
  });

  it('paginates and server-sorts non-exact member matches', async () => {
    const matchingUser = {
      _id: otherUserId,
      created: '2024-02-03T04:05:06.000Z',
      displayName: 'Alice Similar',
      email: 'similar@example.org',
      username: 'alice-similar',
    };
    mockedUsersApi.searchUsers
      .mockResolvedValueOnce(
        makeMemberList([matchingUser], {
          pagination: {
            page: 1,
            pageSize: 150,
            total: 151,
            totalPages: 2,
          },
        }),
      )
      .mockResolvedValueOnce(
        makeMemberList([matchingUser], {
          pagination: {
            page: 2,
            pageSize: 150,
            total: 151,
            totalPages: 2,
          },
        }),
      )
      .mockResolvedValueOnce(
        makeMemberList([matchingUser], {
          sort: { column: 'email', direction: 'ascending' },
        }),
      );

    renderWithQueries(<AdminUser />);
    submitMemberSearch('alice similar');
    expect(
      await screen.findByRole('link', {
        name: 'alice-similar (Alice Similar)',
      }),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(
      await screen.findByText('151 user(s). Page 2 of 2.'),
    ).toBeInTheDocument();
    expect(mockedUsersApi.searchUsers).toHaveBeenCalledTimes(2);
    expect(mockedUsersApi.searchUsers).toHaveBeenNthCalledWith(
      2,
      'alice similar',
      {
        page: 2,
        sort: { column: 'username', direction: 'ascending' },
      },
    );

    fireEvent.click(screen.getByRole('button', { name: 'Email' }));
    await waitFor(() =>
      expect(mockedUsersApi.searchUsers).toHaveBeenCalledTimes(3),
    );
    expect(
      await screen.findByRole('button', { name: 'Email ▲' }),
    ).toBeInTheDocument();
    expect(mockedUsersApi.searchUsers).toHaveBeenNthCalledWith(
      3,
      'alice similar',
      {
        page: 1,
        sort: { column: 'email', direction: 'ascending' },
      },
    );
  });

  it('loads an exact match for a suspended member', async () => {
    mockedUsersApi.searchUsers.mockResolvedValueOnce(
      makeMemberList([
        {
          _id: userId,
          displayName: 'Suspended Example',
          email: 'suspended@example.org',
          emailTemporary: 'suspended@example.org',
          public: false,
          roles: ['user', 'suspended'],
          username: 'suspended-example',
        },
      ]),
    );
    mockedUsersApi.getUser.mockResolvedValueOnce(
      makeReportCard({
        profile: {
          _id: userId,
          displayName: 'Suspended Example',
          email: 'suspended@example.org',
          roles: ['user', 'suspended'],
          username: 'suspended-example',
        },
      }),
    );

    renderWithQueries(<AdminUser />);

    submitMemberSearch('suspended-example');

    await waitFor(() =>
      expect(mockedUsersApi.searchUsers).toHaveBeenCalledWith(
        'suspended-example',
        {
          page: 1,
          sort: { column: 'username', direction: 'ascending' },
        },
      ),
    );
    await waitFor(() =>
      expect(mockedUsersApi.getUser).toHaveBeenCalledWith(userId),
    );
    expect(
      await screen.findByRole('heading', {
        name: 'suspended-example: Suspended Example',
      }),
    ).toBeInTheDocument();
  });

  it('shows an empty state when no users match', async () => {
    mockedUsersApi.searchUsers.mockResolvedValueOnce(makeMemberList([]));

    renderWithQueries(<AdminUser />);

    submitMemberSearch('missing');

    expect(
      await screen.findByText('No matching members found.'),
    ).toBeInTheDocument();
  });

  it('renders report fallback data for dates, offers and contacts', async () => {
    mockedUsersApi.getUser.mockResolvedValueOnce(
      makeReportCard({
        contacts: [
          {
            _id: 'contact-older',
            created: '2024-01-01T00:00:00.000Z',
            userFrom: { _id: userId, username: 'alice' },
            userTo: { _id: otherUserId, username: 'bob' },
          },
          {
            _id: 'contact-newer',
            created: '2024-03-01T00:00:00.000Z',
            userFrom: { _id: '333333333333333333333333' },
            userTo: { _id: userId, username: 'alice' },
          },
          {
            _id: 'contact-fallback',
            created: '2024-02-01T00:00:00.000Z',
            user: { displayName: 'Fallback Contact' },
          },
          {
            _id: 'contact-from-only',
            created: '2024-04-01T00:00:00.000Z',
            userFrom: { _id: '444444444444444444444444' },
          },
          {
            _id: 'contact-to-only',
            created: '2024-05-01T00:00:00.000Z',
            userTo: { _id: '555555555555555555555555' },
          },
          {
            _id: 'contact-without-date',
            user: { displayName: 'Undated Contact' },
          },
          {
            _id: 'contact-without-date-2',
            user: { displayName: 'Another Undated Contact' },
          },
          {
            _id: 'contact-string-user-ids',
            created: '2024-06-01T00:00:00.000Z',
            userFrom: userId,
            userTo: { _id: '666666666666666666666666' },
          },
        ],
        offers: [
          {
            _id: 'offer-without-location',
            created: 'not-a-date',
            updated: null,
            type: 'meet',
          },
          {
            _id: 'offer-without-readable-data',
          },
        ],
        profile: {
          _id: userId,
          created: 'not-a-date',
          email: 'alice@example.org',
          location: {
            city: 'Helsinki',
            country: 'Finland',
          },
          public: true,
          roles: ['user'],
          seen: null,
          username: 'alice',
        },
        threadReferences: [],
      }),
    );

    renderWithQueries(<AdminUser />);

    submitMemberSearch(userId);

    await screen.findByRole('heading', { name: 'alice' });
    expect(
      screen.queryByRole('link', { name: 'Show location on map' }),
    ).not.toBeInTheDocument();
    expect(screen.getByRole('row', { name: 'Type meet' })).toBeInTheDocument();
    expect(
      screen.getByRole('row', { name: 'Location Helsinki, Finland' }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('row', { name: 'Profile visible Yes' }),
    ).toBeInTheDocument();
    expect(screen.queryByText('Thread votes')).not.toBeInTheDocument();
    expect(
      screen
        .getAllByRole('link', { name: 'Unknown member' })
        .map(link => link.getAttribute('href')),
    ).toEqual(
      [
        '666666666666666666666666',
        '555555555555555555555555',
        '444444444444444444444444',
        '333333333333333333333333',
      ].map(id => `/admin/user?id=${id}`),
    );
    expect(screen.getByText('Fallback Contact')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'bob' })).toHaveAttribute(
      'href',
      `/admin/user/bob`,
    );
  });

  it('uses profile username and a non-id fallback for report headings and counts', async () => {
    mockedUsersApi.getUser
      .mockResolvedValueOnce(
        makeReportCard({
          messageFromCount: undefined,
          messageToCount: undefined,
          profile: {
            _id: userId,
            email: 'alice@example.org',
            roles: [],
            username: 'alice',
          },
          threadCount: undefined,
        }),
      )
      .mockResolvedValueOnce(
        makeReportCard({
          profile: {
            _id: userId,
            email: 'alice@example.org',
            roles: [],
          },
        }),
      );

    const { unmount } = renderWithQueries(<AdminUser />);

    submitMemberSearch(userId);

    expect(
      await screen.findByRole('heading', { name: 'alice' }),
    ).toBeInTheDocument();
    expect(screen.getByText('0 sent')).toBeInTheDocument();
    expect(screen.getByText('0 received')).toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: '0 threads total' }),
    ).toHaveAttribute('href', '/admin/threads?username=alice');

    unmount();
    window.history.pushState({}, '', '/');
    renderWithQueries(<AdminUser />);
    submitMemberSearch(userId);

    await waitFor(() =>
      expect(mockedUsersApi.getUser).toHaveBeenCalledTimes(2),
    );
    expect(
      await screen.findByRole('heading', {
        name: 'Unknown member',
      }),
    ).toBeInTheDocument();
    for (const [direction, urlDirection] of [
      ['received', 'received'],
      ['given', 'given'],
    ]) {
      const card = screen.getByRole('region', {
        name: `Thread votes ${direction}`,
      });
      for (const sentiment of ['positive', 'negative']) {
        expect(
          within(card).getByRole('link', { name: new RegExp(sentiment) }),
        ).toHaveAttribute(
          'href',
          `/admin/threads?userId=${userId}&vote=${urlDirection}-${sentiment}`,
        );
      }
    }
  });

  it('changes a member role after confirmation and refreshes the profile', async () => {
    mockedUsersApi.getUser.mockResolvedValue(
      makeReportCard({
        profile: {
          _id: userId,
          displayName: 'Alice Example',
          email: 'alice@example.org',
          roles: ['user'],
          username: 'alice',
        },
      }),
    );
    mockedUsersApi.setUserRole.mockResolvedValueOnce({});

    renderWithQueries(<AdminUser />);

    submitMemberSearch(userId);

    await screen.findByRole('heading', { name: 'alice: Alice Example' });
    expect(
      screen.queryByRole('button', { name: 'Unshadowban' }),
    ).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Suspend' }));

    expect(screen.getByRole('dialog')).toHaveTextContent('Suspend alice?');
    confirmRoleChange('Suspend');
    await waitFor(() =>
      expect(mockedUsersApi.setUserRole).toHaveBeenCalledWith(
        userId,
        'suspended',
      ),
    );
    await waitFor(() =>
      expect(mockedUsersApi.getUser).toHaveBeenCalledTimes(2),
    );
  });

  it.each(['add', 'remove'])('can %s greeter status', async action => {
    const roles = action === 'remove' ? ['user', 'welcome-team'] : ['user'];
    mockedUsersApi.getUser.mockResolvedValue(
      makeReportCard({ profile: { _id: userId, username: 'river', roles } }),
    );
    mockedUsersApi.setUserRole.mockResolvedValue({});
    renderWithQueries(<AdminUser />);
    submitMemberSearch(userId);
    const label = action === 'remove' ? 'Remove greeter' : 'Make greeter';
    fireEvent.click(await screen.findByRole('button', { name: label }));
    confirmRoleChange(label);
    await waitFor(() =>
      expect(mockedUsersApi.setUserRole).toHaveBeenCalledWith(
        userId,
        'welcome-team',
        action,
      ),
    );
    await waitFor(() =>
      expect(mockedUsersApi.getUser).toHaveBeenCalledTimes(2),
    );
  });
  it.each(['add', 'remove'])('can %s support team status', async action => {
    const roles = action === 'remove' ? ['user', 'support-team'] : ['user'];
    mockedUsersApi.getUser.mockResolvedValue(
      makeReportCard({ profile: { _id: userId, username: 'river', roles } }),
    );
    mockedUsersApi.setUserRole.mockResolvedValue({});
    renderWithQueries(<AdminUser />);
    submitMemberSearch(userId);
    fireEvent.click(
      await screen.findByRole('button', {
        name:
          action === 'remove'
            ? 'Remove from support team'
            : 'Add to support team',
      }),
    );
    confirmRoleChange('Confirm support role change');
    await waitFor(() =>
      expect(mockedUsersApi.setUserRole).toHaveBeenCalledWith(
        userId,
        'support-team',
        action,
      ),
    );
  });

  it.each([
    ['user', 'shadowban'],
    ['user', 'suspended', 'shadowban'],
  ])(
    'replaces Shadow ban with Unshadowban and refreshes the member report (%s)',
    async (...roles) => {
      const shadowbanned = makeReportCard({
        profile: { _id: userId, username: 'river', roles },
      });
      const restored = makeReportCard({
        profile: {
          _id: userId,
          username: 'river',
          roles: roles.filter(role => role !== 'shadowban'),
        },
      });
      mockedUsersApi.getUser
        .mockResolvedValueOnce(shadowbanned)
        .mockResolvedValueOnce(restored);
      mockedUsersApi.setUserRole.mockResolvedValueOnce({});
      renderWithQueries(<AdminUser />);
      submitMemberSearch(userId);

      const unshadowban = await screen.findByRole('button', {
        name: 'Unshadowban',
      });
      expect(
        screen.queryByRole('button', { name: 'Shadow ban' }),
      ).not.toBeInTheDocument();
      expect(unshadowban.previousElementSibling).toHaveTextContent('Suspend');
      fireEvent.click(unshadowban);
      expect(screen.getByRole('dialog')).toHaveTextContent(
        'Past hidden messages will stay hidden.',
      );
      confirmRoleChange('Unshadowban');
      await waitFor(() =>
        expect(mockedUsersApi.setUserRole).toHaveBeenCalledWith(
          userId,
          'shadowban',
          'remove',
        ),
      );
      await waitFor(() =>
        expect(mockedUsersApi.getUser).toHaveBeenCalledTimes(2),
      );
      await waitFor(() =>
        expect(
          screen.queryByRole('button', { name: 'Unshadowban' }),
        ).not.toBeInTheDocument(),
      );
    },
  );

  it('keeps a shadowban when its confirmation is declined', async () => {
    mockedUsersApi.getUser.mockResolvedValueOnce(
      makeReportCard({
        profile: {
          _id: userId,
          username: 'river',
          roles: ['user', 'shadowban'],
        },
      }),
    );
    renderWithQueries(<AdminUser />);
    submitMemberSearch(userId);

    fireEvent.click(await screen.findByRole('button', { name: 'Unshadowban' }));
    confirmRoleChange('Cancel');
    expect(mockedUsersApi.setUserRole).not.toHaveBeenCalled();
  });

  it('reports failed unshadowbanning and re-enables the action', async () => {
    mockedUsersApi.getUser.mockResolvedValueOnce(
      makeReportCard({
        profile: {
          _id: userId,
          username: 'river',
          roles: ['user', 'shadowban'],
        },
      }),
    );
    mockedUsersApi.setUserRole.mockRejectedValueOnce(new Error('Unavailable'));
    renderWithQueries(<AdminUser />);
    submitMemberSearch(userId);

    fireEvent.click(await screen.findByRole('button', { name: 'Unshadowban' }));
    confirmRoleChange('Unshadowban');
    expect(
      await screen.findByText('Could not change the role. Please try again.'),
    ).toBeInTheDocument();
    expect(
      within(screen.getByRole('dialog')).getByRole('button', {
        name: 'Unshadowban',
      }),
    ).toBeEnabled();
  });

  it('shows failed role changes and re-enables the control', async () => {
    mockedUsersApi.getUser.mockResolvedValue(
      makeReportCard({
        profile: { _id: userId, username: 'river', roles: ['user'] },
      }),
    );
    mockedUsersApi.setUserRole.mockRejectedValueOnce(new Error('Unavailable'));
    renderWithQueries(<AdminUser />);
    submitMemberSearch(userId);
    fireEvent.click(
      await screen.findByRole('button', { name: 'Make greeter' }),
    );
    confirmRoleChange('Make greeter');
    expect(
      await screen.findByText('Could not change the role. Please try again.'),
    ).toBeInTheDocument();
    expect(
      within(screen.getByRole('dialog')).getByRole('button', {
        name: 'Make greeter',
      }),
    ).toBeEnabled();
  });

  it('reports a refresh failure without offering to repeat a successful change', async () => {
    mockedUsersApi.getUser
      .mockResolvedValueOnce(
        makeReportCard({
          profile: { _id: userId, username: 'river', roles: ['user'] },
        }),
      )
      .mockRejectedValueOnce(new Error('Unavailable'));
    mockedUsersApi.setUserRole.mockResolvedValueOnce({});
    renderWithQueries(<AdminUser />);
    submitMemberSearch(userId);
    fireEvent.click(
      await screen.findByRole('button', { name: 'Make greeter' }),
    );
    confirmRoleChange('Make greeter');

    expect(
      await screen.findByText(
        'The role was updated, but member details could not be refreshed. Close this dialog and reload the report.',
      ),
    ).toBeInTheDocument();
    confirmRoleChange('Close');
    expect(mockedUsersApi.setUserRole).toHaveBeenCalledTimes(1);
  });

  it('keeps focus in the dialog and lets Escape cancel before submission', async () => {
    mockedUsersApi.getUser.mockResolvedValueOnce(
      makeReportCard({
        profile: { _id: userId, username: 'river', roles: ['user'] },
      }),
    );
    renderWithQueries(<AdminUser />);
    submitMemberSearch(userId);

    fireEvent.click(await screen.findByRole('button', { name: 'Shadow ban' }));
    const dialog = await screen.findByRole('dialog');
    await waitFor(() =>
      expect(dialog.contains(document.activeElement)).toBe(true),
    );

    fireEvent.keyDown(document, { key: 'Escape', keyCode: 27 });
    await waitFor(() =>
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument(),
    );
    expect(mockedUsersApi.setUserRole).not.toHaveBeenCalled();
  });

  it('uses a neutral prompt when a profile has no username', async () => {
    mockedUsersApi.getUser.mockResolvedValueOnce(
      makeReportCard({ profile: { _id: userId, roles: ['user'] } }),
    );
    renderWithQueries(<AdminUser />);
    submitMemberSearch(userId);
    fireEvent.click(await screen.findByRole('button', { name: 'Suspend' }));
    expect(screen.getByRole('dialog')).toHaveTextContent(
      'Suspend this member?',
    );
  });

  it('announces progress and prevents cancelling while a role change is pending', async () => {
    let finishRoleChange!: (value: unknown) => void;
    mockedUsersApi.getUser.mockResolvedValue(
      makeReportCard({
        profile: { _id: userId, username: 'river', roles: ['user'] },
      }),
    );
    mockedUsersApi.setUserRole.mockReturnValue(
      new Promise<unknown>(resolve => {
        finishRoleChange = resolve;
      }),
    );
    renderWithQueries(<AdminUser />);
    submitMemberSearch(userId);

    fireEvent.click(await screen.findByRole('button', { name: 'Suspend' }));
    confirmRoleChange('Suspend');

    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByRole('status')).toHaveTextContent(
      'Updating role…',
    );
    expect(
      within(dialog).getByRole('button', { name: 'Cancel' }),
    ).toBeDisabled();
    const updateButton = within(dialog).getByRole('button', {
      name: 'Updating…',
    });
    updateButton.removeAttribute('disabled');
    fireEvent.click(updateButton);
    fireEvent.keyDown(dialog, { key: 'Escape' });
    expect(dialog).toBeVisible();
    expect(mockedUsersApi.setUserRole).toHaveBeenCalledTimes(1);
    finishRoleChange({});
    await waitFor(() =>
      expect(mockedUsersApi.getUser).toHaveBeenCalledTimes(2),
    );
  });

  it('does not change roles when confirmation is declined', async () => {
    mockedUsersApi.getUser.mockResolvedValueOnce(
      makeReportCard({
        profile: {
          _id: userId,
          displayName: 'Alice Example',
          email: 'alice@example.org',
          roles: ['user'],
          username: 'alice',
        },
      }),
    );

    renderWithQueries(<AdminUser />);

    submitMemberSearch(userId);

    await screen.findByRole('heading', { name: 'alice: Alice Example' });
    fireEvent.click(screen.getByRole('button', { name: 'Suspend' }));

    confirmRoleChange('Cancel');
    expect(mockedUsersApi.setUserRole).not.toHaveBeenCalled();
  });

  it.each([
    ['Suspend', ['user']],
    ['Shadow ban', ['user']],
    ['Make volunteer', ['user']],
    ['Make volunteer alumni', ['user']],
    ['Make greeter', ['user']],
    ['Remove greeter', ['user', 'welcome-team']],
    ['Unshadowban', ['user', 'shadowban']],
  ])(
    'does not apply %s when its confirmation is declined',
    async (label, roles) => {
      mockedUsersApi.getUser.mockResolvedValueOnce(
        makeReportCard({
          profile: { _id: userId, username: 'river', roles },
        }),
      );

      renderWithQueries(<AdminUser />);
      submitMemberSearch(userId);
      fireEvent.click(await screen.findByRole('button', { name: label }));

      expect(screen.getByRole('dialog')).toBeVisible();
      confirmRoleChange('Cancel');
      expect(mockedUsersApi.setUserRole).not.toHaveBeenCalled();
    },
  );

  it.each([
    ['Shadow ban', 'shadowban'],
    ['Make volunteer', 'volunteer'],
    ['Make volunteer alumni', 'volunteer-alumni'],
  ])('applies %s after confirmation', async (label, role) => {
    mockedUsersApi.getUser.mockResolvedValue(
      makeReportCard({
        profile: { _id: userId, username: 'river', roles: ['user'] },
      }),
    );
    mockedUsersApi.setUserRole.mockResolvedValueOnce({});

    renderWithQueries(<AdminUser />);
    submitMemberSearch(userId);
    fireEvent.click(await screen.findByRole('button', { name: label }));

    const prompt =
      role === 'shadowban'
        ? 'Shadow ban river?'
        : `Set river's role to ${role}?`;
    expect(screen.getByRole('dialog')).toHaveTextContent(prompt);
    confirmRoleChange(
      role === 'shadowban' ? 'Shadow ban' : 'Confirm role change',
    );
    await waitFor(() =>
      expect(mockedUsersApi.setUserRole).toHaveBeenCalledWith(userId, role),
    );
  });
});

it('shows Unsuspend only for suspended members and refreshes after success', async () => {
  const suspended = makeReportCard({
    profile: {
      _id: userId,
      username: 'fictional-member',
      displayName: 'Fictional Member',
      roles: ['user', 'suspended', 'shadowban'],
    },
  });
  const restored = makeReportCard({
    profile: { ...suspended.profile, roles: ['user', 'shadowban'] },
  });
  mockedUsersApi.getUserByUsername.mockResolvedValueOnce(suspended);
  mockedUsersApi.unsuspendMember.mockResolvedValue({
    changed: true,
    message: 'Member unsuspended.',
  });
  mockedUsersApi.getUser.mockResolvedValueOnce(restored);
  renderWithQueries(<AdminUser username="fictional-member" />);
  fireEvent.click(await screen.findByRole('button', { name: 'Unsuspend' }));
  fireEvent.change(screen.getByLabelText('Administrator reason'), {
    target: { value: 'Reviewed fictional suspension.' },
  });
  fireEvent.click(
    within(screen.getByRole('dialog')).getByRole('button', {
      name: 'Confirm unsuspension',
    }),
  );
  await waitFor(() =>
    expect(
      screen.queryByRole('button', { name: 'Unsuspend' }),
    ).not.toBeInTheDocument(),
  );
  expect(mockedUsersApi.getUser).toHaveBeenCalledWith(userId);
  expect(screen.getByRole('button', { name: 'Unshadowban' })).toBeVisible();
});

it('updates the admin profile flag and links to the role list', async () => {
  mockedUsersApi.getUserByUsername.mockResolvedValueOnce(makeReportCard());
  vi.mocked(supportApi.setMemberFlag).mockResolvedValue(undefined);
  window.history.pushState({}, '', '/admin/user/alice');
  renderWithQueries(<AdminUser username="alice" />);
  fireEvent.click(
    await screen.findByRole('button', { name: 'Flag for follow-up' }),
  );
  expect(
    await screen.findByRole('link', { name: 'Flagged for follow-up' }),
  ).toHaveAttribute('href', '/admin/search-users?role=flagged');
  fireEvent.click(screen.getByRole('button', { name: 'Remove flag' }));
  await screen.findByRole('button', { name: 'Flag for follow-up' });
});
