import { profileExperiences } from '@/modules/experiences/client/profile-experiences';
import { memberCircles } from '@/modules/tribes/client/member-circles';
import React from 'react';
import { profileContacts } from '@/modules/contacts/client/profile-contacts';
import { readOutreachSource } from '@trustroots/analytics/client';
import { act, fireEvent, screen, waitFor } from '@testing-library/react';

import '@/config/client/i18n';
import { renderWithProviders } from '@/testutils/client/render.testutil';
import MemberProfilePage from '@/modules/users/client/components/ProfilePage.component';
import * as usersApi from '@/modules/users/client/api/users.api';
import * as contactsApi from '@/modules/contacts/client/api/contacts.api';
import * as experiencesApi from '@/modules/experiences/client/api/experiences.api';
import * as profileRoutes from '@/modules/users/client/utils/profile-routes';
import type { ContactRecord } from '@/modules/contacts/client/types';
import type { UserProfile, UserSummary } from '@/modules/users/client/types';
import { resolveMalformed } from '@/testutils/client/malformed-fixtures';
import { fakeAnalytics } from '@/testutils/client/analytics.testutil';

const analytics = fakeAnalytics();

vi.mock('@tanstack/react-router', async () =>
  (
    await import('@/testutils/client/router-location.testutil')
  ).mockRouterModule(),
);
vi.mock('@/modules/users/client/api/users.api');
vi.mock('@/modules/contacts/client/api/contacts.api');
vi.mock('@/modules/experiences/client/api/experiences.api');
const fetchProfile = vi.mocked(usersApi.fetch);
const getContact = vi.mocked(contactsApi.getByUserId);
const listContacts = vi.mocked(contactsApi.list);
vi.mock(
  '@/modules/users/client/components/TopNavigationSmall.component',
  () => ({
    __esModule: true,
    default: () => <nav data-testid="top-nav" />,
  }),
);
vi.mock(
  '@/modules/users/client/components/BottomNavigationSmall.component',
  () => ({
    __esModule: true,
    default: () => <nav data-testid="bottom-nav" />,
  }),
);
vi.mock('@/modules/users/client/components/ProfileOverview.component', () => ({
  __esModule: true,
  default: ({
    profile,
    avatarModal: [open, setOpen],
  }: {
    profile: UserProfile;
    avatarModal: [boolean, (open: boolean) => void];
  }) => (
    <div>
      {profile.displayName}
      <button type="button" onClick={() => setOpen(!open)}>
        {open ? 'Close photo' : 'Open photo'}
      </button>
    </div>
  ),
}));
vi.mock(
  '@/modules/users/client/components/ProfileTabs.component',
  async importOriginal => ({
    ...(await importOriginal<
      typeof import('@/modules/users/client/components/ProfileTabs.component')
    >()),
    __esModule: true,
    default: () => <div data-testid="profile-tabs" />,
  }),
);
vi.mock('@/modules/users/client/components/AboutMe.component', () => ({
  __esModule: true,
  default: ({ profile }: { profile: UserProfile }) => (
    <div>About {profile.displayName}</div>
  ),
}));
function ProfileOffers() {
  return <div>Offers panel</div>;
}

function ProfilePage(
  props: Omit<
    React.ComponentProps<typeof MemberProfilePage>,
    'ProfileOffers' | 'contactFeatures' | 'experiences'
  >,
) {
  return (
    <MemberProfilePage
      {...props}
      ProfileOffers={ProfileOffers}
      contactFeatures={profileContacts}
      experiences={profileExperiences}
    />
  );
}
vi.mock(
  '@/modules/contacts/client/components/ContactsCommon.component',
  () => ({
    __esModule: true,
    default: () => <div>Contacts in common</div>,
  }),
);
vi.mock('@/modules/users/client/components/MembershipsList.component', () => ({
  __esModule: true,
  default: () => <div>Memberships list</div>,
}));
vi.mock('@/modules/users/client/components/TribesInCommon.component', () => ({
  __esModule: true,
  default: () => <div>Tribes in common</div>,
}));
vi.mock('@/modules/core/client/components/ReportMember.component', () => ({
  __esModule: true,
  default: () => <button type="button">Report</button>,
}));
vi.mock('@/modules/users/client/components/BlockMember.component', () => ({
  __esModule: true,
  default: () => <button type="button">Block</button>,
}));
vi.mock('@/modules/contacts/client/components/RemoveContactContainer', () => ({
  __esModule: true,
  default: ({
    onCancel,
    onSuccess,
    show,
  }: {
    onCancel: () => void;
    onSuccess: () => void;
    show: boolean;
  }) =>
    show ? (
      <div>
        <button type="button" onClick={onCancel}>
          Cancel removal
        </button>
        <button type="button" onClick={onSuccess}>
          Confirm removal
        </button>
      </div>
    ) : null,
}));
vi.mock('@/modules/users/client/components/AvatarNameMobile.component', () => ({
  __esModule: true,
  default: ({ profile }: { profile: UserProfile }) => (
    <div>Mobile {profile.displayName}</div>
  ),
}));
vi.mock('@/modules/contacts/client/components/ContactList.component', () => ({
  __esModule: true,
  default: ({
    loadFailed,
    onContactRemoved,
    onRetry,
  }: {
    loadFailed: boolean;
    onContactRemoved: (contact: ContactRecord) => void;
    onRetry: () => void;
  }) => (
    <div>
      {loadFailed ? (
        <>
          Contact list unavailable
          <button type="button" onClick={onRetry}>
            Retry contact list
          </button>
        </>
      ) : (
        'Contact list'
      )}
      <button
        type="button"
        onClick={() => onContactRemoved({ _id: 'contact-1' })}
      >
        Remove from list
      </button>
    </div>
  ),
}));
vi.mock('@/modules/users/client/components/ProfileTribesTab.component', () => ({
  __esModule: true,
  default: ({
    onMembershipUpdated,
  }: {
    onMembershipUpdated?: (data: { user?: UserProfile } | null) => void;
  }) => (
    <div>
      Tribes tab content
      <button
        type="button"
        onClick={() =>
          onMembershipUpdated?.({
            user: {
              _id: 'updated-user',
              username: 'updated',
              displayName: 'Updated User',
            },
          })
        }
      >
        Update membership
      </button>
      <button type="button" onClick={() => onMembershipUpdated?.({})}>
        Ignore membership update
      </button>
    </div>
  ),
}));
vi.mock(
  '@/modules/experiences/client/components/ListExperiences.component',
  () => ({
    __esModule: true,
    default: () => <div>Experiences list</div>,
  }),
);
vi.mock(
  '@/modules/experiences/client/components/CreateExperience.component',
  () => ({
    __esModule: true,
    default: () => <div>New experience form</div>,
  }),
);
vi.mock(
  '@/modules/users/client/components/BlockedMemberBanner.component',
  () => ({
    __esModule: true,
    default: ({ username }: { username?: string }) => (
      <div>Blocked banner for {username}</div>
    ),
  }),
);

const authUser: UserProfile = {
  _id: 'user-1',
  username: 'ada',
  displayName: 'Ada Example',
  public: true,
  blocked: [],
  memberIds: ['tribe-1'],
};

const profile: UserProfile = {
  _id: 'user-2',
  username: 'bob',
  displayName: 'Bob Example',
  tagline: 'Traveller',
  member: [
    {
      tribe: { _id: 'tribe-1', slug: 'cyclists', label: 'Cyclists', count: 1 },
    },
  ],
};
const embeddedAuthUser: UserSummary = {
  _id: authUser._id,
  username: 'ada',
  displayName: 'Ada Example',
};
const embeddedProfileUser: UserSummary = {
  _id: profile._id,
  username: 'bob',
  displayName: 'Bob Example',
};
const originalInnerWidth = window.innerWidth;

function renderPage(
  user: UserProfile = authUser,
  path = '/profile/bob',
  settings: NonNullable<Window['settings']> = {
    profileMinimumLength: 140,
    referencesEnabled: false,
  },
  options: { embedded?: boolean; profileUsername?: string } = {},
) {
  window.history.pushState({}, '', path);

  return renderWithProviders(
    <ProfilePage
      circles={memberCircles}
      embedded={options.embedded}
      profileUsername={options.profileUsername}
      user={user}
    />,
    { analyticsTracker: analytics.tracker, bootstrapData: { settings, user } },
  );
}

describe('ProfilePage', () => {
  it('refreshes the viewer’s Experience when returning from the form without a reload', async () => {
    fetchProfile.mockRejectedValue({ response: { status: 404 } });
    const recipient = {
      _id: profile._id,
      username: profile.username,
      displayName: profile.displayName!,
    };
    vi.mocked(experiencesApi.readReplyRecipient).mockResolvedValueOnce(
      recipient,
    );
    renderPage(authUser, '/profile/bob/experiences/new', {
      referencesEnabled: true,
    });
    expect(await screen.findByText('New experience form')).toBeVisible();

    vi.mocked(experiencesApi.readReplyRecipient).mockResolvedValueOnce({
      ...recipient,
      ownExperience: {
        _id: 'experience-1',
        created: '2024-01-01T00:00:00.000Z',
        public: false,
        userFrom: authUser._id,
        userTo: profile._id,
        response: null,
        feedbackPublic: 'My newly saved experience',
      },
    });
    window.history.pushState({}, '', '/profile/bob/experiences');
    fireEvent.popState(window);

    expect(await screen.findByText('My newly saved experience')).toBeVisible();
    expect(
      screen.queryByRole('link', { name: 'Share your experience' }),
    ).not.toBeInTheDocument();
  });

  it('offers sharing and reporting on a blocked profile without an Experience', async () => {
    fetchProfile.mockRejectedValueOnce({ response: { status: 404 } });
    vi.mocked(experiencesApi.readReplyRecipient).mockResolvedValueOnce({
      _id: profile._id,
      username: profile.username,
      displayName: profile.displayName!,
    });
    renderPage(authUser, '/profile/bob', { referencesEnabled: true });
    expect(
      await screen.findByRole('link', { name: 'Share your experience' }),
    ).toHaveAttribute('href', '/profile/bob/experiences/new');
    expect(screen.getByRole('button', { name: 'Report' })).toBeVisible();
    expect(getContact).not.toHaveBeenCalled();
  });

  it('shows only the viewer’s Experience and the report action on a blocked profile', async () => {
    fetchProfile.mockRejectedValueOnce({ response: { status: 404 } });
    vi.mocked(experiencesApi.readReplyRecipient).mockResolvedValueOnce({
      _id: profile._id,
      username: profile.username,
      displayName: profile.displayName!,
      ownExperience: {
        _id: 'experience-1',
        created: '2024-01-01T00:00:00.000Z',
        public: true,
        userFrom: authUser._id,
        userTo: profile._id,
        response: null,
        feedbackPublic: 'My own experience',
      },
    });
    renderPage(authUser, '/profile/bob', { referencesEnabled: true });
    expect(await screen.findByText('My own experience')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Report' })).toBeVisible();
    expect(screen.queryByText('About Bob Example')).not.toBeInTheDocument();
    expect(getContact).not.toHaveBeenCalled();
    expect(listContacts).not.toHaveBeenCalled();
  });

  it('allows an Experience reply without loading a blocked profile or contacts', async () => {
    fetchProfile.mockRejectedValueOnce({ response: { status: 404 } });
    vi.mocked(experiencesApi.readReplyRecipient).mockResolvedValueOnce({
      _id: profile._id,
      username: profile.username,
      displayName: profile.displayName,
    });
    renderPage(authUser, '/profile/bob/experiences/new', {
      referencesEnabled: true,
    });
    expect(await screen.findByText('New experience form')).toBeVisible();
    expect(experiencesApi.readReplyRecipient).toHaveBeenCalledWith('bob');
    expect(getContact).not.toHaveBeenCalled();
    expect(listContacts).not.toHaveBeenCalled();
    expect(screen.queryByTestId('profile-tabs')).not.toBeInTheDocument();
    expect(screen.queryByText('Send a message')).not.toBeInTheDocument();
    window.history.pushState({}, '', '/profile/bob');
    fireEvent.popState(window);
    await waitFor(() =>
      expect(screen.queryByText('New experience form')).not.toBeInTheDocument(),
    );
  });

  it('keeps an unavailable reply recipient unavailable', async () => {
    fetchProfile.mockRejectedValueOnce({ response: { status: 404 } });
    vi.mocked(experiencesApi.readReplyRecipient).mockRejectedValueOnce(
      new Error('unavailable'),
    );
    renderPage(authUser, '/profile/bob/experiences/new', {
      referencesEnabled: true,
    });
    await waitFor(() =>
      expect(experiencesApi.readReplyRecipient).toHaveBeenCalled(),
    );
    await waitFor(() =>
      expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument(),
    );
    expect(screen.queryByText('New experience form')).not.toBeInTheDocument();
  });

  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(window, 'scrollBy').mockImplementation(() => {});
    fetchProfile.mockResolvedValue(profile);
    getContact.mockResolvedValue(null);
    listContacts.mockResolvedValue([]);
    vi.mocked(experiencesApi.readMine).mockResolvedValue(null);
  });

  afterEach(() => {
    window.history.pushState({}, '', '/');
    Object.defineProperty(window, 'innerWidth', {
      configurable: true,
      value: originalInnerWidth,
    });
    vi.restoreAllMocks();
  });

  it('loads another member profile and renders about content', async () => {
    renderPage();

    expect(await screen.findByText('About Bob Example')).toBeVisible();
    expect(screen.getByText('Offers panel')).toBeVisible();
    expect(screen.getByTestId('profile-tabs')).toBeInTheDocument();
    expect(usersApi.fetch).toHaveBeenCalledWith('bob');
    expect(analytics.track).toHaveBeenCalledTimes(1);
    expect(analytics.track).toHaveBeenCalledWith('profile_viewed', {
      own: 'no',
    });
  });

  it('replaces the mobile profile URL without adding a history entry', async () => {
    Object.defineProperty(window, 'innerWidth', {
      configurable: true,
      value: 390,
    });
    const replace = vi.spyOn(window.history, 'replaceState');
    renderPage(authUser, '/profile/bob');
    await waitFor(() =>
      expect(window.location.pathname).toBe('/profile/bob/overview'),
    );
    expect(replace).toHaveBeenCalled();
    expect(await screen.findByText('Mobile Bob Example')).toBeVisible();
    expect(screen.getByText('About Bob Example')).toBeVisible();
    expect(screen.getAllByText('Offers panel')).toHaveLength(1);
    expect(screen.queryByText('Contact list')).not.toBeInTheDocument();
  });

  it('opens the mobile Experiences count in the same profile, even at zero', async () => {
    Object.defineProperty(window, 'innerWidth', {
      configurable: true,
      value: 390,
    });
    vi.mocked(experiencesApi.getCount).mockResolvedValue({ count: 0 });
    renderPage(authUser, '/profile/bob/overview', { referencesEnabled: true });
    const overview = await screen.findByText('Mobile Bob Example');
    const before = window.history.length;
    fireEvent.click(screen.getByRole('link', { name: '0 experiences' }));
    expect(window.location.pathname).toBe('/profile/bob/experiences');
    expect(window.history.length).toBe(before);
    expect(overview).toBeVisible();
    expect(screen.getByText('Experiences list')).toBeVisible();
    expect(screen.getByText('Offers panel')).toBeVisible();
    expect(fetchProfile).toHaveBeenCalledTimes(1);
  });

  it('keeps the photo open when switching to the mobile overview and allows closing it', async () => {
    vi.mocked(experiencesApi.getCount).mockResolvedValue({
      count: 2,
      hasPending: false,
    });
    renderPage(authUser, '/profile/bob', { referencesEnabled: true });
    fireEvent.click(await screen.findByText('Open photo'));
    Object.defineProperty(window, 'innerWidth', {
      configurable: true,
      value: 390,
    });
    window.history.pushState({}, '', '/profile/bob/overview');
    fireEvent.popState(window);
    expect(await screen.findByText('Mobile Bob Example')).toBeVisible();
    expect(screen.getByRole('link', { name: /experiences/i })).toHaveAttribute(
      'href',
      '/profile/bob/experiences',
    );
    fireEvent.click(screen.getByText('Close photo'));
    expect(screen.getByText('Open photo')).toBeVisible();
  });

  it('shows the overview while the desktop redirect is pending', async () => {
    vi.spyOn(profileRoutes, 'getMobileProfileRedirect').mockReturnValue(null);
    renderPage(authUser, '/profile/bob/overview');
    expect(await screen.findByText('Mobile Bob Example')).toBeVisible();
    expect(screen.queryByText('About Bob Example')).not.toBeInTheDocument();
  });

  it('renders an embedded profile for its explicit subject without page navigation', async () => {
    fetchProfile.mockResolvedValue({ ...profile, username: 'alice' });
    const mobileRedirect = vi.spyOn(profileRoutes, 'getMobileProfileRedirect');
    Object.defineProperty(window, 'innerWidth', {
      configurable: true,
      value: 390,
    });
    renderPage(
      authUser,
      '/admin/user/alice',
      { profileMinimumLength: 140, referencesEnabled: false },
      { embedded: true, profileUsername: 'alice' },
    );

    expect(await screen.findByText('About Bob Example')).toBeVisible();
    expect(usersApi.fetch).toHaveBeenCalledWith('alice');
    expect(mobileRedirect).not.toHaveBeenCalled();
    expect(screen.queryByTestId('top-nav')).not.toBeInTheDocument();
    expect(screen.queryByTestId('bottom-nav')).not.toBeInTheDocument();
  });

  it.each([
    ['admin', true],
    ['welcome-team', false],
    ['user', false],
  ])(
    'shows the desktop Admin action only for an admin viewer (%s)',
    async (role, visible) => {
      renderPage({ ...authUser, roles: [role] });
      await screen.findByText('About Bob Example');
      const link = screen.queryByRole('link', { name: 'Admin' });
      if (visible) {
        expect(link).toHaveAttribute('href', '/admin/user/bob');
      } else {
        expect(link).not.toBeInTheDocument();
      }
    },
  );

  it('shows an Admin action on an administrator’s own profile without member actions', async () => {
    renderPage({ ...authUser, _id: profile._id, roles: ['admin'] });
    expect(await screen.findByRole('link', { name: 'Admin' })).toHaveAttribute(
      'href',
      '/admin/user/bob',
    );
    expect(
      screen.queryByRole('link', { name: 'Send a message' }),
    ).not.toBeInTheDocument();
  });

  it('opens desktop Hosting directly and returns to About without reloading the profile', async () => {
    renderPage(authUser, '/profile/bob/accommodation');
    expect(await screen.findByText('Offers panel')).toBeVisible();
    expect(window.location.pathname).toBe('/profile/bob/accommodation');
    expect(screen.getByText('About Bob Example')).toBeVisible();

    window.history.pushState({}, '', '/profile/bob');
    fireEvent.popState(window);
    expect(screen.getByText('About Bob Example')).toBeVisible();
    expect(screen.getAllByText('Offers panel')).toHaveLength(1);
    expect(usersApi.fetch).toHaveBeenCalledTimes(1);
  });

  it('opens Hosting from the name without adding history', async () => {
    window.history.pushState({}, '', '/profile/bob');
    const historyLength = window.history.length;
    renderWithProviders(
      <ProfilePage
        circles={memberCircles}
        user={authUser}
        HostingLink={({ onClick }) => (
          <a href="/profile/bob/accommodation" onClick={onClick}>
            Can host
          </a>
        )}
      />,
      {
        analyticsTracker: analytics.tracker,
        bootstrapData: { settings: {}, user: authUser },
      },
    );
    const link = await screen.findByRole('link', { name: 'Can host' });
    fireEvent.click(link);
    expect(window.location.pathname).toBe('/profile/bob/accommodation');
    expect(window.history.length).toBe(historyLength);
    expect(screen.getAllByText('Offers panel')).toHaveLength(1);
    expect(fetchProfile).toHaveBeenCalledTimes(1);
  });

  it('changes tabs without reloading the profile', async () => {
    renderPage(authUser, '/profile/bob');
    expect(await screen.findByText('About Bob Example')).toBeVisible();

    act(() => {
      window.history.pushState({}, '', '/profile/bob/contacts');
      fireEvent.popState(window);
    });

    expect(screen.getByText('Contact list')).toBeVisible();
    expect(screen.getByText('About Bob Example')).toBeVisible();
    expect(screen.getAllByText('Offers panel')).toHaveLength(1);
    expect(screen.queryByText('Wait a moment…')).not.toBeInTheDocument();
    expect(usersApi.fetch).toHaveBeenCalledTimes(1);
  });

  it('handles viewers without a blocked-member list', async () => {
    renderPage({ ...authUser, blocked: undefined });

    expect(await screen.findByText('About Bob Example')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Block' })).toBeVisible();
  });

  it('shows add contact action when no contact exists', async () => {
    renderPage();

    expect(
      await screen.findByRole('link', { name: 'Add contact' }),
    ).toHaveAttribute('href', '/contact-add/user-2');
  });

  it('remembers the profile as where reaching out started', async () => {
    const preventNavigation = (event: Event) => event.preventDefault();
    document.addEventListener('click', preventNavigation);
    try {
      renderPage();

      fireEvent.click(await screen.findByRole('link', { name: 'Add contact' }));
      expect(readOutreachSource('bob')).toBe('profile');
      window.sessionStorage.clear();

      fireEvent.click(screen.getByRole('link', { name: 'Send a message' }));
      expect(readOutreachSource('bob')).toBe('profile');
    } finally {
      document.removeEventListener('click', preventNavigation);
      window.sessionStorage.clear();
    }
  });

  it('counts a profile view once when the experience form opens and closes', async () => {
    renderPage(authUser, '/profile/bob', { referencesEnabled: true });
    expect(await screen.findByText('About Bob Example')).toBeVisible();

    window.history.pushState({}, '', '/profile/bob/experiences/new');
    fireEvent.popState(window);
    expect(await screen.findByText('New experience form')).toBeVisible();
    expect(usersApi.fetch).toHaveBeenCalledTimes(1);
    window.history.pushState({}, '', '/profile/bob');
    fireEvent.popState(window);
    await waitFor(() => expect(usersApi.fetch).toHaveBeenCalledTimes(2));

    expect(
      analytics.track.mock.calls.filter(([name]) => name === 'profile_viewed'),
    ).toEqual([['profile_viewed', { own: 'no' }]]);
  });

  it('refreshes the normal profile action after leaving the Experience form', async () => {
    renderPage(authUser, '/profile/bob', {
      referencesEnabled: true,
    });
    expect(
      await screen.findByRole('link', { name: 'Share your experience' }),
    ).toHaveAttribute('href', '/profile/bob/experiences/new');
    window.history.pushState({}, '', '/profile/bob/experiences/new');
    fireEvent.popState(window);
    expect(await screen.findByText('New experience form')).toBeVisible();
    expect(experiencesApi.readMine).toHaveBeenCalledTimes(1);

    vi.mocked(experiencesApi.readMine).mockResolvedValue({
      _id: 'experience-1',
      created: '2024-01-01T00:00:00.000Z',
      public: false,
      userFrom: { _id: authUser._id, username: authUser.username },
      userTo: profile._id,
      response: null,
    });
    window.history.pushState({}, '', '/profile/bob');
    fireEvent.popState(window);

    expect(
      await screen.findByRole('link', { name: 'View your experience' }),
    ).toHaveAttribute('href', '/profile/bob/experiences#experience-1');
    expect(
      screen.queryByRole('link', { name: 'Share your experience' }),
    ).not.toBeInTheDocument();
  });

  it('still offers sharing when only the other member has written an Experience', async () => {
    vi.mocked(experiencesApi.readMine).mockResolvedValue({
      _id: 'received-experience',
      created: '2024-01-01T00:00:00.000Z',
      public: false,
      userFrom: profile._id,
      userTo: authUser._id,
      response: null,
    });
    renderPage(authUser, '/profile/bob', { referencesEnabled: true });
    expect(
      await screen.findByRole('link', { name: 'Share your experience' }),
    ).toHaveAttribute('href', '/profile/bob/experiences/new');
  });

  it('shows remove contact for an existing confirmed contact', async () => {
    getContact.mockResolvedValue({
      _id: 'contact-1',
      confirmed: true,
      created: '2024-01-01T00:00:00.000Z',
      userFrom: authUser._id,
      userTo: profile._id,
    });
    renderPage();

    const removeContact = await screen.findByRole('button', {
      name: 'Remove contact',
    });
    expect(removeContact).toBeVisible();
    act(() => removeContact.focus());
    expect(await screen.findByRole('tooltip')).toHaveTextContent(
      'Contacts since January 1, 2024',
    );
  });

  it('shows incoming contact request actions', async () => {
    getContact.mockResolvedValue({
      _id: 'contact-1',
      confirmed: false,
      created: '2024-01-01T00:00:00.000Z',
      userFrom: profile._id,
      userTo: authUser._id,
    });
    renderPage();

    expect(await screen.findByText(/sent you a contact request/)).toBeVisible();
    expect(
      screen.getByRole('link', { name: 'Confirm Request' }),
    ).toHaveAttribute('href', '/contact-confirm/contact-1');
  });

  it('renders contact tooltips when the creation timestamp is absent', async () => {
    getContact.mockResolvedValue({
      _id: 'contact-1',
      confirmed: true,
      userFrom: authUser._id,
      userTo: profile._id,
    });
    renderPage();

    const confirmedContact = await screen.findByRole('button', {
      name: 'Remove contact',
    });
    act(() => confirmedContact.focus());
    expect(await screen.findByRole('tooltip')).toHaveTextContent(
      /Contacts since/,
    );
  });

  it('renders incoming contact tooltips when the creation timestamp is absent', async () => {
    getContact.mockResolvedValue({
      _id: 'contact-1',
      confirmed: false,
      userFrom: profile._id,
      userTo: authUser._id,
    });
    renderPage();

    expect(await screen.findByText(/sent you a contact request/)).toBeVisible();
    const deleteRequest = await screen.findByRole('button', {
      name: 'Delete contact request',
    });
    act(() => deleteRequest.focus());
    expect(await screen.findByRole('tooltip')).toHaveTextContent(
      /Request sent/,
    );
  });

  it('opens the remove contact modal and clears contact state on success', async () => {
    getContact.mockResolvedValue({
      _id: 'contact-1',
      confirmed: true,
      created: '2024-01-01T00:00:00.000Z',
      userFrom: authUser._id,
      userTo: profile._id,
    });
    renderPage();

    fireEvent.click(
      await screen.findByRole('button', { name: 'Remove contact' }),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Confirm removal' }));

    await waitFor(() => {
      expect(
        screen.queryByRole('button', { name: 'Remove contact' }),
      ).not.toBeInTheDocument();
    });
  });

  it('shows user does not exist for missing profiles', async () => {
    // The missing-profile regression exercises an invalid API payload.
    fetchProfile.mockResolvedValue({} as UserProfile);
    renderPage();

    expect(
      await screen.findByText(
        'The person you are looking for is not available.',
      ),
    ).toBeVisible();
  });

  it('shows email confirmation notice on own unconfirmed profile', async () => {
    fetchProfile.mockResolvedValue({
      ...profile,
      _id: authUser._id,
      username: 'ada',
    });
    listContacts.mockResolvedValue([]);
    renderPage({ ...authUser, public: false }, '/profile/ada');

    expect(await screen.findByText(/confirm your email/)).toBeVisible();
  });

  it('renders overview, accommodation, contacts, tribes, and experience tabs', async () => {
    Object.defineProperty(window, 'innerWidth', {
      configurable: true,
      value: 390,
    });
    renderPage(authUser, '/profile/bob/overview');
    expect(await screen.findByText('Mobile Bob Example')).toBeVisible();

    window.history.pushState({}, '', '/profile/bob/accommodation');
    renderPage(authUser, '/profile/bob/accommodation');
    expect(await screen.findByText('Offers panel')).toBeVisible();

    window.history.pushState({}, '', '/profile/bob/contacts');
    renderPage(authUser, '/profile/bob/contacts');
    expect(await screen.findByText('Contact list')).toBeVisible();

    window.history.pushState({}, '', '/profile/bob/tribes');
    renderPage(authUser, '/profile/bob/tribes');
    expect(await screen.findByText('Tribes tab content')).toBeVisible();
  });

  it('loads experiences on approach and keeps them mounted', async () => {
    let approach!: (visible: boolean) => void;
    const disconnect = vi.fn();
    class Observer {
      constructor(callback: (entries: { isIntersecting: boolean }[]) => void) {
        approach = visible => callback([{ isIntersecting: visible }]);
      }
      observe = vi.fn();
      disconnect = disconnect;
    }
    vi.stubGlobal('IntersectionObserver', Observer);
    try {
      renderPage(authUser, '/profile/bob', { referencesEnabled: true });
      expect(await screen.findByText('About Bob Example')).toBeVisible();
      expect(screen.queryByText('Experiences list')).toBeNull();
      act(() => approach(false));
      expect(screen.queryByText('Experiences list')).toBeNull();
      act(() => approach(true));
      const list = await screen.findByText('Experiences list');
      expect(disconnect).toHaveBeenCalled();
      window.history.pushState({}, '', '/profile/bob/accommodation');
      fireEvent.popState(window);
      expect(screen.getByText('Experiences list')).toBe(list);
      expect(fetchProfile).toHaveBeenCalledTimes(1);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('opens a direct Experiences link before scrolling', async () => {
    class Observer {
      observe = vi.fn();
      disconnect = vi.fn();
    }
    vi.stubGlobal('IntersectionObserver', Observer);
    try {
      renderPage(authUser, '/profile/bob', { referencesEnabled: true });
      await screen.findByText('About Bob Example');
      expect(screen.queryByText('Experiences list')).toBeNull();
      window.history.pushState({}, '', '/profile/bob/experiences');
      fireEvent.popState(window);
      expect(await screen.findByText('Experiences list')).toBeVisible();
      window.history.pushState({}, '', '/profile/bob');
      fireEvent.popState(window);
      expect(screen.getByText('Experiences list')).toBeVisible();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('renders experience tabs when references are enabled', async () => {
    window.history.pushState({}, '', '/profile/bob/experiences');
    renderWithProviders(
      <ProfilePage circles={memberCircles} user={authUser} />,
      {
        analyticsTracker: analytics.tracker,
        bootstrapData: {
          settings: { profileMinimumLength: 140, referencesEnabled: true },
          user: authUser,
        },
      },
    );
    expect(await screen.findByText('Experiences list')).toBeVisible();

    window.history.pushState({}, '', '/profile/bob/experiences/new');
    renderWithProviders(
      <ProfilePage circles={memberCircles} user={authUser} />,
      {
        analyticsTracker: analytics.tracker,
        bootstrapData: {
          settings: { profileMinimumLength: 140, referencesEnabled: true },
          user: authUser,
        },
      },
    );
    expect(await screen.findByText('New experience form')).toBeVisible();
  });

  it('loads the private authored list only for the profile owner', async () => {
    fetchProfile.mockResolvedValueOnce(authUser);
    vi.mocked(experiencesApi.read).mockResolvedValueOnce([]);
    renderPage(authUser, `/profile/${authUser.username}/experiences`, {
      referencesEnabled: true,
    });
    expect(await screen.findByText('Experiences list')).toBeVisible();
    await waitFor(() =>
      expect(experiencesApi.read).toHaveBeenCalledWith({
        userTo: authUser._id,
        view: 'pending-authored',
      }),
    );
  });

  it('shows contacts in common and tribes in common on the about tab', async () => {
    listContacts.mockResolvedValue([
      {
        _id: 'shared-1',
        confirmed: true,
        created: '2024-01-01T00:00:00.000Z',
        user: profile,
      },
    ]);
    renderPage();

    expect(await screen.findByText('Contacts in common')).toBeVisible();
    expect(screen.getByText('Tribes in common')).toBeVisible();
    expect(screen.getByText('Memberships list')).toBeVisible();
  });

  it('normalises contact records with embedded user objects', async () => {
    getContact.mockResolvedValue({
      _id: 'contact-1',
      confirmed: true,
      created: '2024-01-01T00:00:00.000Z',
      userFrom: embeddedAuthUser,
      userTo: embeddedProfileUser,
    });
    renderPage();

    expect(
      await screen.findByRole('button', { name: 'Remove contact' }),
    ).toBeVisible();
  });

  it('shows delete contact request for an unconfirmed outgoing request', async () => {
    getContact.mockResolvedValue({
      _id: 'contact-1',
      confirmed: false,
      created: '2024-01-01T00:00:00.000Z',
      userFrom: authUser._id,
      userTo: profile._id,
    });
    renderPage();

    const deleteRequest = await screen.findByRole('button', {
      name: 'Delete contact request',
    });
    expect(deleteRequest).toBeVisible();
    act(() => deleteRequest.focus());
    expect(await screen.findByRole('tooltip')).toHaveTextContent(
      'Request sent January 1, 2024',
    );
  });

  it('shows a blocked member banner', async () => {
    renderPage({ ...authUser, blocked: [profile._id] });

    expect(await screen.findByText('Blocked banner for bob')).toBeVisible();
  });

  it('opens remove modal when declining an incoming contact request', async () => {
    getContact.mockResolvedValue({
      _id: 'contact-1',
      confirmed: false,
      created: '2024-01-01T00:00:00.000Z',
      userFrom: profile._id,
      userTo: authUser._id,
    });
    renderPage();

    fireEvent.click(
      await screen.findByRole('button', { name: 'Decline Request' }),
    );
    expect(
      screen.getByRole('button', { name: 'Confirm removal' }),
    ).toBeInTheDocument();
  });

  it('handles profile fetch failures gracefully', async () => {
    fetchProfile.mockRejectedValue(new Error('network'));
    renderPage();

    expect(
      await screen.findByText(
        'The person you are looking for is not available.',
      ),
    ).toBeVisible();
    expect(analytics.track).not.toHaveBeenCalled();
  });

  it('renders the about tab for the signed-in member viewing their own profile', async () => {
    fetchProfile.mockResolvedValue({
      ...profile,
      _id: authUser._id,
      username: 'ada',
      displayName: 'Ada Example',
    });
    getContact.mockResolvedValue(null);
    listContacts.mockResolvedValue([]);

    renderPage(authUser, '/profile/ada');

    expect(await screen.findByText('About Ada Example')).toBeVisible();
    expect(screen.queryByText('Tribes in common')).not.toBeInTheDocument();
    expect(analytics.track).toHaveBeenCalledWith('profile_viewed', {
      own: 'yes',
    });
  });

  it('removes a contact from the loaded contact list', async () => {
    getContact.mockResolvedValue({
      _id: 'contact-1',
      confirmed: true,
      created: '2024-01-01T00:00:00.000Z',
      userFrom: authUser._id,
      userTo: profile._id,
    });
    listContacts.mockResolvedValue([
      {
        _id: 'contact-1',
        confirmed: true,
        created: '2024-01-01T00:00:00.000Z',
        user: profile,
      },
    ]);
    renderPage();

    fireEvent.click(
      await screen.findByRole('button', { name: 'Remove contact' }),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Confirm removal' }));

    await waitFor(() => {
      expect(
        screen.queryByRole('button', { name: 'Remove contact' }),
      ).not.toBeInTheDocument();
    });
  });

  it('handles a contact-list removal when no current contact is loaded', async () => {
    renderPage(authUser, '/profile/bob/contacts');

    fireEvent.click(
      await screen.findByRole('button', { name: 'Remove from list' }),
    );
    expect(screen.getByText('Contact list')).toBeVisible();
  });

  it('retries a failed contact list request without hiding the profile', async () => {
    listContacts
      .mockRejectedValueOnce(new Error('Contact list unavailable'))
      .mockResolvedValueOnce([]);
    renderPage(authUser, '/profile/bob/contacts');

    expect(await screen.findByText('Contact list unavailable')).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Retry contact list' }));

    await waitFor(() => expect(listContacts).toHaveBeenCalledTimes(2));
    expect(await screen.findByText('Contact list')).toBeVisible();
    expect(screen.getByTestId('profile-tabs')).toBeInTheDocument();
  });

  it('ignores a contact list retry that finishes after the profile unmounts', async () => {
    let resolveContacts!: (
      contacts: Awaited<ReturnType<typeof contactsApi.list>>,
    ) => void;
    const retry = new Promise<Awaited<ReturnType<typeof contactsApi.list>>>(
      resolve => {
        resolveContacts = resolve;
      },
    );
    listContacts
      .mockRejectedValueOnce(new Error('Contact list unavailable'))
      .mockReturnValueOnce(retry);
    const { unmount } = renderPage(authUser, '/profile/bob/contacts');

    fireEvent.click(
      await screen.findByRole('button', { name: 'Retry contact list' }),
    );
    expect(listContacts).toHaveBeenCalledTimes(2);
    unmount();
    resolveContacts([]);
    await retry;
  });

  it('ignores a profile response after unmounting', async () => {
    let resolveProfile!: (value: UserProfile) => void;
    fetchProfile.mockReturnValue(
      new Promise(resolve => {
        resolveProfile = resolve;
      }),
    );

    const { unmount } = renderPage();
    unmount();
    resolveProfile(profile);
    await new Promise(resolve => setTimeout(resolve, 0));
  });

  it('ignores contact responses after unmounting', async () => {
    let resolveContact!: (value: ContactRecord | null) => void;
    let resolveContacts!: (
      value: Awaited<ReturnType<typeof contactsApi.list>>,
    ) => void;
    fetchProfile.mockResolvedValue(profile);
    getContact.mockReturnValue(
      new Promise(resolve => {
        resolveContact = resolve;
      }),
    );
    listContacts.mockReturnValue(
      new Promise(resolve => {
        resolveContacts = resolve;
      }),
    );

    const { unmount } = renderPage();
    await waitFor(() => expect(listContacts).toHaveBeenCalled());
    unmount();
    resolveContact(null);
    resolveContacts([]);
    await new Promise(resolve => setTimeout(resolve, 0));
  });

  it('updates auth state from a tribe membership callback', async () => {
    renderPage(authUser, '/profile/bob/tribes');

    fireEvent.click(
      await screen.findByRole('button', { name: 'Update membership' }),
    );

    expect(screen.getByText('Tribes tab content')).toBeVisible();
  });

  it('handles optional member metadata and an absent contact list', async () => {
    // This endpoint regression covers a legacy response with no list value.
    resolveMalformed(listContacts, undefined);
    renderPage(
      { _id: 'user-1', public: true, username: 'ada' } as UserProfile,
      '/profile/bob',
    );

    expect(await screen.findByText('About Bob Example')).toBeVisible();
    expect(screen.getByText('Memberships list')).toBeVisible();
  });

  it('keeps a profile visible when contact details are unavailable', async () => {
    getContact.mockRejectedValue(new Error('Contact unavailable'));
    listContacts.mockRejectedValue(new Error('Contact list unavailable'));
    renderPage();

    expect(await screen.findByText('About Bob Example')).toBeVisible();
    expect(screen.getByTestId('profile-tabs')).toBeInTheDocument();
  });

  it('uses default settings and hides disabled experience tabs', async () => {
    const firstRender = renderPage(authUser, '/profile/bob/experiences', {});

    expect(await screen.findByTestId('profile-tabs')).toBeInTheDocument();
    expect(screen.queryByText('Experiences list')).not.toBeInTheDocument();
    firstRender.unmount();

    renderPage(authUser, '/profile/bob/experiences/new', {});

    expect(await screen.findByTestId('profile-tabs')).toBeInTheDocument();
    expect(screen.queryByText('New experience form')).not.toBeInTheDocument();
  });

  it('ignores membership callbacks without an updated user', async () => {
    renderPage(authUser, '/profile/bob/tribes');

    fireEvent.click(
      await screen.findByRole('button', { name: 'Ignore membership update' }),
    );

    expect(screen.getByText('Tribes tab content')).toBeVisible();
  });

  it('ignores profile fetch failures after unmounting', async () => {
    let rejectProfile!: (error: Error) => void;
    fetchProfile.mockReturnValue(
      new Promise((resolve, reject) => {
        rejectProfile = reject;
      }),
    );

    const { unmount } = renderPage();
    unmount();
    rejectProfile(new Error('late failure'));

    await new Promise(resolve => setTimeout(resolve, 0));
  });

  it('handles cancelling the remove contact dialog', async () => {
    getContact.mockResolvedValue({
      _id: 'contact-1',
      confirmed: true,
      created: '2024-01-01T00:00:00.000Z',
      userFrom: authUser._id,
      userTo: profile._id,
    });
    renderPage();

    fireEvent.click(
      await screen.findByRole('button', { name: 'Remove contact' }),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Cancel removal' }));
    expect(
      screen.queryByRole('button', { name: 'Cancel removal' }),
    ).not.toBeInTheDocument();
  });
});
