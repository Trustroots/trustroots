import React from 'react';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { renderWithQueries as render } from '@/testutils/client/query.testutil';

import '@/config/client/i18n';
import ProfileTabs, {
  ProfileExperiencesLink,
} from '@/modules/users/client/components/ProfileTabs.component';
import { getCount } from '@/modules/experiences/client/api/experiences.api';

vi.mock('@/modules/experiences/client/api/experiences.api');

describe('<ProfileTabs getExperiencesCount={getCount} />', () => {
  beforeEach(() => {
    vi.mocked(getCount).mockResolvedValue({ count: 2, hasPending: true });
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  it('marks the active desktop section and selects links', async () => {
    const select = vi.fn((event: React.MouseEvent) => event.preventDefault());
    const tabs = (active: 'contacts' | 'accommodation' | 'experiences') => (
      <ProfileTabs
        navigation={{ active, select }}
        getExperiencesCount={getCount}
        contactsCount={3}
        initialPathName="profile.about"
        isExperiencesEnabled
        isOWnProfile={false}
        userId="user-1"
        username="alice"
      />
    );
    const { rerender } = render(tabs('contacts'));

    const contacts = screen.getByRole('link', { name: '3 contacts' });
    expect(contacts).toHaveAttribute('aria-current', 'location');
    const link = await screen.findByRole('link', { name: '2 experiences' });
    expect(link).not.toHaveAttribute('aria-current');
    fireEvent.click(link);
    expect(select).toHaveBeenCalledWith(expect.anything(), 'experiences');
    fireEvent.click(contacts);
    expect(select).toHaveBeenLastCalledWith(expect.anything(), 'contacts');
    fireEvent.click(screen.getByRole('link', { name: 'Hosting' }));
    expect(select).toHaveBeenLastCalledWith(expect.anything(), 'accommodation');
    fireEvent.click(screen.getByRole('link', { name: 'About' }));
    expect(select).toHaveBeenLastCalledWith(expect.anything(), 'about');
    rerender(tabs('accommodation'));
    expect(screen.getByRole('link', { name: 'Hosting' })).toHaveAttribute(
      'aria-current',
      'location',
    );
    rerender(tabs('experiences'));
    expect(link).toHaveAttribute('aria-current', 'location');
  });

  it('renders profile tabs with contact and experience counts', async () => {
    render(
      <ProfileTabs
        getExperiencesCount={getCount}
        contactsCount={3}
        initialPathName="profile.about"
        isExperiencesEnabled
        isOWnProfile={false}
        userId="user-1"
        username="alice"
      />,
    );

    expect(screen.getByRole('tab', { name: 'About' })).toHaveAttribute(
      'href',
      '/profile/alice',
    );
    expect(screen.getByRole('tab', { name: '3 contacts' })).toHaveAttribute(
      'href',
      '/profile/alice/contacts',
    );
    expect(
      screen.getByRole('tab', { name: 'About' }).closest('li'),
    ).toHaveClass('active');

    expect(
      await screen.findByRole('tab', { name: '2 experiences' }),
    ).toHaveAttribute('href', '/profile/alice/experiences');
    expect(getCount).toHaveBeenCalledWith('user-1');
    expect(screen.getByText('2')).toHaveAttribute('data-slot', 'badge');
  });

  it('shows the count and pending indicator on the standalone mobile link', async () => {
    render(
      <ProfileExperiencesLink
        getExperiencesCount={getCount}
        isSelf
        userId="user-1"
        username="alice"
      />,
    );
    const link = await screen.findByRole('link', { name: '2 experiences' });
    expect(link).toHaveAttribute('href', '/profile/alice/experiences');
    expect(link.querySelector('[data-slot="badge-indicator"]')).toBeVisible();
  });

  it('marks Hosting as selected on a desktop accommodation link', () => {
    render(
      <ProfileTabs
        getExperiencesCount={getCount}
        contactsCount={1}
        initialPathName="profile.accommodation"
        isExperiencesEnabled={false}
        isOWnProfile={false}
        userId="user-1"
        username="alice"
      />,
    );

    const hosting = screen.getByRole('tab', {
      name: 'Hosting',
      selected: true,
    });
    expect(hosting).toHaveAttribute('href', '/profile/alice/accommodation');
    expect(hosting.closest('li')).toHaveClass('active');
    expect(screen.getByRole('tab', { selected: true })).toBe(hosting);
  });

  it('updates the active tab when the route prop changes', () => {
    const { rerender } = render(
      <ProfileTabs
        getExperiencesCount={getCount}
        contactsCount={1}
        initialPathName="profile.about"
        isExperiencesEnabled={false}
        isOWnProfile={false}
        userId="user-1"
        username="alice"
      />,
    );

    rerender(
      <ProfileTabs
        getExperiencesCount={getCount}
        activePathName="profile.contacts"
        contactsCount={1}
        initialPathName="profile.about"
        isExperiencesEnabled={false}
        isOWnProfile={false}
        userId="user-1"
        username="alice"
      />,
    );

    expect(
      screen.getByRole('tab', { name: '1 contacts' }).closest('li'),
    ).toHaveClass('active');
    expect(getCount).not.toHaveBeenCalled();
  });

  it('hides private tabs for other members when counts are unavailable', () => {
    render(
      <ProfileTabs
        getExperiencesCount={getCount}
        contactsCount={0}
        initialPathName="profile.about"
        isExperiencesEnabled={false}
        isOWnProfile={false}
        userId="user-1"
        username="alice"
      />,
    );

    expect(
      screen.queryByRole('tab', { name: '0 contacts' }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole('tab', { name: /experiences/i }),
    ).not.toBeInTheDocument();
  });

  it('shows an experiences notification dot when experiences are pending', async () => {
    vi.mocked(getCount).mockResolvedValue({ count: 5, hasPending: true });

    render(
      <ProfileTabs
        getExperiencesCount={getCount}
        contactsCount={2}
        initialPathName="profile.about"
        isExperiencesEnabled
        isOWnProfile={false}
        userId="user-1"
        username="alice"
      />,
    );

    await screen.findByText('5');

    const expTab = screen
      .getByRole('tab', {
        name: /experiences/i,
      })
      .closest('li');

    expect(
      expTab?.querySelector('[data-slot="badge-indicator"]'),
    ).toBeInTheDocument();
    expect(screen.getByText('5')).toHaveAttribute('data-slot', 'badge');
  });

  it('hides unavailable experience tabs without pending notification', async () => {
    vi.mocked(getCount).mockResolvedValue({ count: -1, hasPending: false });

    render(
      <ProfileTabs
        getExperiencesCount={getCount}
        contactsCount={2}
        initialPathName="profile.about"
        isExperiencesEnabled
        isOWnProfile={false}
        userId="user-1"
        username="alice"
      />,
    );

    await waitFor(() =>
      expect(
        screen.queryByRole('tab', { name: /experiences/i }),
      ).not.toBeInTheDocument(),
    );
  });

  it('shows private tabs for own profile even without counts', async () => {
    render(
      <ProfileTabs
        getExperiencesCount={getCount}
        contactsCount={0}
        initialPathName="profile.about"
        isExperiencesEnabled
        isOWnProfile
        userId="user-1"
        username="alice"
      />,
    );

    await waitFor(() =>
      expect(
        screen.getByRole('tab', { name: '0 contacts' }),
      ).toBeInTheDocument(),
    );

    await waitFor(() =>
      expect(
        screen.getByRole('tab', { name: '2 experiences' }),
      ).toBeInTheDocument(),
    );
  });

  it('handles route updates that activate the experiences tab', async () => {
    const { rerender } = render(
      <ProfileTabs
        getExperiencesCount={getCount}
        contactsCount={1}
        initialPathName="profile.about"
        isExperiencesEnabled
        isOWnProfile={false}
        userId="user-1"
        username="alice"
      />,
    );

    rerender(
      <ProfileTabs
        getExperiencesCount={getCount}
        activePathName="profile.experiences.list"
        contactsCount={1}
        initialPathName="profile.about"
        isExperiencesEnabled
        isOWnProfile={false}
        userId="user-1"
        username="alice"
      />,
    );

    await waitFor(() =>
      expect(
        screen.getByRole('tab', { name: /2 experiences/ }).closest('li'),
      ).toHaveClass('active'),
    );
  });
});
