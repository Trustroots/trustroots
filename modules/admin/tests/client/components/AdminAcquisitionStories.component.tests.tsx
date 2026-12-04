import React from 'react';
import { fireEvent, screen, within } from '@testing-library/react';
import { renderWithQueries } from '@/testutils/client/query.testutil';

import '@/config/client/i18n';
import AdminAcquisitionStories from '@/modules/admin/client/components/AdminAcquisitionStories.component';
import * as acquisitionStoriesApi from '@/modules/admin/client/api/acquisition-stories.api';
import { useLanguagesQuery } from '@/modules/core/client/api/languages.api';
import type { AuthUser } from '@trustroots/core/auth';
import { setViewer } from '@/testutils/client/auth.testutil';
import { hoverTooltip } from '@/testutils/client/tooltip.testutil';

vi.mock('@trustroots/core/auth', async () =>
  (await import('@/testutils/client/auth.testutil')).mockAuthModule(),
);
vi.mock('@tanstack/react-router', async () =>
  (
    await import('@/testutils/client/router-location.testutil')
  ).mockRouterModule(),
);

vi.mock('@/modules/admin/client/api/acquisition-stories.api');
vi.mock('@/modules/core/client/api/languages.api');
const mockedAcquisitionStoriesApi = vi.mocked(acquisitionStoriesApi);
const mockedUseLanguagesQuery = vi.mocked(useLanguagesQuery);
vi.mock('@/modules/core/client/components/LoadingIndicator', async () => {
  const React = await vi.importActual<typeof import('react')>('react');

  return {
    default: function MockLoadingIndicator() {
      return <div role="alertdialog">Wait a moment</div>;
    },
  };
});

type ViewerFixture = AuthUser;
type AcquisitionStoryFixture = {
  _id: string;
  username: string;
  acquisitionStory?: string;
  circleCount?: number;
  created?: string;
  displayName?: string;
  email?: string;
  emailConfirmed?: boolean;
  flagged?: boolean;
  hostingLocation?: number[];
  locationFrom?: string;
  locationLiving?: string;
  public?: boolean;
  restrictionStatuses?: ('suspended' | 'shadowban')[];
  restrictedMatches?: Array<{
    _id: string;
    username: string;
    displayName?: string;
    matchReasons: string[];
    restrictionStatuses?: ('suspended' | 'shadowban')[];
  }>;
  languages?: string[];
  welcomer?: {
    _id: string;
    username: string;
    displayName?: string;
    created?: string;
  } | null;
};

type LanguagesQueryResult = ReturnType<typeof useLanguagesQuery>;

// The page only consumes these fields from the React Query result, so the
// remaining React Query state is intentionally omitted in this mock fixture.
function languageQueryFixture(
  data: Record<string, string>,
): LanguagesQueryResult {
  return { data, isLoading: false } as LanguagesQueryResult;
}

function storyFixture(fixture: AcquisitionStoryFixture) {
  return fixture;
}

beforeEach(() => {
  setViewer({ roles: ['admin'] });
  mockedUseLanguagesQuery.mockReturnValue(
    languageQueryFixture({
      eng: 'English',
      fre: 'French',
      spa: 'Spanish',
      ger: 'German',
    }),
  );
});

afterEach(() => {
  setViewer(null);
  vi.clearAllMocks();
});

describe('<AdminAcquisitionStories />', () => {
  it('lets greeters retry flagging a story and shows its new status', async () => {
    setViewer({ _id: 'greeter-id', roles: ['welcome-team'] });
    mockedAcquisitionStoriesApi.getAcquisitionStories.mockResolvedValueOnce([
      storyFixture({
        _id: 'greeter-id',
        username: 'fictional-greeter',
        public: true,
      }),
      storyFixture({
        _id: 'member-id',
        username: 'river-member',
        public: true,
      }),
      storyFixture({
        _id: 'flagged-id',
        username: 'hill-member',
        public: true,
        flagged: true,
      }),
    ]);
    let resolveFlag = () => {};
    mockedAcquisitionStoriesApi.flagAcquisitionStoryMember
      .mockRejectedValueOnce(new Error('Request failed'))
      .mockReturnValueOnce(
        new Promise<void>(resolve => {
          resolveFlag = resolve;
        }),
      );

    renderWithQueries(<AdminAcquisitionStories />);
    const flag = await screen.findByRole('button', {
      name: 'Flag river-member for follow-up',
    });
    const row = within(flag.closest('tr')!);
    expect(
      screen.queryByRole('button', {
        name: 'Flag fictional-greeter for follow-up',
      }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Flag hill-member for follow-up' }),
    ).not.toBeInTheDocument();
    expect(screen.getByText('Flagged for follow-up')).toBeVisible();

    fireEvent.click(flag);
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Could not flag this account. Please try again.',
    );
    fireEvent.click(flag);
    expect(flag).toBeDisabled();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(
      mockedAcquisitionStoriesApi.flagAcquisitionStoryMember,
    ).toHaveBeenNthCalledWith(2, 'member-id');
    resolveFlag();
    expect(await row.findByText('Flagged for follow-up')).toBeVisible();
    expect(flag).not.toBeInTheDocument();
  });

  it('filters by member details and displays account emails to administrators', async () => {
    mockedAcquisitionStoriesApi.getAcquisitionStories.mockResolvedValueOnce([
      storyFixture({
        _id: '1',
        username: 'river-member',
        public: true,
        displayName: 'Fictional Traveller',
        email: 'river+signup@example.test',
        locationLiving: 'Fictional Forest',
        locationFrom: 'Fictional Harbour',
        acquisitionStory: 'Referred by a neighbour',
      }),
      storyFixture({ _id: '2', username: 'hill-member', public: true }),
    ]);
    renderWithQueries(<AdminAcquisitionStories />);

    const email = await screen.findByText('river+signup@example.test');
    expect(
      screen.getByRole('columnheader', { name: 'Email address' }),
    ).toBeVisible();
    const search = screen.getByRole('searchbox', { name: 'Search stories' });
    for (const query of [
      '  +SIGNUP@EXAMPLE  ',
      'river-mem',
      'fictional traveller',
      'forest',
      'harbour',
      'neighbour',
    ]) {
      fireEvent.change(search, { target: { value: query } });
      expect(email).toBeVisible();
      expect(screen.queryByText('hill-member')).not.toBeInTheDocument();
    }

    fireEvent.change(search, { target: { value: 'unmatched' } });
    expect(
      screen.getByText('No acquisition stories match your search.'),
    ).toBeVisible();
    fireEvent.change(search, { target: { value: ' ' } });
    expect(screen.getByText('hill-member')).toBeVisible();
  });

  it.each(['welcome-team', 'support-team'])(
    'lets %s search by username without exposing email',
    async role => {
      setViewer({ roles: [role] });
      mockedAcquisitionStoriesApi.getAcquisitionStories.mockResolvedValueOnce([
        storyFixture({
          _id: '1',
          username: 'river-member',
          email: 'fictional@example.test',
          public: true,
        }),
      ]);
      renderWithQueries(<AdminAcquisitionStories />);

      await screen.findByText('river-member');
      expect(
        screen.queryByRole('columnheader', { name: 'Email address' }),
      ).not.toBeInTheDocument();
      expect(
        screen.queryByText('fictional@example.test'),
      ).not.toBeInTheDocument();
      const search = screen.getByRole('searchbox', { name: 'Search stories' });
      fireEvent.change(search, { target: { value: 'example.test' } });
      expect(screen.queryByText('river-member')).not.toBeInTheDocument();
      fireEvent.change(search, { target: { value: 'RIVER' } });
      expect(screen.getByText('river-member')).toBeVisible();
    },
  );

  it.each(['admin', 'welcome-team', 'support-team'])(
    'shows restriction badges independently of visibility for %s',
    async role => {
      setViewer({ roles: [role] });
      mockedAcquisitionStoriesApi.getAcquisitionStories.mockResolvedValueOnce([
        {
          _id: 'restricted-id',
          username: 'restricted-member',
          public: true,
          restrictionStatuses: ['suspended', 'shadowban'],
          restrictedMatches: [
            {
              _id: 'match-id',
              username: 'matched-member',
              matchReasons: ['Username identifier'],
              restrictionStatuses: ['shadowban'],
            },
            { _id: 'old-match-id', username: 'older-match', matchReasons: [] },
          ],
        },
        {
          _id: 'active-id',
          username: 'active-member',
          restrictionStatuses: [],
        },
        { _id: 'older-id', username: 'older-member' },
      ]);
      renderWithQueries(<AdminAcquisitionStories />);
      fireEvent.change(
        screen.getByRole('combobox', { name: 'Profile visibility' }),
        { target: { value: 'all' } },
      );
      await screen.findByRole('table');
      for (const username of ['restricted-member', 'matched-member']) {
        expect(screen.getByRole('link', { name: username })).toHaveAttribute(
          'href',
          role === 'admin' ? `/admin/user/${username}` : `/profile/${username}`,
        );
      }
      const row = screen
        .getByRole('link', { name: 'restricted-member' })
        .closest('tr')!;
      expect(within(row).getByText('Suspended')).toHaveAttribute(
        'data-intent',
        'danger',
      );
      expect(within(row).getAllByText('Shadowbanned')).toHaveLength(2);
      expect(within(row).getByText('Hidden', { exact: true })).toBeVisible();
      for (const name of ['active-member', 'older-member']) {
        const activeRow = screen.getByRole('link', { name }).closest('tr')!;
        expect(
          within(activeRow).queryByText(/Suspended|Shadowbanned/),
        ).not.toBeInTheDocument();
      }
    },
  );

  it.each(['admin', 'welcome-team', 'support-team'] as const)(
    'filters unassigned members and preserves sorting for %s',
    async role => {
      setViewer({ roles: [role] });
      mockedAcquisitionStoriesApi.getAcquisitionStories.mockResolvedValueOnce([
        storyFixture({
          _id: 'river-id',
          username: 'river',
          public: true,
          welcomer: null,
        }),
        storyFixture({
          _id: 'forest-id',
          username: 'forest',
          public: true,
          welcomer: {
            _id: 'greeter-id',
            username: 'greeter',
            created: '2026-01-01T00:00:00.000Z',
          },
        }),
        storyFixture({ _id: 'brook-id', username: 'brook', public: true }),
      ]);

      renderWithQueries(<AdminAcquisitionStories />);
      await screen.findByRole('table');
      const checkbox = screen.getByRole('checkbox', {
        name: 'Unassigned only',
      });
      const memberOrder = () =>
        Array.from(document.querySelectorAll('tbody tr')).map(
          row => row.querySelector('td:nth-child(2)')?.textContent || '',
        );

      expect(checkbox).toBeChecked();
      fireEvent.click(screen.getByRole('button', { name: 'Member' }));
      expect(memberOrder()).toEqual(['brook', 'river']);
      expect(screen.getAllByText('Unassigned', { exact: true })).toHaveLength(
        2,
      );
      fireEvent.click(screen.getByRole('button', { name: 'Member ▲' }));
      expect(memberOrder()).toEqual(['river', 'brook']);
      fireEvent.click(checkbox);
      expect(memberOrder()).toEqual(['river', 'forest', 'brook']);
      expect(
        mockedAcquisitionStoriesApi.getAcquisitionStories,
      ).toHaveBeenCalledTimes(1);
    },
  );

  it('keeps the filter available when all members are assigned', async () => {
    mockedAcquisitionStoriesApi.getAcquisitionStories.mockResolvedValueOnce([
      {
        _id: 'forest-id',
        username: 'forest',
        public: true,
        welcomer: {
          _id: 'greeter-id',
          username: 'greeter',
          created: '2026-01-01T00:00:00.000Z',
        },
      },
    ]);

    renderWithQueries(<AdminAcquisitionStories />);
    const checkbox = screen.getByRole('checkbox', { name: 'Unassigned only' });
    expect(
      await screen.findByText('No unassigned acquisition stories found.'),
    ).toBeVisible();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    expect(checkbox).toBeVisible();
    fireEvent.click(checkbox);
    expect(screen.getByRole('link', { name: 'forest' })).toBeVisible();
  });

  it('filters by profile visibility together with assignment without refetching', async () => {
    mockedAcquisitionStoriesApi.getAcquisitionStories.mockResolvedValueOnce([
      { _id: 'visible-id', username: 'visible-member', public: true },
      {
        _id: 'hidden-assigned-id',
        username: 'hidden-assigned',
        public: false,
        welcomer: {
          _id: 'greeter-id',
          username: 'fictional-greeter',
          created: '2026-01-01T00:00:00.000Z',
        },
      },
      { _id: 'hidden-id', username: 'hidden-member', public: false },
    ]);

    renderWithQueries(<AdminAcquisitionStories />);
    await screen.findByRole('table');

    const visibility = screen.getByRole('combobox', {
      name: 'Profile visibility',
    });
    const memberOrder = () =>
      Array.from(document.querySelectorAll('tbody tr')).map(
        row => row.querySelector('td:nth-child(2)')?.textContent || '',
      );

    expect(visibility).toHaveValue('visible');
    expect(memberOrder()).toEqual(['visible-member']);
    expect(
      screen.getByText(
        'Hidden profiles include unconfirmed signups and shadowbanned accounts.',
      ),
    ).toBeVisible();

    fireEvent.change(visibility, { target: { value: 'hidden' } });
    expect(memberOrder()).toEqual(['hidden-member']);

    fireEvent.click(screen.getByRole('checkbox', { name: 'Unassigned only' }));
    expect(memberOrder()).toEqual(['hidden-assigned', 'hidden-member']);
    expect(
      mockedAcquisitionStoriesApi.getAcquisitionStories,
    ).toHaveBeenCalledTimes(1);
  });

  it('keeps visibility controls available when a visibility filter has no matches', async () => {
    mockedAcquisitionStoriesApi.getAcquisitionStories.mockResolvedValueOnce([
      { _id: 'visible-id', username: 'visible-member', public: true },
    ]);

    renderWithQueries(<AdminAcquisitionStories />);
    await screen.findByRole('table');
    fireEvent.change(
      screen.getByRole('combobox', { name: 'Profile visibility' }),
      {
        target: { value: 'hidden' },
      },
    );

    expect(
      screen.getByText('No unassigned acquisition stories found.'),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('combobox', { name: 'Profile visibility' }),
    ).toBeVisible();
    expect(
      screen.getByRole('checkbox', { name: 'Unassigned only' }),
    ).toBeVisible();
  });

  it.each([
    { roles: ['welcome-team'] },
    {},
    null,
  ] as Array<ViewerFixture | null>)(
    'uses public member links for a non-administrator %j',
    async user => {
      setViewer(user);
      mockedAcquisitionStoriesApi.getAcquisitionStories.mockResolvedValueOnce([
        {
          _id: 'member-id',
          username: 'river',
          acquisitionStory: 'Friends',
          public: true,
          restrictedMatches: [
            {
              _id: 'match-id',
              username: 'forest',
              matchReasons: ['Username identifier'],
            },
          ],
        },
      ]);
      renderWithQueries(<AdminAcquisitionStories />);
      expect(
        await screen.findByRole('link', { name: 'river' }),
      ).toHaveAttribute('href', '/profile/river');
      expect(screen.getByRole('link', { name: 'forest' })).toHaveAttribute(
        'href',
        '/profile/forest',
      );
    },
  );

  it('loads and renders acquisition stories with member links', async () => {
    mockedAcquisitionStoriesApi.getAcquisitionStories.mockResolvedValueOnce([
      {
        _id: '111111111111111111111111',
        acquisitionStory: 'I met people at a hitchhiking festival.',
        circleCount: 3,
        created: '2026-04-05T06:07:08.000Z',
        displayName: 'Alice Example',
        hostingLocation: [52.37, 4.9],
        locationFrom: 'Fictional origin',
        locationLiving: 'Fictional home',
        public: true,
        restrictedMatches: [
          {
            _id: '222222222222222222222222',
            displayName: 'Restricted Example',
            matchReasons: ['Username identifier'],
            restrictionStatuses: ['shadowban'],
            username: 'restricted',
          },
        ],
        username: 'alice',
      },
    ]);

    renderWithQueries(<AdminAcquisitionStories />);

    expect(screen.getByRole('alertdialog')).toHaveTextContent('Wait a moment');
    expect(
      await screen.findByText('I met people at a hitchhiking festival.'),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: 'alice (Alice Example)' }),
    ).toHaveAttribute('href', '/admin/user/alice');
    expect(
      screen.getByRole('link', {
        name: 'Open public profile for Alice Example',
      }),
    ).toHaveAttribute('href', '/profile/alice');
    const profileImage = screen
      .getByRole('link', {
        name: 'Open public profile for Alice Example',
      })
      .querySelector('img');
    expect(profileImage).toHaveAttribute('loading', 'lazy');
    expect(profileImage).toHaveAttribute(
      'src',
      '/api/users/111111111111111111111111/avatar?size=32',
    );
    expect(screen.getByText('3')).toBeInTheDocument();
    expect(screen.getByText('Living: Fictional home')).toBeInTheDocument();
    expect(screen.getByText('From: Fictional origin')).toBeInTheDocument();
    expect(screen.getByText('Hosting: 52.370, 4.900')).toBeInTheDocument();
    expect(screen.getByRole('table').querySelector('tbody')).toHaveTextContent(
      'Visible',
    );
    expect(
      screen.getByRole('link', {
        name: 'restricted (Restricted Example)',
      }),
    ).toHaveAttribute('href', '/admin/user/restricted');
    expect(screen.getByText(/— Username identifier/)).toBeInTheDocument();
    expect(
      screen.queryByRole('link', { name: 'Analysis' }),
    ).not.toBeInTheDocument();
  });

  it('shows an empty state when no acquisition stories are returned', async () => {
    mockedAcquisitionStoriesApi.getAcquisitionStories.mockResolvedValueOnce(
      null,
    );

    renderWithQueries(<AdminAcquisitionStories />);

    expect(
      await screen.findByText('No acquisition stories found.'),
    ).toBeInTheDocument();
    expect(
      mockedAcquisitionStoriesApi.getAcquisitionStories,
    ).toHaveBeenCalledTimes(1);
  });

  it('renders stories with missing or invalid dates', async () => {
    mockedAcquisitionStoriesApi.getAcquisitionStories.mockResolvedValueOnce([
      {
        _id: '111111111111111111111111',
        acquisitionStory: 'No date story.',
        public: true,
        username: 'alice',
      },
      {
        _id: '222222222222222222222222',
        acquisitionStory: 'Invalid date story.',
        public: true,
        created: 'not-a-date',
        hostingLocation: [1],
        username: 'bob',
      },
    ]);

    renderWithQueries(<AdminAcquisitionStories />);

    expect(await screen.findByText('No date story.')).toBeInTheDocument();
    expect(screen.getByText('Invalid date story.')).toBeInTheDocument();
    expect(screen.getAllByText('—', { selector: 'time' })).toHaveLength(2);
  });

  it('puts shared languages first and emphasises shared non-English languages', async () => {
    setViewer({ roles: ['admin'], languages: ['fre', 'eng'] });
    mockedAcquisitionStoriesApi.getAcquisitionStories.mockResolvedValueOnce([
      {
        _id: '333333333333333333333333',
        username: 'casey',
        languages: ['spa', 'eng', 'ger', 'fre'],
        public: true,
      },
    ]);

    renderWithQueries(<AdminAcquisitionStories />);

    await screen.findByRole('table');
    const list = screen.getByRole('table').querySelector('tbody ul')!;
    expect(Array.from(list.children).map(item => item.textContent)).toEqual([
      'English',
      'French',
      'Spanish',
      'German',
    ]);
    expect(list.children[0].querySelector('strong')).toBeNull();
    expect(list.children[1].querySelector('strong')).toHaveTextContent(
      'French',
    );
    expect(list.children[2].querySelector('strong')).toBeNull();
    expect(list.children[3].querySelector('strong')).toBeNull();
  });

  it.each([
    ['viewer is absent', null],
    ['viewer has no language list', { roles: ['admin'] }],
    ['viewer shares no languages', { roles: ['admin'], languages: ['ger'] }],
  ] as Array<[string, ViewerFixture | null]>)(
    'renders the language column without emphasis when %s',
    async (_label, viewer) => {
      setViewer(viewer);
      mockedAcquisitionStoriesApi.getAcquisitionStories.mockResolvedValueOnce([
        {
          _id: '333333333333333333333333',
          username: 'casey',
          languages: ['fre', 'eng'],
          public: true,
        },
      ]);

      renderWithQueries(<AdminAcquisitionStories />);

      await screen.findByRole('table');
      const list = screen.getByRole('table').querySelector('tbody ul')!;
      expect(Array.from(list.children).map(item => item.textContent)).toEqual([
        'French',
        'English',
      ]);
      expect(list.querySelector('strong')).toBeNull();
    },
  );

  it.each([[[]], [undefined]] as Array<[string[] | undefined]>)(
    'shows Not specified for recipient languages %j',
    async languages => {
      mockedAcquisitionStoriesApi.getAcquisitionStories.mockResolvedValueOnce([
        {
          _id: '333333333333333333333333',
          username: 'casey',
          languages,
          public: true,
        },
      ]);

      renderWithQueries(<AdminAcquisitionStories />);

      expect(await screen.findByText('Not specified')).toBeInTheDocument();
    },
  );

  it('renders the welcomer with contact date and public links for non-admins', async () => {
    setViewer({});
    mockedAcquisitionStoriesApi.getAcquisitionStories.mockResolvedValueOnce([
      {
        _id: '333333333333333333333333',
        username: 'casey',
        public: true,
        welcomer: {
          _id: '444444444444444444444444',
          username: 'welcomer',
          displayName: 'Welcomer Example',
          created: '2026-03-04T05:06:07.000Z',
        },
      },
    ]);

    renderWithQueries(<AdminAcquisitionStories />);
    fireEvent.click(screen.getByRole('checkbox', { name: 'Unassigned only' }));

    expect(
      await screen.findByRole('link', { name: 'welcomer (Welcomer Example)' }),
    ).toHaveAttribute('href', '/profile/welcomer');
    expect(screen.getByText('2026-03-04 05:06')).toHaveAttribute(
      'dateTime',
      '2026-03-04T05:06:07.000Z',
    );
    expect(screen.getByRole('link', { name: 'casey' })).toHaveAttribute(
      'href',
      '/profile/casey',
    );
  });

  it('uses admin links and marks contacted stories with a row class', async () => {
    mockedAcquisitionStoriesApi.getAcquisitionStories.mockResolvedValueOnce([
      {
        _id: '333333333333333333333333',
        username: 'contacted',
        public: true,
        welcomer: {
          _id: '444444444444444444444444',
          username: 'welcomer',
          created: '2026-03-04T05:06:07.000Z',
        },
      },
      { _id: '555555555555555555555555', username: 'unassigned', public: true },
    ]);

    renderWithQueries(<AdminAcquisitionStories />);
    fireEvent.click(screen.getByRole('checkbox', { name: 'Unassigned only' }));

    const welcomerLink = await screen.findByRole('link', { name: 'welcomer' });
    expect(welcomerLink).toHaveAttribute('href', '/admin/user/welcomer');
    const contactedRow = welcomerLink.closest('tr');
    expect(contactedRow).toHaveClass('admin-acquisition-stories-contacted');
    expect(screen.getByText('Unassigned').closest('tr')).not.toHaveClass(
      'admin-acquisition-stories-contacted',
    );
    expect(screen.getByRole('link', { name: 'contacted' })).toHaveAttribute(
      'href',
      '/admin/user/contacted',
    );
  });

  it('renders an empty acquisition story when the field is absent', async () => {
    mockedAcquisitionStoriesApi.getAcquisitionStories.mockResolvedValueOnce([
      {
        _id: '333333333333333333333333',
        username: 'casey',
        public: true,
      },
    ]);

    renderWithQueries(<AdminAcquisitionStories />);

    expect(
      await screen.findByRole('link', { name: 'casey' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('table')).toHaveTextContent('casey');
  });

  it('shows confirmation status and resends only for unconfirmed stories', async () => {
    let resolveConfirmation: (value: { message: string }) => void = () => {};
    mockedAcquisitionStoriesApi.getAcquisitionStories.mockResolvedValueOnce([
      {
        _id: 'confirmed-id',
        username: 'confirmed-member',
        emailConfirmed: true,
      },
      {
        _id: 'unconfirmed-id',
        username: 'unconfirmed-member',
        emailConfirmed: false,
        public: false,
      },
      { _id: 'missing-id', username: 'missing-status-member' },
    ]);
    mockedAcquisitionStoriesApi.resendAcquisitionStoryConfirmation.mockReturnValueOnce(
      new Promise(resolve => {
        resolveConfirmation = resolve;
      }),
    );

    renderWithQueries(<AdminAcquisitionStories />);
    fireEvent.change(
      screen.getByRole('combobox', { name: 'Profile visibility' }),
      { target: { value: 'all' } },
    );
    await screen.findByRole('table');

    const confirmedRow = screen
      .getByRole('link', { name: 'confirmed-member' })
      .closest('tr')!;
    const unconfirmedRow = screen
      .getByRole('link', { name: 'unconfirmed-member' })
      .closest('tr')!;
    const missingRow = screen
      .getByRole('link', { name: 'missing-status-member' })
      .closest('tr')!;

    expect(within(confirmedRow).getByText('Confirmed')).toBeVisible();
    expect(
      within(confirmedRow).queryByRole('button', { name: 'Send confirmation' }),
    ).not.toBeInTheDocument();
    expect(within(unconfirmedRow).getByText('Not confirmed')).toBeVisible();
    expect(within(missingRow).getByText('Not confirmed')).toBeVisible();
    expect(
      within(missingRow).queryByRole('button', { name: 'Send confirmation' }),
    ).not.toBeInTheDocument();

    fireEvent.click(
      within(unconfirmedRow).getByRole('button', { name: 'Send confirmation' }),
    );
    const sendingButton = within(unconfirmedRow).getByRole('button', {
      name: 'Sending…',
    });
    expect(sendingButton).toBeDisabled();
    expect(
      mockedAcquisitionStoriesApi.resendAcquisitionStoryConfirmation,
    ).toHaveBeenCalledWith('unconfirmed-id');

    resolveConfirmation({ message: 'Confirmation email sent.' });
    expect(await within(unconfirmedRow).findByRole('status')).toHaveTextContent(
      'Confirmation email sent.',
    );
    expect(within(unconfirmedRow).getByText('Hidden')).toBeVisible();
    expect(
      within(unconfirmedRow).getByRole('button', {
        name: 'Send confirmation',
      }),
    ).toBeEnabled();
  });

  it('shows the server error when resending a confirmation fails', async () => {
    mockedAcquisitionStoriesApi.getAcquisitionStories.mockResolvedValueOnce([
      {
        _id: 'unconfirmed-id',
        username: 'unconfirmed-member',
        emailConfirmed: false,
      },
    ]);
    mockedAcquisitionStoriesApi.resendAcquisitionStoryConfirmation.mockRejectedValueOnce(
      { response: { data: { message: 'Could not send this confirmation.' } } },
    );

    renderWithQueries(<AdminAcquisitionStories />);
    fireEvent.change(
      screen.getByRole('combobox', { name: 'Profile visibility' }),
      { target: { value: 'hidden' } },
    );
    const row = (
      await screen.findByRole('link', { name: 'unconfirmed-member' })
    ).closest('tr')!;
    fireEvent.click(
      within(row).getByRole('button', { name: 'Send confirmation' }),
    );

    expect(await within(row).findByRole('alert')).toHaveTextContent(
      'Could not send this confirmation.',
    );
    expect(
      within(row).getByRole('button', { name: 'Send confirmation' }),
    ).toBeEnabled();
  });

  it('uses a fallback message for empty success and network error responses', async () => {
    mockedAcquisitionStoriesApi.getAcquisitionStories.mockResolvedValueOnce([
      {
        _id: 'empty-message-id',
        username: 'empty-message-member',
        emailConfirmed: false,
      },
      {
        _id: 'network-error-id',
        username: 'network-error-member',
        emailConfirmed: false,
      },
    ]);
    mockedAcquisitionStoriesApi.resendAcquisitionStoryConfirmation
      .mockResolvedValueOnce({ message: '' })
      .mockRejectedValueOnce(new Error('network failure'));

    renderWithQueries(<AdminAcquisitionStories />);
    fireEvent.change(
      screen.getByRole('combobox', { name: 'Profile visibility' }),
      { target: { value: 'hidden' } },
    );
    const successRow = (
      await screen.findByRole('link', { name: 'empty-message-member' })
    ).closest('tr')!;
    const errorRow = screen
      .getByRole('link', { name: 'network-error-member' })
      .closest('tr')!;

    fireEvent.click(
      within(successRow).getByRole('button', { name: 'Send confirmation' }),
    );
    expect(await within(successRow).findByRole('status')).toHaveTextContent(
      'Confirmation email sent.',
    );

    fireEvent.click(
      within(errorRow).getByRole('button', { name: 'Send confirmation' }),
    );
    expect(await within(errorRow).findByRole('alert')).toHaveTextContent(
      'Could not send confirmation email.',
    );
  });

  it('sorts stories by every table column', async () => {
    mockedAcquisitionStoriesApi.getAcquisitionStories.mockResolvedValueOnce([
      {
        _id: '111111111111111111111111',
        acquisitionStory: 'Zebra recommendation',
        circleCount: 2,
        created: '2026-01-01T00:00:00.000Z',
        displayName: 'Alice Example',
        public: true,
        username: 'alice',
      },
      {
        _id: '222222222222222222222222',
        circleCount: 0,
        created: '2026-02-01T00:00:00.000Z',
        displayName: 'Bob Example',
        public: true,
        restrictionStatuses: ['shadowban'],
        username: 'bob',
      },
    ]);

    renderWithQueries(<AdminAcquisitionStories />);
    fireEvent.change(
      screen.getByRole('combobox', { name: 'Profile visibility' }),
      { target: { value: 'all' } },
    );
    await screen.findByText('Zebra recommendation');

    const storyOrder = () =>
      Array.from(document.querySelectorAll('tbody tr')).map(row =>
        (row.textContent || '').includes('Zebra recommendation')
          ? 'alice'
          : 'bob',
      );

    expect(storyOrder()).toEqual(['bob', 'alice']);
    expect(screen.getByText('Date ▼').closest('th')).toHaveAttribute(
      'aria-sort',
      'descending',
    );

    fireEvent.click(screen.getByRole('button', { name: 'Date ▼' }));
    expect(storyOrder()).toEqual(['alice', 'bob']);
    fireEvent.click(screen.getByRole('button', { name: 'Date ▲' }));
    expect(storyOrder()).toEqual(['bob', 'alice']);

    fireEvent.click(screen.getByRole('button', { name: 'Member' }));
    expect(storyOrder()).toEqual(['alice', 'bob']);

    fireEvent.click(screen.getByRole('button', { name: 'Circles' }));
    expect(storyOrder()).toEqual(['bob', 'alice']);
    fireEvent.click(screen.getByRole('button', { name: 'Circles ▲' }));
    expect(storyOrder()).toEqual(['alice', 'bob']);

    fireEvent.click(screen.getByRole('button', { name: 'Story' }));
    expect(storyOrder()).toEqual(['bob', 'alice']);

    fireEvent.click(screen.getByRole('button', { name: 'Profile visible' }));
    expect(storyOrder()).toEqual(['bob', 'alice']);
    fireEvent.click(screen.getByRole('button', { name: 'Profile visible ▲' }));
    expect(storyOrder()).toEqual(['alice', 'bob']);
  });

  it('sorts by welcomer assignment in both directions', async () => {
    mockedAcquisitionStoriesApi.getAcquisitionStories.mockResolvedValueOnce([
      {
        _id: '111111111111111111111111',
        username: 'contacted',
        public: true,
        welcomer: {
          _id: '333333333333333333333333',
          username: 'welcome-team',
          created: '2026-01-01T00:00:00.000Z',
        },
      },
      { _id: '222222222222222222222222', username: 'unassigned', public: true },
    ]);

    renderWithQueries(<AdminAcquisitionStories />);
    fireEvent.click(screen.getByRole('checkbox', { name: 'Unassigned only' }));
    await screen.findByText('Unassigned');

    const memberOrder = () =>
      Array.from(document.querySelectorAll('tbody tr')).map(row =>
        (row.textContent || '').includes('contacted')
          ? 'contacted'
          : 'unassigned',
      );

    fireEvent.click(screen.getByRole('button', { name: 'Greeter' }));
    expect(memberOrder()).toEqual(['unassigned', 'contacted']);
    fireEvent.click(screen.getByRole('button', { name: 'Greeter ▲' }));
    expect(memberOrder()).toEqual(['contacted', 'unassigned']);
  });

  it('explains its compact sortable and static column headings', async () => {
    mockedAcquisitionStoriesApi.getAcquisitionStories.mockResolvedValueOnce([
      {
        _id: '111111111111111111111111',
        acquisitionStory: 'A friend recommended it',
        public: false,
        username: 'alice',
      },
    ]);

    renderWithQueries(<AdminAcquisitionStories />);
    fireEvent.change(
      screen.getByRole('combobox', { name: 'Profile visibility' }),
      { target: { value: 'hidden' } },
    );
    await screen.findByText('A friend recommended it');

    const dateHeading = screen.getByRole('button', { name: 'Date ▼' });
    fireEvent.focus(dateHeading);
    expect(await screen.findByRole('tooltip')).toHaveTextContent(
      'Date the member signed up',
    );
    fireEvent.blur(dateHeading);

    await hoverTooltip(
      screen.getByLabelText(
        'Restricted matches: Suspended or shadowbanned accounts with a matching username or email identifier',
      ),
      'Suspended or shadowbanned accounts with a matching username or email identifier',
    );
    expect(screen.getByRole('table').querySelector('tbody')).toHaveTextContent(
      'Hidden',
    );
  });
});
