import React, { type ComponentProps } from 'react';
import { act, fireEvent, screen, within } from '@testing-library/react';
import { renderWithQueries } from '@/testutils/client/query.testutil';

import '@/config/client/i18n';
import NavigationLoggedIn from '@/apps/web/src/components/NavigationLoggedIn';
import {
  listMemberships,
  type MembershipUpdate,
} from '@/modules/tribes/client/api/tribes.api';
import { mockSignOut } from '@/testutils/client/auth.testutil';
import { fakeAnalytics } from '@/testutils/client/analytics.testutil';

const analytics = fakeAnalytics();
const render = (
  ui: React.ReactElement,
  options?: Parameters<typeof renderWithQueries>[1],
) => renderWithQueries(ui, { wrapper: analytics.wrapper, ...options });

vi.mock('@trustroots/core/auth', async () =>
  (await import('@/testutils/client/auth.testutil')).mockAuthModule(),
);

vi.mock('@/modules/tribes/client/api/tribes.api', () => ({
  listMemberships: vi.fn(),
}));
const mockListMemberships = vi.mocked(listMemberships);

type AuthUser = ComponentProps<typeof NavigationLoggedIn>['user'];

function requireElement<T extends HTMLElement>(element: T | null): T {
  if (!element) throw new Error('Expected navigation element');
  return element;
}

vi.mock('@/modules/users/client/components/Avatar.component', async () => {
  const React = await vi.importActual<typeof import('react')>('react');

  function MockAvatar() {
    return <span>avatar</span>;
  }

  return { default: MockAvatar };
});

describe('<NavigationLoggedIn />', () => {
  beforeEach(() => {
    analytics.track.mockClear();
    mockListMemberships.mockReset();
    mockListMemberships.mockResolvedValue([]);
  });

  it.each([{ roles: ['support-team'] }, { roles: ['support-team', 'admin'] }])(
    'opens the permitted staff landing page for %j',
    ({ roles }) => {
      render(
        <NavigationLoggedIn
          currentPath="/admin/support"
          user={{ _id: 'fictional-support', username: 'support', roles }}
        />,
      );
      expect(screen.getByRole('link', { name: 'Admin' })).toHaveAttribute(
        'href',
        roles.includes('admin') ? '/admin' : '/admin/support',
      );
    },
  );
  const user: AuthUser = {
    _id: 'user-1',
    username: 'alice',
    displayName: 'Alice Example',
  };

  it('keeps the active map in both member search shortcuts', () => {
    render(
      <NavigationLoggedIn
        currentPath="/search"
        search="?location=Exampleville&tribe=travel"
        user={user}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Profile menu' }));
    for (const name of ['Find member by name', 'Find people']) {
      expect(screen.getByRole('link', { name })).toHaveAttribute(
        'href',
        '/search/members?mapQuery=location%3DExampleville%26tribe%3Dtravel',
      );
    }
  });

  it('renders primary links and menu items for signed-in users', () => {
    render(<NavigationLoggedIn currentPath="/search" user={user} />);

    expect(screen.getByRole('link', { name: 'Circles' })).toHaveAttribute(
      'href',
      '/circles',
    );
    expect(screen.getByRole('link', { name: 'Search hosts' })).toHaveAttribute(
      'href',
      '/search',
    );
    fireEvent.click(screen.getByRole('button', { name: 'Support' }));
    const supportMenu = requireElement(
      requireElement(
        screen.getByRole('button', { name: 'Support' }).closest('li'),
      ).querySelector<HTMLElement>('[data-slot="navigation-dropdown-panel"]'),
    );
    expect(
      within(supportMenu).getByRole('link', { name: 'Safety' }),
    ).toHaveAttribute('href', '/safety');
    expect(
      within(supportMenu).getByRole('link', { name: 'Report a bug' }),
    ).toHaveAttribute('href', '/support?category=reportBug');
    fireEvent.click(screen.getByRole('button', { name: 'Profile menu' }));
    expect(screen.getAllByText('Alice Example').length).toBe(2);
    expect(
      screen.queryByRole('link', { name: /^(Media|Foundation)$/ }),
    ).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'About' })).toHaveAttribute(
      'href',
      '/',
    );
    expect(screen.getByRole('link', { name: 'Statistics' })).toHaveAttribute(
      'href',
      '/statistics',
    );
    const wikiLink = screen.getByRole('link', { name: 'Wiki' });
    expect(wikiLink).toHaveAttribute('href', 'https://wiki.trustroots.org/');
    expect(wikiLink).toHaveAttribute('target', '_blank');
    expect(wikiLink).toHaveAttribute('rel', 'noopener noreferrer');
    const volunteeringLink = screen.getByRole('link', {
      name: 'Volunteering',
    });
    expect(volunteeringLink).toHaveAttribute(
      'href',
      '/support?category=volunteering',
    );
    expect(volunteeringLink).not.toHaveAttribute('target');
    expect(
      screen.queryByRole('link', { name: 'Contribute' }),
    ).not.toBeInTheDocument();
  });

  it('places the administrator shortcut immediately before Circles', () => {
    render(
      <NavigationLoggedIn
        currentPath="/admin"
        user={{ ...user, roles: ['user', 'admin'] }}
      />,
    );
    const admin = screen.getByRole('link', { name: 'Admin' });
    expect(admin).toHaveAttribute('href', '/admin');
    expect(admin.closest('li')).toHaveClass('active', 'tw:max-sm:hidden');
    const adminListItem = requireElement(admin.closest('li'));
    const circlesListItem = requireElement(
      screen.getByRole('link', { name: 'Circles' }).closest('li'),
    );
    expect(adminListItem.nextElementSibling).toBe(circlesListItem);
  });

  it.each([
    '/admin',
    '/admin/',
    '/admin/messages',
    '/admin/support/member/fictional-member',
  ])('keeps the Admin link selected on %s', currentPath => {
    render(
      <NavigationLoggedIn
        currentPath={currentPath}
        user={{
          _id: 'fictional-member',
          username: 'fictional-member',
          roles: ['admin'],
        }}
      />,
    );
    expect(
      screen.getByRole('link', { name: /^Admin$/ }).closest('li'),
    ).toHaveClass('active');
  });

  it('does not select the Admin link outside admin routes', () => {
    render(
      <NavigationLoggedIn
        currentPath="/messages"
        user={{ ...user, roles: ['admin'] }}
      />,
    );
    expect(
      screen.getByRole('link', { name: /^Admin$/ }).closest('li'),
    ).not.toHaveClass('active');
  });

  it.each([[undefined], [[]], [['user']]])(
    'omits the administrator shortcut for non-admin roles %j',
    (roles: string[] | undefined) => {
      render(
        <NavigationLoggedIn currentPath="/circles" user={{ ...user, roles }} />,
      );
      expect(
        screen.queryByRole('link', { name: 'Admin' }),
      ).not.toBeInTheDocument();
    },
  );

  it('links Greeters to acquisition stories and administrators to admin tools', () => {
    const { rerender } = render(
      <NavigationLoggedIn
        currentPath="/admin/acquisition-stories"
        user={{ ...user, roles: ['user', 'welcome-team'] }}
      />,
    );
    expect(screen.getByRole('link', { name: 'Admin' })).toHaveAttribute(
      'href',
      '/admin/acquisition-stories',
    );
    rerender(
      <NavigationLoggedIn
        currentPath="/admin"
        user={{ ...user, roles: ['user', 'admin'] }}
      />,
    );
    expect(screen.getByRole('link', { name: 'Admin' })).toHaveAttribute(
      'href',
      '/admin',
    );
  });

  it('signs out through useAuth', () => {
    render(<NavigationLoggedIn currentPath="/search" user={user} />);

    fireEvent.click(screen.getByRole('button', { name: 'Profile menu' }));
    const signOut = screen.getByRole('button', { name: 'Sign out' });
    expect(signOut).toHaveAttribute('type', 'button');

    fireEvent.click(signOut);

    expect(mockSignOut).toHaveBeenCalledTimes(1);
    expect(analytics.track).not.toHaveBeenCalled();
  });

  it('tracks top navigation clicks without member details', () => {
    const preventNavigation = (event: Event) => event.preventDefault();
    document.addEventListener('click', preventNavigation);
    try {
      render(
        <NavigationLoggedIn
          currentPath="/search"
          user={{ ...user, roles: ['admin'] }}
        />,
      );
      function expectTrackedClicks(
        navigation: ReturnType<typeof within>,
        clicks: Array<[string, string]>,
      ) {
        clicks.forEach(([name, item]) => {
          fireEvent.click(navigation.getByRole('link', { name }));
          expect(analytics.track).toHaveBeenLastCalledWith(
            'navigation_clicked',
            {
              surface: 'top',
              item,
            },
          );
        });
      }
      expect(
        screen.queryByRole('link', { name: 'Nostroots' }),
      ).not.toBeInTheDocument();
      expectTrackedClicks(screen, [
        ['Admin', 'admin'],
        ['Circles', 'circles'],
        ['Search hosts', 'search'],
        ['Messages', 'messages'],
        ['Host', 'host'],
        ['My profile, info and support', 'menu'],
      ]);
      fireEvent.click(screen.getByRole('button', { name: 'Support' }));
      expectTrackedClicks(
        within(screen.getByRole('dialog', { name: 'Support' })),
        [
          ['Frequently Asked Questions', 'support_faq'],
          ['Report a bug', 'support_report_bug'],
          ['Contact us', 'support_contact'],
          ['Safety', 'support_safety'],
        ],
      );
      fireEvent.click(screen.getByRole('button', { name: 'Profile menu' }));
      expectTrackedClicks(
        within(screen.getByRole('dialog', { name: 'Profile menu' })),
        [
          ['My profile', 'profile'],
          ['Edit profile', 'profile_edit'],
          ['Contacts', 'contacts'],
          ['Find people', 'find_people'],
          ['Account', 'account'],
        ],
      );

      // Submenu entries and padding are not credited to the parent item.
      analytics.track.mockClear();
      fireEvent.click(
        screen.getByRole('link', { name: 'Find member by name' }),
      );
      fireEvent.click(
        requireElement(
          screen.getByRole('link', { name: 'Search hosts' }).closest('li'),
        ),
      );
      expect(analytics.track).not.toHaveBeenCalled();
    } finally {
      document.removeEventListener('click', preventNavigation);
    }
  });

  it('marks active menu item for current path', () => {
    render(<NavigationLoggedIn currentPath="/messages" user={user} />);

    const messagesLink = screen.getByRole('link', { name: 'Messages' });
    expect(messagesLink.closest('li')).toHaveClass('active');
  });

  it('lists only the ten largest own circles without changing membership order', async () => {
    const member = Array.from({ length: 12 }, (_, index) => ({
      tribe: {
        _id: `circle-${index}`,
        slug: `circle-${index}`,
        label: `Circle ${index}`,
        count: index * 10,
      },
    }));
    mockListMemberships.mockResolvedValue([...member, {}]);
    render(
      <NavigationLoggedIn currentPath="/circles" user={{ ...user, member }} />,
    );
    await screen.findByRole('link', { name: 'Circle 11' });
    const item = requireElement(
      screen.getByRole('link', { name: 'Circles' }).closest('li'),
    );
    expect(item).toHaveClass('header-link-dropdown', 'active');
    const menu = requireElement(
      item.querySelector<HTMLElement>('.header-shortcut-list'),
    );
    expect(menu).toHaveClass('tw:max-sm:hidden');
    const links = within(menu).getAllByRole('link');
    expect(links.map(link => link.textContent)).toEqual(
      Array.from({ length: 10 }, (_, index) => `Circle ${11 - index}`),
    );
    expect(links[0]).toHaveAttribute('href', '/circles/circle-11');
    expect(member[0].tribe._id).toBe('circle-0');
  });

  it.each([[undefined], [[]]])('omits an empty circles menu for %j', member => {
    render(
      <NavigationLoggedIn currentPath="/search" user={{ ...user, member }} />,
    );
    const item = requireElement(
      screen.getByRole('link', { name: 'Circles' }).closest('li'),
    );
    expect(item.querySelector('.header-shortcut-list')).toBeNull();
    expect(item).not.toHaveClass('header-link-dropdown');
    expect(
      screen.getByRole('link', { name: 'Find member by name' }),
    ).toHaveAttribute('href', '/search/members');
  });

  it('puts Hackers first even when it would fall outside the ten largest circles', async () => {
    const member = Array.from({ length: 12 }, (_, index) => ({
      tribe: {
        _id: `circle-${index}`,
        slug: index === 0 ? 'hackers' : `circle-${index}`,
        label: index === 0 ? 'Hackers' : `Circle ${index}`,
        count: index,
      },
    }));
    mockListMemberships.mockResolvedValue(member);
    render(
      <NavigationLoggedIn currentPath="/circles" user={{ ...user, member }} />,
    );
    await screen.findByRole('link', { name: 'Hackers' });
    const item = requireElement(
      screen.getByRole('link', { name: 'Circles' }).closest('li'),
    );
    const menu = requireElement(
      item.querySelector<HTMLElement>('.header-shortcut-list'),
    );
    const links = within(menu).getAllByRole('link');
    expect(links.map(link => link.textContent)).toEqual([
      'Hackers',
      ...Array.from({ length: 9 }, (_, index) => `Circle ${11 - index}`),
    ]);
    expect(links[0]).toHaveAttribute('href', '/circles/hackers');
  });

  it('keeps primary links available when memberships fail to load', async () => {
    mockListMemberships.mockRejectedValue(new Error('Unavailable'));
    await act(async () => {
      render(<NavigationLoggedIn currentPath="/search" user={user} />);
    });
    expect(screen.getByRole('link', { name: 'Circles' })).toHaveAttribute(
      'href',
      '/circles',
    );
    expect(
      screen.getByRole('link', { name: 'Find member by name' }),
    ).toHaveAttribute('href', '/search/members');
  });

  it('ignores stale membership responses after the user changes', async () => {
    let resolveMemberships!: (value: MembershipUpdate[]) => void;
    mockListMemberships.mockReturnValueOnce(
      new Promise(resolve => {
        resolveMemberships = resolve;
      }),
    );
    const { rerender } = render(
      <NavigationLoggedIn currentPath="/search" user={user} />,
    );
    rerender(
      <NavigationLoggedIn
        currentPath="/search"
        user={{ ...user, _id: 'user-2' }}
      />,
    );
    await act(async () => {
      resolveMemberships([
        { tribe: { _id: 'old', slug: 'old', label: 'Old circle', count: 1 } },
      ]);
    });
    expect(
      screen.queryByRole('link', { name: 'Old circle' }),
    ).not.toBeInTheDocument();
  });
});
