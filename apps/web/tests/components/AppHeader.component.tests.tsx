import React from 'react';
import { act } from 'react-dom/test-utils';
import { fireEvent, render, screen } from '@testing-library/react';

import '@/config/client/i18n';
import AppHeader from '@/apps/web/src/components/AppHeader.component';
import type NavigationLoggedIn from '@/apps/web/src/components/NavigationLoggedIn';
import type NavigationLoggedOut from '@/apps/web/src/components/NavigationLoggedOut';

type LoggedInProps = React.ComponentProps<typeof NavigationLoggedIn>;
type LoggedOutProps = React.ComponentProps<typeof NavigationLoggedOut>;

vi.mock('@tanstack/react-router', async () =>
  (
    await import('@/testutils/client/router-location.testutil')
  ).mockRouterModule(),
);
vi.mock('@/apps/web/src/components/NavigationLoggedIn', async () => {
  const React = await vi.importActual<typeof import('react')>('react');

  function MockNavigationLoggedIn({ currentPath, user }: LoggedInProps) {
    return (
      <div data-testid="logged-in-navigation">
        {currentPath} {user.username}
      </div>
    );
  }

  return { default: MockNavigationLoggedIn };
});

vi.mock('@/apps/web/src/components/NavigationLoggedOut', async () => {
  const React = await vi.importActual<typeof import('react')>('react');

  function MockNavigationLoggedOut({ currentPath }: LoggedOutProps) {
    return <div data-testid="logged-out-navigation">{currentPath}</div>;
  }

  return { default: MockNavigationLoggedOut };
});

afterEach(() => {
  vi.clearAllMocks();
});

describe('<AppHeader />', () => {
  it.each([
    { platform: 'Android', userAgent: 'Mozilla/5.0', visible: true },
    { platform: 'Linux', userAgent: 'Mozilla/5.0 (Android)', visible: false },
    { platform: undefined, userAgent: 'Mozilla/5.0 (Android)', visible: true },
    { platform: '', userAgent: 'Mozilla/5.0 (Android)', visible: true },
    { platform: undefined, userAgent: 'Mozilla/5.0 (iPhone)', visible: false },
  ])(
    'uses platform $platform and user agent $userAgent to show the APK link ($visible)',
    ({ platform, userAgent, visible }) => {
      const navigator = window.navigator;
      const userAgentMock = vi
        .spyOn(navigator, 'userAgent', 'get')
        .mockReturnValue(userAgent);
      Object.defineProperty(navigator, 'userAgentData', {
        configurable: true,
        value: platform === undefined ? undefined : { platform },
      });

      try {
        render(<AppHeader />);

        const link = screen.queryByRole('link', {
          name: 'Download Android preview (APK)',
        });
        if (visible) {
          expect(link).toHaveAttribute(
            'href',
            'https://team.trustroots.org/apps/latest-apk/',
          );
          expect(link).not.toHaveAttribute('target');
        } else {
          expect(link).not.toBeInTheDocument();
        }
      } finally {
        Reflect.deleteProperty(navigator, 'userAgentData');
        userAgentMock.mockRestore();
      }
    },
  );

  it('replaces the Android download link when the old app identifies itself', () => {
    Object.defineProperty(window.navigator, 'userAgentData', {
      configurable: true,
      value: { platform: 'Android' },
    });
    try {
      const { rerender } = render(<AppHeader />);
      const link = { name: 'Download Android preview (APK)' };
      expect(screen.getByRole('link', link)).toBeInTheDocument();

      rerender(<AppHeader legacyAndroid />);
      expect(screen.queryByRole('link', link)).toBeNull();
      expect(screen.getByRole('note')).toHaveTextContent(
        'This app is no longer supported.',
      );
    } finally {
      Reflect.deleteProperty(window.navigator, 'userAgentData');
    }
  });

  it.each([false, true])(
    'skips navigation without leaving the current page (main present: %s)',
    hasMain => {
      window.history.pushState({}, '', '/search/members');
      render(
        <>
          <AppHeader />
          {hasMain && (
            <main id="tr-main" tabIndex={-1}>
              Member search
            </main>
          )}
        </>,
      );
      const event = new MouseEvent('click', {
        bubbles: true,
        cancelable: true,
      });
      fireEvent(
        screen.getByRole('link', { name: 'Skip to main content' }),
        event,
      );
      expect(event.defaultPrevented).toBe(true);
      expect(window.location.pathname).toBe('/search/members');
      if (hasMain) expect(screen.getByRole('main')).toHaveFocus();
    },
  );

  it('renders logged-out navigation with the current path', () => {
    window.history.pushState({}, '', '/signup');

    render(<AppHeader />);

    expect(screen.getByText('Skip to main content')).toHaveAttribute(
      'href',
      '#tr-main',
    );
    expect(screen.getByTestId('logged-out-navigation')).toHaveTextContent(
      '/signup',
    );
  });

  it('renders logged-in navigation with the router path', () => {
    window.history.pushState({}, '', '/profile/alice');

    render(
      <AppHeader
        user={{
          _id: 'user-1',
          displayName: 'Alice Example',
          username: 'alice',
        }}
      />,
    );

    expect(screen.getByTestId('logged-in-navigation')).toHaveTextContent(
      '/profile/alice alice',
    );
  });

  it('updates menu state from the React route without waiting for popstate', () => {
    const user = {
      _id: 'user-1',
      displayName: 'Alice Example',
      username: 'alice',
    };
    const { rerender } = render(
      <AppHeader currentPath="/profile/alice" user={user} />,
    );

    rerender(<AppHeader currentPath="/messages" user={user} />);

    expect(screen.getByTestId('logged-in-navigation')).toHaveTextContent(
      '/messages alice',
    );
  });

  it('tracks the rendered header height as navigation changes size', () => {
    let resizeHeader!: ResizeObserverCallback;
    const originalResizeObserver = global.ResizeObserver;
    const bounds = vi
      .spyOn(HTMLElement.prototype, 'getBoundingClientRect')
      .mockReturnValue(DOMRect.fromRect({ height: 54 }));
    global.ResizeObserver = class implements ResizeObserver {
      constructor(callback: ResizeObserverCallback) {
        resizeHeader = callback;
      }
      observe(target: Element) {
        void target;
      }
      unobserve(target: Element) {
        void target;
      }
      disconnect() {}
    };

    try {
      const { unmount } = render(<AppHeader />);
      expect(
        document.documentElement.style.getPropertyValue('--tr-header-height'),
      ).toBe('54px');

      bounds.mockReturnValue(DOMRect.fromRect({ height: 68 }));
      const onResize = resizeHeader;
      const mockObserver = new global.ResizeObserver(() => {});
      act(() => onResize([], mockObserver));
      expect(
        document.documentElement.style.getPropertyValue('--tr-header-height'),
      ).toBe('68px');

      unmount();
      expect(
        document.documentElement.style.getPropertyValue('--tr-header-height'),
      ).toBe('');
    } finally {
      bounds.mockRestore();
      global.ResizeObserver = originalResizeObserver;
    }
  });
});
