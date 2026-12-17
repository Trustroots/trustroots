import React from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import AdminHeader from '@/modules/admin/client/components/AdminHeader.component';
import type { AuthUser } from '@trustroots/core/auth';
import { setViewer } from '@/testutils/client/auth.testutil';

type AdminUserFixture = AuthUser;

vi.mock('@trustroots/core/auth', async () =>
  (await import('@/testutils/client/auth.testutil')).mockAuthModule(),
);
vi.mock('@tanstack/react-router', async () =>
  (
    await import('@/testutils/client/router-location.testutil')
  ).mockRouterModule(),
);

const originalWidth = window.innerWidth;
afterEach(() => {
  Object.defineProperty(window, 'innerWidth', {
    configurable: true,
    value: originalWidth,
  });
  window.history.pushState({}, '', '/');
});

beforeEach(() => {
  setViewer({ roles: ['admin'] });
});
afterEach(() => {
  setViewer(null);
});

describe('<AdminHeader />', () => {
  it('lets staff jump from a member record to an authorised section', () => {
    Object.defineProperty(window, 'innerWidth', {
      configurable: true,
      value: 390,
    });
    window.history.pushState({}, '', '/admin/user/example');
    setViewer({ roles: ['support-team'] });
    render(<AdminHeader />);
    const menu = screen.getByRole('combobox', { name: 'Admin menu' });
    expect(menu).toHaveDisplayValue('Member details');
    expect(
      within(menu).queryByRole('option', { name: 'MongoDB' }),
    ).not.toBeInTheDocument();
    fireEvent.change(menu, { target: { value: '/admin/support/members' } });
    expect(window.location.pathname).toBe('/admin/support/members');
    expect(menu).toHaveDisplayValue('Member search');
    fireEvent.change(menu, { target: { value: '/admin' } });
    expect(window.location.pathname).toBe('/admin');
  });

  it('prompts staff to choose a section on an unlisted mobile route', () => {
    Object.defineProperty(window, 'innerWidth', {
      configurable: true,
      value: 390,
    });
    window.history.pushState({}, '', '/admin/messages');
    render(<AdminHeader />);
    expect(
      screen.getByRole('combobox', { name: 'Admin menu' }),
    ).toHaveDisplayValue('Go to section…');
  });

  it('groups administrator links by task', () => {
    render(<AdminHeader />);

    for (const [name, labels] of [
      [
        'Member support',
        [
          'Dashboard',
          'Support inbox',
          'Member search',
          'Flagged members',
          'External connection search',
          'Staff blockers',
          'Location corrections',
        ],
      ],
      ['Circles', ['Circles', 'Hackerspaces']],
      ['Experiences', ['Reference threads', 'Experience changes']],
      ['Outreach', ['Acquisition stories', 'Newsletter', 'Nostr', 'Email']],
      [
        'Audit',
        [
          'Audit log',
          'Username changes',
          'Gravatar',
          'Signup watchlist',
          'MongoDB',
        ],
      ],
    ] as const) {
      const group = within(screen.getByRole('list', { name }));
      expect(group.getAllByRole('link').map(link => link.textContent)).toEqual(
        labels,
      );
    }
  });

  it('shows support navigation without administrator tools', () => {
    setViewer({ roles: ['support-team'] });
    render(<AdminHeader />);
    expect(screen.getByRole('link', { name: 'Dashboard' })).toHaveAttribute(
      'href',
      '/admin',
    );
    expect(
      screen.getByRole('link', { name: 'Support inbox' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Member search' })).toHaveAttribute(
      'href',
      '/admin/support/members',
    );
    expect(
      screen.getByRole('link', { name: 'External connection search' }),
    ).toHaveAttribute('href', '/admin/network-connections');
    expect(
      screen.getByRole('link', { name: 'Staff blockers' }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: 'Location corrections' }),
    ).toHaveAttribute('href', '/admin/location-corrections');
    expect(
      screen.getByRole('link', { name: 'Experience changes' }),
    ).toHaveAttribute('href', '/admin/experience-changes');
    expect(
      screen.queryByRole('link', { name: 'Messages' }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole('link', { name: 'Email' }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole('list', { name: 'Conversations' }),
    ).not.toBeInTheDocument();
  });

  it('marks only the member search route active within support navigation', () => {
    setViewer({ roles: ['support-team'] });
    window.history.pushState({}, '', '/admin/support/members');
    render(<AdminHeader />);

    expect(
      screen.getByRole('link', { name: 'Member search' }).closest('li'),
    ).toHaveClass('active');
    expect(screen.getByRole('link', { name: 'Member search' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    expect(
      screen.getByRole('link', { name: 'Support inbox' }).closest('li'),
    ).not.toHaveClass('active');
    expect(
      screen.getByRole('link', { name: 'Support inbox' }),
    ).not.toHaveAttribute('aria-current', 'page');
  });
  it.each([
    { roles: ['welcome-team'] },
    {},
    null,
  ] as Array<AdminUserFixture | null>)(
    'shows only acquisition navigation for non-admin %j',
    user => {
      setViewer(user);
      render(<AdminHeader />);
      expect(screen.getAllByRole('link')).toHaveLength(
        user?.roles?.includes('welcome-team') ? 3 : 1,
      );
      expect(
        screen.queryByRole('link', { name: 'Audit log' }),
      ).not.toBeInTheDocument();

      expect(
        screen.getByRole('link', { name: 'Acquisition stories' }),
      ).toBeInTheDocument();
      expect(
        screen.queryByRole('link', { name: 'Analysis' }),
      ).not.toBeInTheDocument();
      if (user?.roles?.includes('welcome-team')) {
        expect(
          screen.getByRole('link', { name: 'Location corrections' }),
        ).toHaveAttribute('href', '/admin/location-corrections');
      }
    },
  );

  it('shows the blocked-member support page to Greeters', () => {
    setViewer({ roles: ['welcome-team'] });
    render(<AdminHeader />);

    expect(
      screen.getByRole('link', { name: 'Staff blockers' }),
    ).toHaveAttribute('href', '/admin/staff-blockers');
  });

  it('omits conversation navigation while on a conversation route', () => {
    window.history.pushState({}, '', '/admin/messages');

    render(<AdminHeader />);

    expect(
      screen.getByRole('navigation', { name: 'Administration' }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('list', { name: 'Conversations' }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole('link', { name: 'Messages' }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole('link', { name: 'Threads' }),
    ).not.toBeInTheDocument();
  });

  it('marks acquisition stories as active', () => {
    window.history.pushState({}, '', '/admin/acquisition-stories');

    render(<AdminHeader />);

    expect(
      screen.getByRole('link', { name: 'Acquisition stories' }).closest('li'),
    ).toHaveClass('active');
    expect(
      screen.queryByRole('link', { name: 'Analysis' }),
    ).not.toBeInTheDocument();
  });

  it('focuses the first available admin input', () => {
    render(
      <>
        <AdminHeader />
        <main className="tw:page-container">
          <input aria-label="First field" />
          <input aria-label="Second field" />
        </main>
      </>,
    );

    expect(screen.getByLabelText('First field')).toHaveFocus();
  });
});
