import React from 'react';
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import AdminAuditLog from '@/modules/admin/client/components/AdminAuditLog.component';
import * as api from '@/modules/admin/client/api/audit-log.api';
import type {
  AdminAuditLogEntry,
  AuditActor,
} from '@/modules/admin/client/api/audit-log.api';

vi.mock('@trustroots/core/auth', async () =>
  (await import('@/testutils/client/auth.testutil')).mockAuthModule(),
);
vi.mock('@tanstack/react-router', async () =>
  (
    await import('@/testutils/client/router-location.testutil')
  ).mockRouterModule(),
);

vi.mock('@/modules/admin/client/api/audit-log.api');

const mockedApi = {
  getAuditLog: vi.mocked(api.getAuditLog),
  getAuditLogActors: vi.mocked(api.getAuditLogActors),
};

beforeEach(() => {
  mockedApi.getAuditLogActors.mockResolvedValue([
    { _id: 'staff-1', username: 'river', roles: ['admin'] },
  ]);
});
afterEach(() => vi.resetAllMocks());
function pending<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}
describe('Compact audit log', () => {
  it('summarises useful fields and keeps full details collapsed', async () => {
    mockedApi.getAuditLog.mockResolvedValueOnce([
      {
        _id: 'audit-1',
        date: '2026-01-01',
        route: '/api/admin/users',
        user: { _id: 'staff-1', username: 'river' },
        ipHash: 'a'.repeat(64),
        body: {
          username: 'forest',
          userId: '',
          absent: null,
          enabled: false,
          nested: { value: 1 },
        },
        query: { page: 1, limit: 20 },
        params: { id: 'fictional-id' },
      },
    ]);
    const { container } = render(<AdminAuditLog />);
    expect(screen.getByRole('status')).toHaveTextContent('Loading');
    await screen.findByRole('table');
    const summary = container.querySelector('.admin-audit-log-summary')!;
    expect(summary).toHaveTextContent('username: forest');
    expect(summary).toHaveTextContent('enabled: false');
    expect(summary).toHaveTextContent('nested: {"value":1}');
    expect(summary).not.toHaveTextContent('userId');
    expect(summary).not.toHaveTextContent('page');
    expect(summary).not.toHaveTextContent('limit');
    const details = container.querySelector('details')!;
    expect(details).not.toHaveAttribute('open');
    expect(screen.getByRole('link', { name: 'river' })).toHaveAttribute(
      'href',
      '/admin/user/river',
    );
    expect(details).toHaveTextContent('Audit log ID: audit-1');
    expect(details).toHaveTextContent('"limit": 20');
  });
  it('renders missing metadata and empty summaries', async () => {
    mockedApi.getAuditLog.mockResolvedValueOnce([{ _id: 'audit-2' }]);
    render(<AdminAuditLog />);
    await screen.findByText('Unknown route');
    expect(screen.getByText('Unknown')).toBeInTheDocument();
    expect(screen.getByRole('table').querySelector('time')).toHaveTextContent(
      '—',
    );
    expect(
      screen.getByText('IP identifier: Not collected'),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('table').querySelector('.admin-audit-log-summary'),
    ).toHaveTextContent('—');
  });

  it('handles invalid audit timestamps', async () => {
    mockedApi.getAuditLog.mockResolvedValueOnce([
      { _id: 'invalid-time', date: 'invalid' },
    ]);
    render(<AdminAuditLog />);
    const table = await screen.findByRole('table');
    expect(table.querySelector('time')).toHaveTextContent('—');
  });
  it('combines staff and team filters and displays empty results', async () => {
    mockedApi.getAuditLog.mockResolvedValue([]);
    render(<AdminAuditLog />);
    await screen.findByRole('option', { name: 'river' });
    fireEvent.change(screen.getByLabelText('Performed by'), {
      target: { value: 'river' },
    });
    await waitFor(() =>
      expect(mockedApi.getAuditLog).toHaveBeenLastCalledWith({
        username: 'river',
        action: '',
        hideOwn: true,
        team: '',
      }),
    );
    fireEvent.change(screen.getByLabelText('Team'), {
      target: { value: 'welcome-team' },
    });
    await waitFor(() =>
      expect(mockedApi.getAuditLog).toHaveBeenLastCalledWith({
        username: 'river',
        action: '',
        hideOwn: true,
        team: 'welcome-team',
      }),
    );
    expect(await screen.findByText('Nothing found...')).toBeInTheDocument();
    const ownActions = screen.getByRole('checkbox', {
      name: 'Don’t show my actions',
    });
    expect(ownActions).toBeChecked();
    fireEvent.change(screen.getByLabelText('Action'), {
      target: { value: 'suspend' },
    });
    fireEvent.click(ownActions);
    await waitFor(() =>
      expect(mockedApi.getAuditLog).toHaveBeenLastCalledWith({
        username: 'river',
        action: 'suspend',
        hideOwn: false,
        team: 'welcome-team',
      }),
    );
  });
  it('handles list errors', async () => {
    mockedApi.getAuditLog.mockRejectedValue(new Error('Failed'));
    render(<AdminAuditLog />);
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Could not load the audit log. Please try again.',
    );
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });
  it('reports actor option errors while keeping the loaded audit table visible', async () => {
    mockedApi.getAuditLogActors.mockRejectedValue(new Error('Failed'));
    mockedApi.getAuditLog.mockResolvedValue([
      { _id: 'audit-actor-error', route: '/api/admin/users' },
    ]);
    render(<AdminAuditLog />);
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Could not load the staff list. Please try again.',
    );
    expect(screen.getByRole('table')).toBeInTheDocument();
    expect(screen.getByText('/api/admin/users')).toBeInTheDocument();
  });
  type PendingAction = 'resolve' | 'reject';

  it.each(['resolve', 'reject'] as PendingAction[])(
    'ignores requests that %s after unmount',
    async (method: PendingAction) => {
      const list = pending<AdminAuditLogEntry[]>();
      const actors = pending<AuditActor[]>();
      mockedApi.getAuditLog.mockReturnValue(list.promise);
      mockedApi.getAuditLogActors.mockReturnValue(actors.promise);
      const { unmount } = render(<AdminAuditLog />);
      unmount();
      await act(async () => {
        list[method]([]);
        actors[method]([]);
      });
      expect(screen.queryByRole('table')).not.toBeInTheDocument();
    },
  );
  it('ignores a stale result after changing filters', async () => {
    const old = pending<AdminAuditLogEntry[]>();
    mockedApi.getAuditLog
      .mockReturnValueOnce(old.promise)
      .mockResolvedValueOnce([]);
    render(<AdminAuditLog />);
    fireEvent.change(screen.getByLabelText('Team'), {
      target: { value: 'admin' },
    });
    await screen.findByText('Nothing found...');
    await act(async () =>
      old.resolve([{ _id: 'stale', route: 'Stale route' }]),
    );
    expect(screen.queryByText('Stale route')).not.toBeInTheDocument();
  });
});

describe('Audit entry destinations', () => {
  const firstId = '111111111111111111111111';
  const secondId = '222222222222222222222222';

  it.each([
    [
      {
        route: '/api/admin/messages',
        body: { user1: firstId, user2: secondId },
      },
      'Member conversation',
      `/admin/messages?userId1=${firstId}&userId2=${secondId}`,
    ],
    ...[
      '',
      '/conversation',
      '/replies',
      '/replies/:messageId/retry',
      '/repeated-messages',
      '/:kind',
    ].map(
      suffix =>
        [
          {
            route: `/api/admin/support/:requestId${suffix}`,
            params: { requestId: firstId },
          },
          'Support request',
          `/admin/support/requests/${firstId}`,
        ] as const,
    ),
    ...['', '/repeated-messages'].map(
      suffix =>
        [
          {
            route: `/api/admin/support-message-reviews/:reviewId${suffix}`,
            params: { reviewId: firstId },
          },
          'Message review',
          `/admin/support/message-reviews/${firstId}`,
        ] as const,
    ),
    [
      {
        route: '/api/admin/support',
        query: { status: 'pending', category: 'reportMember', page: 2 },
      },
      'Support inbox',
      '/admin/support?status=pending&category=reportMember',
    ],
    [
      { route: '/api/admin/support', query: { status: 'resolved' } },
      'Support inbox',
      '/admin/support?status=resolved',
    ],
    [
      {
        route: '/api/admin/support',
        query: { status: 'invented', category: '../elsewhere' },
      },
      'Support inbox',
      '/admin/support',
    ],
    [
      {
        route: '/api/admin/support',
        query: { status: ['closed'], category: false },
      },
      'Support inbox',
      '/admin/support',
    ],
    [{ route: '/api/admin/support' }, 'Support inbox', '/admin/support'],
    [
      { route: '/api/admin/support-members' },
      'Support member search',
      '/admin/support/members',
    ],
    [
      {
        route: '/api/admin/support-members/:memberId',
        params: { memberId: 'fictional-member' },
      },
      'Support member',
      '/admin/support/member/fictional-member',
    ],
    [
      {
        route: '/api/admin/support-members/:memberId/flag',
        params: { memberId: firstId },
      },
      'Support member',
      `/admin/support/member/${firstId}`,
    ],
    [
      {
        route: '/api/admin/network-connections/:memberId',
        params: { memberId: firstId },
      },
      'External connection history',
      `/admin/user?id=${firstId}`,
    ],
    [
      { route: '/api/admin/notes', query: { userId: firstId } },
      'Member notes',
      `/admin/user?id=${firstId}`,
    ],
    [
      { route: '/api/admin/notes', body: { userId: firstId } },
      'Member notes',
      `/admin/user?id=${firstId}`,
    ],
    [
      { route: '/api/admin/user', body: { id: firstId } },
      'Member report',
      `/admin/user?id=${firstId}`,
    ],
    [
      { route: '/api/admin/user', body: { username: 'fictional-member' } },
      'Member report',
      '/admin/user/fictional-member',
    ],
    [
      { route: '/api/admin/user/change-role', body: { id: firstId } },
      'Member role change',
      `/admin/user?id=${firstId}`,
    ],
    [
      { route: '/api/admin/threads', body: { userId: firstId } },
      'Member message threads',
      `/admin/threads?userId=${firstId}`,
    ],
    [
      { route: '/api/admin/threads', body: { username: 'fictional-member' } },
      'Member message threads',
      '/admin/threads?username=fictional-member',
    ],
    [{ route: '/api/admin/users' }, 'Member search', '/admin/search-users'],
    [
      { route: '/api/admin/users/by-role' },
      'Member search',
      '/admin/search-users',
    ],
    [
      { route: '/api/admin/users/by-last-ip-hash' },
      'Member search',
      '/admin/search-users',
    ],
    [
      {
        route: '/api/admin/circles/:circle',
        params: { circle: 'fictional-circle' },
      },
      'Circle',
      '/admin/circles/fictional-circle',
    ],
    [{ route: '/api/admin/dashboard' }, 'Admin dashboard', '/admin'],
    [
      { route: '/api/admin/staff-blockers' },
      'Staff blockers',
      '/admin/staff-blockers',
    ],
  ] satisfies ReadonlyArray<
    readonly [Omit<AdminAuditLogEntry, '_id'>, string, string]
  >)('links %j to %s', async (entry, label, href) => {
    mockedApi.getAuditLog.mockResolvedValueOnce([
      { _id: 'audit-link', ...entry },
    ]);
    render(<AdminAuditLog />);
    const link = await screen.findByRole('link', { name: label });
    expect(link).toHaveAttribute('href', href);
    const route = screen.getByText(entry.route!, { exact: true });
    expect(route.closest('details')).not.toHaveAttribute('open');
  });

  it.each([
    [
      {
        route: '/api/admin/messages',
        body: { user1: firstId, user2: ['invalid'] },
      },
      'Member conversation',
    ],
    [
      { route: '/api/admin/support/:requestId/conversation' },
      'Support request',
    ],
    [
      {
        route: '/api/admin/support-message-reviews/:reviewId',
        params: { reviewId: '../other' },
      },
      'Message review',
    ],
    [
      {
        route: '/api/admin/support-members/:memberId',
        params: { memberId: '..' },
      },
      'Support member',
    ],
    [
      {
        route: '/api/admin/threads',
        body: { userId: 'wrong', username: null },
      },
      'Member message threads',
    ],
    [
      { route: '/api/admin/circles/:circle', params: { circle: '../admin' } },
      'Circle',
    ],
    [{ route: '/api/admin/notes' }, 'Member notes'],
    [{ route: '/api/admin/unknown' }, 'Other admin activity'],
  ] satisfies ReadonlyArray<
    readonly [Omit<AdminAuditLogEntry, '_id'>, string]
  >)('shows %j as plain text', async (entry, label) => {
    mockedApi.getAuditLog.mockResolvedValueOnce([
      { _id: 'audit-fallback', ...entry },
    ]);
    render(<AdminAuditLog />);
    expect(await screen.findByText(label, { exact: true })).toBeVisible();
    expect(screen.queryByRole('link', { name: label })).not.toBeInTheDocument();
  });
});
