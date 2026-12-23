import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';

import '@/config/client/i18n';
import useProfileSections from '@/modules/users/client/hooks/use-profile-sections';
import BottomBar from '@/modules/users/client/components/BottomNavigationSmall.component';

vi.mock('@tanstack/react-router', async () =>
  (
    await import('@/testutils/client/router-location.testutil')
  ).mockRouterModule(),
);

function BottomNavigationSmall({
  continuous = false,
  ...props
}: Omit<React.ComponentProps<typeof BottomBar>, 'navigation'> & {
  continuous?: boolean;
}) {
  const navigation = useProfileSections(props.username, 'mobile', continuous);
  return <BottomBar {...props} navigation={navigation} />;
}

describe('<BottomNavigationSmall />', () => {
  beforeEach(() => {
    window.history.pushState({}, 'Profile', '/profile/alice/accommodation');
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('scrolls below the action bar, tracks scrolling and allows returning to the same section', () => {
    const scrollBy = vi.spyOn(window, 'scrollBy').mockImplementation(() => {});
    const scrollTo = vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
    const position = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect');
    position.mockImplementation(function (this: HTMLElement) {
      return new DOMRect(
        0,
        this.id === 'profile-section-accommodation' ? 500 : 0,
        320,
        80,
      );
    });
    const { unmount } = render(
      <>
        <nav className="navbar-fixed-top-below" />
        <section id="profile-section-about" />
        <section id="profile-section-accommodation" />
        <BottomNavigationSmall
          continuous
          contactCount={0}
          isSelf
          username="alice"
        />
      </>,
    );
    expect(scrollBy).toHaveBeenCalledWith({ top: 404, behavior: 'instant' });
    fireEvent.scroll(window);
    expect(screen.getByRole('tab', { name: 'About' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    fireEvent.click(screen.getByRole('tab', { name: 'Hosting' }));
    expect(scrollBy).toHaveBeenCalledTimes(2);
    fireEvent.click(screen.getByRole('tab', { name: 'Overview' }));
    expect(window.location.pathname).toBe('/profile/alice/overview');
    expect(scrollTo).toHaveBeenCalledWith({ top: 0, behavior: 'instant' });
    unmount();
  });

  it('falls back to Overview when the linked section is missing', () => {
    const scrollBy = vi.spyOn(window, 'scrollBy').mockImplementation(() => {});
    render(
      <BottomNavigationSmall
        continuous
        contactCount={0}
        isSelf
        username="alice"
      />,
    );
    expect(scrollBy).not.toHaveBeenCalled();
    fireEvent.scroll(window);
    expect(screen.getByRole('tab', { name: 'Overview' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
  });

  it('leaves modified clicks to the browser without switching tabs', () => {
    render(<BottomNavigationSmall contactCount={0} isSelf username="alice" />);
    expect(
      fireEvent.click(screen.getByRole('tab', { name: 'About' }), {
        ctrlKey: true,
      }),
    ).toBe(true);
    expect(screen.getByRole('tab', { name: 'Hosting' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
  });

  it('stops tracking contacts when the last contact is removed', () => {
    const scrollBy = vi.spyOn(window, 'scrollBy').mockImplementation(() => {});
    const profile = (count: number) => (
      <>
        <section id="profile-section-accommodation" />
        {count > 0 && <section id="profile-section-contacts" />}
        <BottomNavigationSmall
          continuous
          contactCount={count}
          isSelf={false}
          username="alice"
        />
      </>
    );
    const { rerender } = render(profile(1));
    fireEvent.scroll(window);
    expect(screen.getByRole('tab', { name: /Contacts/ })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    rerender(profile(0));
    fireEvent.scroll(window);
    expect(screen.getByRole('tab', { name: 'Hosting' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    expect(scrollBy).toHaveBeenCalledTimes(1);
  });

  it('renders mobile profile tabs and marks the current path active', () => {
    render(<BottomNavigationSmall contactCount={4} isSelf username="alice" />);

    expect(screen.getByRole('tab', { name: 'Overview' })).toHaveAttribute(
      'href',
      '/profile/alice/overview',
    );
    expect(screen.getByRole('tab', { name: 'About' })).toHaveAttribute(
      'href',
      '/profile/alice/about',
    );
    expect(screen.getByRole('tab', { name: 'Hosting' })).toHaveAttribute(
      'href',
      '/profile/alice/accommodation',
    );
    expect(screen.getByRole('tab', { name: /Contacts/ })).toHaveAttribute(
      'href',
      '/profile/alice/contacts',
    );
    expect(screen.getByText('4')).toHaveAttribute('data-slot', 'badge');
    expect(
      screen.getByRole('tab', { name: 'Hosting' }).closest('li'),
    ).toHaveClass('active');
  });

  it('updates active tab locally after a tab click', () => {
    render(<BottomNavigationSmall contactCount={0} isSelf username="alice" />);

    fireEvent.click(screen.getByRole('tab', { name: 'About' }));

    expect(
      screen.getByRole('tab', { name: 'About' }).closest('li'),
    ).toHaveClass('active');
    expect(
      screen.getByRole('tab', { name: 'Hosting' }).closest('li'),
    ).not.toHaveClass('active');
  });

  it('hides contacts tab from other members when there are no contacts', () => {
    render(
      <BottomNavigationSmall
        contactCount={0}
        isSelf={false}
        username="alice"
      />,
    );

    expect(
      screen.queryByRole('tab', { name: /Contacts/ }),
    ).not.toBeInTheDocument();
  });

  it('defaults the active tab to about when the path has no subpage', () => {
    window.history.pushState({}, 'Profile', '/profile/alice');

    render(<BottomNavigationSmall contactCount={0} isSelf username="alice" />);

    expect(
      screen.getByRole('tab', { name: 'About' }).closest('li'),
    ).toHaveClass('active');
  });

  it('shows contacts for the current user even with no contacts yet', () => {
    render(<BottomNavigationSmall contactCount={0} isSelf username="alice" />);

    expect(screen.getByRole('tab', { name: /Contacts/ })).toHaveAttribute(
      'href',
      '/profile/alice/contacts',
    );
  });
});
