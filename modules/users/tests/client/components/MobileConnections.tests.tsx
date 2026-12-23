import React from 'react';
import { fireEvent, screen, within, waitFor } from '@testing-library/react';
import { useLocation } from '@tanstack/react-router';
import '@/config/client/i18n';
import { renderWithQueries as render } from '@/testutils/client/query.testutil';
import { profileContacts } from '@/modules/contacts/client/profile-contacts';
import { remove } from '@/modules/contacts/client/api/contacts.api';
import { profileExperiences } from '@/modules/experiences/client/profile-experiences';
import { read } from '@/modules/experiences/client/api/experiences.api';
import type { Experience } from '@/modules/experiences/shared/experience';
import MobileConnections from '@/modules/users/client/components/MobileConnections';
import BottomNavigationSmall from '@/modules/users/client/components/BottomNavigationSmall.component';
import useProfileSections from '@/modules/users/client/hooks/use-profile-sections';
import { getProfileViewTab } from '@/modules/users/client/utils/profile-routes';
import type { ProfileContactEntry } from '@/modules/users/client/profile-contacts';

vi.mock('@tanstack/react-router', async () =>
  (
    await import('@/testutils/client/router-location.testutil')
  ).mockRouterModule(),
);
vi.mock('@/modules/contacts/client/api/contacts.api');
vi.mock('@/modules/experiences/client/api/experiences.api');

const alex = { _id: 'a', username: 'alex', displayName: 'Alex' };
const viewer = { _id: 'v', username: 'visitor', displayName: 'Visitor' };
const sam = {
  _id: 's',
  username: 'sam',
  displayName: 'Sam',
  locationLiving: 'Exampleville',
};
const jo = { _id: 'j', username: 'jo', displayName: 'Jo' };
const lee = { _id: 'l', username: 'lee', displayName: 'Lee' };
const created = '2026-03-01T10:00:00Z';
const contact = (user: typeof alex) => ({
  _id: 'contact-' + user._id,
  confirmed: true,
  user,
  created,
  userFrom: user._id,
  userTo: alex._id,
});
const feedback: Experience = {
  _id: 'entry',
  created,
  public: true,
  userFrom: sam,
  userTo: alex,
  feedbackPublic: 'A thoughtful guest.',
  recommend: 'yes',
  interactions: { met: true, host: true, guest: false },
  response: {
    _id: 'reply',
    created,
    interactions: { met: true, host: false, guest: true },
    recommend: 'yes',
    feedbackPublic: 'Thank you for hosting.',
  },
};
const onRemove = vi.fn();
const onRetry = vi.fn();

function Profile({
  entries = [contact(sam), contact(lee)],
  self = false,
  failed = false,
}: {
  entries?: ProfileContactEntry[];
  self?: boolean;
  failed?: boolean;
}) {
  const path = useLocation({ select: location => location.pathname });
  const navigation = useProfileSections('alex', 'mobile', true);
  return (
    <>
      <BottomNavigationSmall
        connections
        navigation={navigation}
        username="alex"
        isSelf={self}
        contactCount={entries.length}
      />
      <section id="profile-section-contacts">
        <MobileConnections
          navigation={navigation}
          tab={getProfileViewTab(path, 'alex')}
          contactFeatures={profileContacts}
          experiences={profileExperiences}
          profile={alex}
          viewer={self ? alex : viewer}
          contacts={Object.assign(entries, { $resolved: true })}
          onContactRemoved={onRemove}
          loadFailed={failed}
          onRetry={onRetry}
        />
      </section>
    </>
  );
}

const filters = () =>
  within(screen.getByRole('group', { name: 'Connections' }));
const link = (name: string) => filters().getByRole('link', { name });

beforeEach(() => {
  vi.resetAllMocks();
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
  vi.spyOn(window, 'scrollBy').mockImplementation(() => {});
  window.history.replaceState({}, '', '/profile/alex/overview');
  vi.mocked(read).mockResolvedValue([feedback]);
});

afterEach(() => {
  vi.restoreAllMocks();
  window.history.replaceState({}, '', '/');
});

it('merges by ID, preserves the reply and matches both filters without a history entry', async () => {
  vi.mocked(read).mockResolvedValue([
    feedback,
    {
      ...feedback,
      _id: 'another',
      userFrom: jo,
      feedbackPublic: 'We took a walk.',
      response: null,
    },
  ]);
  render(<Profile />);
  const historyLength = window.history.length;
  await screen.findByText('We took a walk.');
  const bottom = screen.getByRole('tab', { name: 'Connections' });
  fireEvent.click(bottom);
  expect(window.location.hash).toBe('#connections');
  expect(bottom).toHaveAttribute('aria-selected', 'true');
  expect(link('All 3')).toHaveAttribute('aria-current', 'true');
  expect(screen.getAllByText('Sam')).toHaveLength(1);
  expect(screen.getAllByText('Exampleville')).toHaveLength(1);
  expect(screen.getByText('Other contacts')).toBeVisible();
  expect(screen.getByText('Lee')).toBeVisible();
  const entry = within(document.getElementById('entry')!);
  expect(entry.getByText('Contact')).toBeVisible();
  expect(entry.getByText('Thank you for hosting.')).toBeVisible();

  fireEvent.click(link('Experiences 2'));
  expect(window.location.hash).toBe('');
  expect(window.location.pathname).toBe('/profile/alex/experiences');
  expect(screen.getByLabelText('Sort by date')).toBeVisible();
  expect(screen.queryByText('Lee')).toBeNull();
  expect(screen.getByText('Contact')).toBeVisible();

  fireEvent.click(link('Contacts 2'));
  expect(window.location.pathname).toBe('/profile/alex/contacts');
  expect(screen.queryByText('Jo')).toBeNull();
  expect(screen.getByText('Thank you for hosting.')).toBeVisible();
  expect(screen.getByText('Lee')).toBeVisible();
  fireEvent.click(bottom);
  expect(link('All 3')).toHaveAttribute('aria-current', 'true');
  expect(window.history.length).toBe(historyLength);
  expect(read).toHaveBeenCalledTimes(1);
});

it('keeps masked feedback and pending contact actions separate from confirmation', async () => {
  vi.mocked(read).mockImplementation(async args =>
    args.view
      ? []
      : [
          {
            _id: 'private',
            public: false,
            userFrom: sam,
            userTo: alex,
            created,
            response: null,
          },
        ],
  );
  vi.mocked(remove).mockResolvedValue(undefined);
  const pending = { ...contact(sam), confirmed: false };
  const { rerender } = render(<Profile entries={[pending]} self />);
  await screen.findByText('Experiences awaiting your reply');
  expect(screen.queryByText('Contact')).toBeNull();
  expect(screen.queryByText('A thoughtful guest.')).toBeNull();
  expect(screen.getByRole('link', { name: 'Confirm Request' })).toHaveAttribute(
    'href',
    '/contact-confirm/contact-s',
  );
  fireEvent.click(screen.getByRole('button', { name: 'Decline Request' }));
  fireEvent.click(
    await screen.findByRole('button', { name: 'Yes, decline request' }),
  );
  await waitFor(() => expect(onRemove).toHaveBeenCalledWith(pending));
  rerender(<Profile entries={[]} self />);
  expect(screen.getByText('Experiences awaiting your reply')).toBeVisible();
  expect(screen.queryByText('Confirm Request')).toBeNull();
});

it('combines the owner’s private outgoing experience with the recipient’s contact only once', async () => {
  const outgoing = {
    ...feedback,
    _id: 'sent',
    userFrom: alex,
    userTo: sam,
    public: false,
    response: null,
  };
  vi.mocked(read).mockImplementation(async args =>
    args.view
      ? [outgoing, { ...outgoing, _id: 'paired', userTo: jo }]
      : [{ ...feedback, userFrom: jo }],
  );
  render(<Profile self />);
  const pending = await screen.findByRole('region', {
    name: 'Experiences you shared that are still private',
  });
  await screen.findByRole('link', { name: 'All 3' });
  expect(within(pending).getByText('Exampleville')).toBeVisible();
  expect(screen.getAllByText('Sam')).toHaveLength(1);
  expect(screen.getAllByText('Jo')).toHaveLength(1);
  expect(link('Experiences 2')).toBeVisible();
  fireEvent.click(link('Contacts 2'));
  expect(screen.getByText('Sam')).toBeVisible();
  expect(screen.getByText(/Your experience will become public/)).toBeVisible();
  expect(screen.queryByText('Jo')).toBeNull();
});

it('reveals a linked experience even after a filter hid it', async () => {
  render(<Profile />);
  await screen.findByText('A thoughtful guest.');
  fireEvent.click(link('Experiences 1'));
  fireEvent.change(screen.getByLabelText('Interaction'), {
    target: { value: 'guest' },
  });
  expect(screen.queryByText('A thoughtful guest.')).toBeNull();
  window.history.replaceState({}, '', '/profile/alex/experiences#entry');
  fireEvent.popState(window);
  expect(screen.getByText('A thoughtful guest.')).toBeVisible();
  expect(screen.getByLabelText('Interaction')).toHaveValue('');
});

it('retains the available list when a request fails and merges after retry', async () => {
  vi.mocked(read).mockRejectedValueOnce(new Error('offline'));
  render(<Profile />);
  await screen.findByText('Could not load experiences.');
  expect(screen.getByText('Sam')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
  await screen.findByText('A thoughtful guest.');
  expect(screen.getAllByText('Sam')).toHaveLength(1);
  expect(link('All 2')).toBeVisible();
});

it('keeps experiences visible on contact failure and supports the single available section', async () => {
  const { rerender } = render(<Profile entries={[]} failed />);
  await screen.findByText('A thoughtful guest.');
  expect(link('Contacts')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
  expect(onRetry).toHaveBeenCalled();
  rerender(<Profile entries={[]} />);
  expect(screen.queryByRole('group', { name: 'Connections' })).toBeNull();
  expect(screen.getByRole('heading', { name: 'Experiences' })).toBeVisible();
  expect(screen.getByText('A thoughtful guest.')).toBeVisible();
});

it('shows all matches and keeps a contact beyond twelve searchable', async () => {
  vi.mocked(read).mockResolvedValue([]);
  const entries = Array.from({ length: 15 }, (_, i) =>
    contact({
      _id: String(i),
      username: 'guest' + i,
      displayName: 'Guest ' + i,
    }),
  );
  render(<Profile entries={entries} />);
  await screen.findByRole('link', { name: 'All 15' });
  expect(screen.getAllByText(/^Guest \d+$/)).toHaveLength(15);
  expect(screen.queryByText(/Show all/)).toBeNull();
  fireEvent.click(link('Contacts 15'));
  fireEvent.change(screen.getByPlaceholderText('Search contacts'), {
    target: { value: 'Guest 14' },
  });
  expect(screen.getAllByText(/^Guest \d+$/)).toHaveLength(1);
  fireEvent.click(link('All 15'));
  expect(screen.getAllByText(/^Guest \d+$/)).toHaveLength(15);
  expect(screen.queryByPlaceholderText('Search contacts')).toBeNull();
  fireEvent.click(link('Experiences 0'));
  expect(screen.getByText('No experiences yet.')).toBeVisible();
});
