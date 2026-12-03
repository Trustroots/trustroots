import React from 'react';
import { screen } from '@testing-library/react';
import { renderWithQueries } from '@/testutils/client/query.testutil';
import AdminStaffBlockers from '@/modules/admin/client/components/AdminStaffBlockers.component';
import { getStaffBlockers } from '@/modules/admin/client/api/staff-blockers.api';
import type { StaffBlocker } from '@/modules/admin/shared/staff-blockers';
import { setViewer } from '@/testutils/client/auth.testutil';

vi.mock('@tanstack/react-router', async () =>
  (
    await import('@/testutils/client/router-location.testutil')
  ).mockRouterModule(),
);
vi.mock('@/modules/admin/client/api/staff-blockers.api');
vi.mock('@trustroots/core/auth', async () =>
  (await import('@/testutils/client/auth.testutil')).mockAuthModule(),
);

const mockedGetStaffBlockers = vi.mocked(getStaffBlockers);

beforeEach(() => {
  setViewer({ roles: ['welcome-team'] });
});

afterEach(() => {
  vi.clearAllMocks();
});

it('shows a loading message while waiting for the support list', () => {
  setViewer({});
  mockedGetStaffBlockers.mockReturnValueOnce(
    new Promise<StaffBlocker[]>(() => {}),
  );

  renderWithQueries(<AdminStaffBlockers />);

  expect(screen.getByText('Loading members…')).toBeInTheDocument();
});

it('shows the members who blocked the signed-in Greeter', async () => {
  mockedGetStaffBlockers.mockResolvedValueOnce([
    {
      _id: 'staff-1',
      username: 'staff-member',
      displayName: 'Staff Member',
      blockedBy: [
        {
          _id: 'member-1',
          username: 'sample-member',
          displayName: 'Sample Member',
        },
      ],
    },
  ]);

  renderWithQueries(<AdminStaffBlockers />);

  expect(
    await screen.findByText('Sample Member (@sample-member)'),
  ).toBeInTheDocument();
  expect(
    screen.getByRole('heading', { name: 'Members who blocked you' }),
  ).toBeInTheDocument();
});

it('groups blockers by staff account for administrators and omits empty groups', async () => {
  setViewer({ roles: ['admin'] });
  mockedGetStaffBlockers.mockResolvedValueOnce([
    {
      _id: 'staff-1',
      username: 'support-admin',
      blockedBy: [{ _id: 'member-1', username: 'sample-member' }],
    },
    { _id: 'staff-2', blockedBy: [{ _id: 'member-2' }] },
    { _id: 'staff-3', username: 'no-blockers', blockedBy: [] },
  ]);

  renderWithQueries(<AdminStaffBlockers />);

  expect(
    await screen.findByRole('heading', {
      name: 'support-admin (@support-admin)',
    }),
  ).toBeInTheDocument();
  expect(
    screen.getByRole('heading', { name: 'Staff member' }),
  ).toBeInTheDocument();
  expect(
    screen.getByText('sample-member (@sample-member)'),
  ).toBeInTheDocument();
  expect(screen.getByText('Member', { exact: true })).toBeInTheDocument();
  expect(
    screen.getByRole('link', { name: 'support-admin (@support-admin)' }),
  ).toHaveAttribute('href', '/admin/user/support-admin');
  expect(
    screen.getByRole('link', { name: 'sample-member (@sample-member)' }),
  ).toHaveAttribute('href', '/admin/user/sample-member');
  expect(screen.getByRole('link', { name: 'Staff member' })).toHaveAttribute(
    'href',
    '/admin/user?id=staff-2',
  );
  expect(screen.getByRole('link', { name: 'Member' })).toHaveAttribute(
    'href',
    '/admin/user?id=member-2',
  );
  expect(
    screen.queryByText('no-blockers', { exact: false }),
  ).not.toBeInTheDocument();
});

type EmptyBlockerCase = [string[], string];

it.each([
  [['welcome-team'], 'No members have blocked your account.'],
  [['admin'], 'No members have blocked staff accounts.'],
] as EmptyBlockerCase[])(
  'shows an empty state for %j',
  async (roles, message) => {
    setViewer({ roles });
    mockedGetStaffBlockers.mockResolvedValueOnce([
      { _id: 'staff-1', username: 'staff', blockedBy: [] },
    ]);

    renderWithQueries(<AdminStaffBlockers />);

    expect(await screen.findByText(message)).toBeInTheDocument();
  },
);

it('shows a load error instead of reporting an empty blocker list', async () => {
  setViewer(null);
  mockedGetStaffBlockers.mockRejectedValueOnce(new Error('Unavailable'));

  renderWithQueries(<AdminStaffBlockers />);

  expect(await screen.findByRole('alert')).toHaveTextContent(
    'Could not load members.',
  );
  expect(
    screen.queryByText('No members have blocked your account.'),
  ).not.toBeInTheDocument();
});
