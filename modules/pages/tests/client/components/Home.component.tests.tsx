import type { MockedFunction } from 'vitest';
import React, { type PropsWithChildren } from 'react';
import { createInstance } from 'i18next';
import { I18nextProvider } from 'react-i18next';
import { act, screen, waitFor } from '@testing-library/react';
import { renderWithQueries } from '@/testutils/client/query.testutil';
import http from '@trustroots/core/http-client';
import { deferred } from '@/testutils/client/deferred.testutil';

import '@/config/client/i18n';
import Home, {
  getSignupUrl,
} from '@/modules/pages/client/components/Home.component';
import { listFeaturedNostrNotes } from '@/modules/core/client/api/featured-nostr-notes.api';
import * as circlesAPI from '@/modules/tribes/client/api/tribes.api';
import type { TribeSummary } from '@/modules/tribes/client/api/tribes.api';
import { fakeAnalytics } from '@/testutils/client/analytics.testutil';

const analytics = fakeAnalytics();
const render = (
  ui: React.ReactElement,
  options?: Parameters<typeof renderWithQueries>[1],
) => renderWithQueries(ui, { wrapper: analytics.wrapper, ...options });

vi.mock('@tanstack/react-router', async () =>
  (
    await import('@/testutils/client/router-location.testutil')
  ).mockRouterModule(),
);
vi.mock('@/modules/tribes/client/api/tribes.api');
vi.mock('@/modules/core/client/api/featured-nostr-notes.api');

const mockListFeaturedNotes = vi.mocked(listFeaturedNostrNotes);
const mockReadCircles = vi.mocked(circlesAPI.read);
const mockGetConnections = vi.mocked(circlesAPI.getConnections);
// The null response intentionally exercises the unresolved-route-circle case.
const mockGetCircle = vi.mocked(circlesAPI.get) as MockedFunction<
  (slug: string) => Promise<TribeSummary | null>
>;
const circle = (id: string, slug: string, label: string): TribeSummary => ({
  _id: id,
  slug,
  label,
  count: 3,
});

vi.mock('@/modules/core/client/components/Board', async () => {
  const actualReact = await vi.importActual<typeof import('react')>('react');
  function MockBoard({
    children,
    style,
  }: PropsWithChildren<{ style?: React.CSSProperties }>) {
    return actualReact.createElement(
      'div',
      { 'data-testid': 'board', style },
      children,
    );
  }
  return { default: MockBoard };
});

vi.mock('@/modules/core/client/components/Screenshot', async () => {
  const actualReact = await vi.importActual<typeof import('react')>('react');
  function MockScreenshot() {
    return actualReact.createElement('div', null, 'screenshot');
  }
  return { default: MockScreenshot };
});

vi.mock('@/modules/core/client/components/BoardCredits', async () => {
  const actualReact = await vi.importActual<typeof import('react')>('react');
  function MockBoardCredits() {
    return actualReact.createElement('div', null, 'board-credits');
  }
  return { default: MockBoardCredits };
});

beforeEach(() => {
  mockGetConnections.mockResolvedValue({ recent: [], hosts: [] });
  mockListFeaturedNotes.mockResolvedValue([]);
});

afterEach(() => {
  vi.clearAllMocks();
});

describe('getSignupUrl', () => {
  it('returns plain signup url without a circle', () => {
    expect(getSignupUrl()).toBe('/signup');
  });

  it('appends the circle slug when present', () => {
    expect(getSignupUrl('hitchhikers')).toBe('/signup?tribe=hitchhikers');
  });
});

describe('<Home />', () => {
  const notificationLink = () =>
    screen.queryByRole('link', { name: 'Turn on message notifications' });

  it.each(['immediate', 'daily', 'weekly', undefined] as const)(
    'omits the prompt for the %s email schedule',
    async frequency => {
      mockReadCircles.mockResolvedValueOnce([]);
      const get = vi.spyOn(http, 'get');
      await act(async () => {
        render(
          <Home
            user={{ username: 'member', messageEmailFrequency: frequency }}
          />,
        );
      });
      expect(notificationLink()).toBeNull();
      expect(get).not.toHaveBeenCalledWith(
        '/api/users/unified-push',
        expect.anything(),
      );
      get.mockRestore();
    },
  );

  it.each([true, false])(
    'uses the active Android registration status (%s) when emails are off',
    async hasRegistration => {
      mockReadCircles.mockResolvedValueOnce([]);
      const get = vi
        .spyOn(http, 'get')
        .mockResolvedValueOnce({ data: { hasRegistration } });
      render(
        <Home user={{ username: 'member', messageEmailFrequency: 'off' }} />,
      );
      if (hasRegistration) {
        await waitFor(() => expect(get).toHaveBeenCalled());
        expect(notificationLink()).toBeNull();
      } else
        expect(
          await screen.findByRole('link', {
            name: 'Turn on message notifications',
          }),
        ).toHaveAttribute(
          'href',
          '/profile/edit/account#message-notifications',
        );
      get.mockRestore();
    },
  );

  it('omits the prompt when the registration check fails', async () => {
    mockReadCircles.mockResolvedValueOnce([]);
    const get = vi
      .spyOn(http, 'get')
      .mockRejectedValueOnce(new Error('offline'));
    await act(async () => {
      render(
        <Home user={{ username: 'member', messageEmailFrequency: 'off' }} />,
      );
    });
    expect(notificationLink()).toBeNull();
    get.mockRestore();
  });

  it('cancels the registration check when the member leaves', async () => {
    const pending = deferred<{ data: { hasRegistration: boolean } }>();
    mockReadCircles.mockResolvedValueOnce([]);
    const get = vi.spyOn(http, 'get').mockReturnValueOnce(pending.promise);
    const { unmount } = render(
      <Home user={{ username: 'member', messageEmailFrequency: 'off' }} />,
    );
    const signal = get.mock.calls[0][1]!.signal;
    unmount();
    expect(signal!.aborted).toBe(true);
    await act(async () =>
      pending.resolve({ data: { hasRegistration: false } }),
    );
    get.mockRestore();
  });

  it('translates the member count in the pages namespace', async () => {
    mockReadCircles.mockResolvedValueOnce([]);
    window.history.pushState({}, '', '/');
    const i18n = createInstance();
    await i18n.init({
      lng: 'en',
      keySeparator: false,
      nsSeparator: false,
      resources: {
        en: {
          pages: {
            'Trustroots is over <2>{{memberCount}} members</2> strong and growing!':
              'Meet <2>{{memberCount}} travellers</2>.',
          },
        },
      },
    });

    render(
      <I18nextProvider i18n={i18n}>
        <Home user={null} />
      </I18nextProvider>,
    );

    const count = new Intl.NumberFormat().format(140000);
    expect(
      await screen.findByRole('link', { name: `${count} travellers` }),
    ).toHaveAttribute('href', '/statistics');
  });

  it('renders the intro and join button for logged-out visitors', async () => {
    mockReadCircles.mockResolvedValueOnce([]);
    window.history.pushState({}, '', '/');

    render(<Home user={null} />);

    expect(await screen.findByText('How does it work?')).toBeInTheDocument();
    expect(
      await screen.findByRole('link', { name: 'Join Trustroots now' }),
    ).toHaveAttribute('href', '/signup');
    expect(screen.getByRole('link', { name: 'Statistics' })).toHaveAttribute(
      'href',
      '/statistics',
    );
    expect(screen.getByRole('link', { name: 'Safety' })).toHaveAttribute(
      'href',
      '/safety',
    );
    expect(screen.getByRole('link', { name: 'Volunteering' })).toHaveAttribute(
      'href',
      '/support?category=volunteering',
    );
    expect(
      screen.queryByRole('link', { name: 'Add a profile photo' }),
    ).toBeNull();
    expect(mockGetConnections).not.toHaveBeenCalled();
    expect(notificationLink()).toBeNull();
  });

  it.each([
    [480, 699, '400px'],
    [480, 700, '658px'],
    [481, 640, '598px'],
  ])(
    'sizes the board for a %ipx x %ipx viewport',
    async (width, height, boardHeight) => {
      const originalInnerWidth = window.innerWidth;
      const originalInnerHeight = window.innerHeight;
      mockReadCircles.mockResolvedValueOnce([]);
      window.history.pushState({}, '', '/');
      Object.defineProperty(window, 'innerWidth', {
        configurable: true,
        value: width,
      });
      Object.defineProperty(window, 'innerHeight', {
        configurable: true,
        value: height,
      });

      try {
        render(<Home user={null} />);

        expect(
          await screen.findByText('How does it work?'),
        ).toBeInTheDocument();
        expect(screen.getAllByTestId('board')[0]).toHaveStyle({
          height: boardHeight,
        });
      } finally {
        Object.defineProperty(window, 'innerWidth', {
          configurable: true,
          value: originalInnerWidth,
        });
        Object.defineProperty(window, 'innerHeight', {
          configurable: true,
          value: originalInnerHeight,
        });
      }
    },
  );

  it.each([
    { avatarSource: 'local', avatarUploaded: true },
    { avatarSource: 'gravatar', emailHash: 'example-hash' },
  ])(
    'hides the photo link for a configured $avatarSource photo',
    async photo => {
      mockReadCircles.mockResolvedValueOnce([]);
      await act(async () => {
        render(<Home user={{ username: 'member', ...photo }} />);
      });
      expect(
        screen.queryByRole('link', { name: 'Add a profile photo' }),
      ).toBeNull();
    },
  );

  it('renders fetched circles', async () => {
    const pending = deferred<TribeSummary[]>();
    mockReadCircles.mockReturnValueOnce(pending.promise);
    window.history.pushState({}, '', '/');

    render(
      <Home
        user={{
          _id: 'me',
          username: 'me',
          displayName: 'Current User',
        }}
      />,
    );

    expect(
      screen.getByRole('link', { name: 'Add a profile photo' }),
    ).toHaveAttribute('href', '/profile/edit/photo');
    const intro = screen.getByRole('heading', { name: 'Circles' });
    expect(screen.getByRole('link', { name: 'More circles' })).toBeVisible();
    expect(screen.queryByText('Hitchhikers')).not.toBeInTheDocument();

    await act(async () =>
      pending.resolve([
        circle('circle-1', 'hitchhikers', 'Hitchhikers'),
        circle('circle-2', 'cyclists', 'Cyclists'),
        circle('circle-3', 'musicians', 'Musicians'),
      ]),
    );
    expect(await screen.findByText('Hitchhikers')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Circles' })).toBe(intro);
    expect(mockReadCircles).toHaveBeenCalledWith({ limit: 3 });
  });

  it('prepends a circle from route params when missing from first response', async () => {
    mockReadCircles.mockResolvedValueOnce([
      circle('circle-1', 'mountainbiking', 'Mountain Bikers'),
    ]);
    mockGetCircle.mockResolvedValueOnce(
      circle('circle-2', 'hitchhikers', 'Hitchhikers'),
    );
    window.history.pushState({}, '', '/?circle=hitchhikers');

    render(<Home user={null} photoCredits={{}} />);

    expect(
      await screen.findByRole('link', { name: 'Hitchhikers' }),
    ).toBeInTheDocument();
    expect(mockGetCircle).toHaveBeenCalledWith('hitchhikers');
    expect(
      await screen.findByRole('link', { name: 'Join Trustroots now' }),
    ).toHaveAttribute('href', '/signup?tribe=hitchhikers');
    expect(
      screen.getByRole('link', { name: 'Join Trustroots' }),
    ).toHaveAttribute('href', '/signup?tribe=hitchhikers');
  });

  it('uses legacy tribe route params for circle-specific signup links', async () => {
    mockReadCircles.mockResolvedValueOnce([
      circle('circle-1', 'cyclists', 'Cyclists'),
    ]);
    window.history.pushState({}, '', '/?tribe=cyclists');

    render(<Home user={null} photoCredits={{}} />);

    expect(
      await screen.findByRole('link', { name: 'Join Trustroots now' }),
    ).toHaveAttribute('href', '/signup?tribe=cyclists');
    expect(circlesAPI.get).not.toHaveBeenCalled();
  });

  it('does not prepend unresolved route circles', async () => {
    mockReadCircles.mockResolvedValueOnce([
      circle('circle-1', 'mountainbiking', 'Mountain Bikers'),
    ]);
    mockGetCircle.mockResolvedValueOnce(null);
    window.history.pushState({}, '', '/?circle=hitchhikers');

    render(<Home user={null} photoCredits={{}} />);

    expect(await screen.findByText('Mountain Bikers')).toBeInTheDocument();
    expect(screen.queryByText('Hitchhikers')).not.toBeInTheDocument();
    expect(mockGetCircle).toHaveBeenCalledWith('hitchhikers');
  });

  it('loads connections when a signed-in account has only a username', async () => {
    mockReadCircles.mockResolvedValueOnce([]);
    render(<Home user={{ username: 'sample' }} />);
    expect(await screen.findByText('How does it work?')).toBeVisible();
    expect(mockGetConnections).toHaveBeenCalledTimes(1);
  });

  it('keeps the signed-in feed together until both initial requests finish', async () => {
    mockReadCircles.mockResolvedValueOnce([]);
    const notes =
      deferred<Awaited<ReturnType<typeof listFeaturedNostrNotes>>>();
    const connections =
      deferred<Awaited<ReturnType<typeof circlesAPI.getConnections>>>();
    mockListFeaturedNotes.mockReturnValueOnce(notes.promise);
    mockGetConnections.mockReturnValueOnce(connections.promise);

    const { container } = render(<Home user={{ username: 'sample' }} />);
    const feed = container.querySelector('.home-member-feed');
    expect(feed).toHaveAttribute('aria-busy', 'true');
    expect(
      feed?.querySelectorAll('.home-member-feed-placeholder span'),
    ).toHaveLength(2);

    await act(async () =>
      notes.resolve([
        {
          id: 'ab'.repeat(32),
          content: 'A fictional community update.',
          npub: 'npub1fictional',
          publishedAt: '2026-11-01T12:00:00.000Z',
        },
      ]),
    );
    expect(feed).toHaveAttribute('aria-busy', 'true');
    expect(
      screen.queryByRole('heading', { name: 'Trustroots updates' }),
    ).not.toBeInTheDocument();

    await act(async () =>
      connections.resolve({
        recent: [
          {
            _id: 'sample-member',
            username: 'sample-member',
            displayName: 'Example Member',
            activity: 'today',
          },
        ],
        hosts: [],
      }),
    );
    expect(feed).toHaveAttribute('aria-busy', 'false');
    expect(screen.getByText('A fictional community update.')).toBeVisible();
    expect(screen.getByRole('link', { name: /Example Member/ })).toBeVisible();
  });

  it('finishes loading the signed-in feed if both requests fail', async () => {
    mockReadCircles.mockResolvedValueOnce([]);
    mockListFeaturedNotes.mockRejectedValueOnce(new Error('Offline'));
    mockGetConnections.mockRejectedValueOnce(new Error('Offline'));

    const { container } = render(
      <Home
        user={{
          username: 'sample',
          avatarSource: 'local',
          avatarUploaded: true,
        }}
      />,
    );
    const feed = container.querySelector('.home-member-feed');
    await waitFor(() => expect(feed).toHaveAttribute('aria-busy', 'false'));
    expect(feed).toBeEmptyDOMElement();
  });

  it('ignores a feed request from the previous signed-in account', async () => {
    mockReadCircles.mockResolvedValueOnce([]);
    const connections =
      deferred<Awaited<ReturnType<typeof circlesAPI.getConnections>>>();
    mockGetConnections.mockReturnValueOnce(connections.promise);
    const { rerender } = render(<Home user={{ username: 'previous' }} />);

    rerender(<Home user={{ username: 'current' }} />);
    await act(async () =>
      connections.resolve({
        recent: [
          {
            _id: 'previous-connection',
            username: 'previous-connection',
            displayName: 'Previous Connection',
            activity: 'today',
          },
        ],
        hosts: [],
      }),
    );
    expect(mockListFeaturedNotes.mock.calls[0][0]?.aborted).toBe(true);
    expect(
      screen.queryByRole('link', { name: /Previous Connection/ }),
    ).not.toBeInTheDocument();
  });

  it('hides both signup links for logged-in users', async () => {
    mockReadCircles.mockResolvedValueOnce([]);
    window.history.pushState({}, '', '/');

    render(
      <Home
        user={{
          _id: 'me',
          username: 'me',
          displayName: 'Current User',
        }}
      />,
    );

    expect(await screen.findByText('How does it work?')).toBeInTheDocument();
    expect(
      screen.queryByRole('link', { name: /^Join Trustroots( now)?$/ }),
    ).not.toBeInTheDocument();
  });
});
