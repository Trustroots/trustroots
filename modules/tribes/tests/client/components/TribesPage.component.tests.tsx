import React from 'react';
import { fireEvent, waitFor, within } from '@testing-library/react';
import { fakeAnalytics } from '@/testutils/client/analytics.testutil';
import { renderWithQueries } from '@/testutils/client/query.testutil';
import '@/config/client/i18n';

import { broadcastClientEvent } from '@/modules/core/client/services/client-runtime';
import TribesPage from '@/modules/tribes/client/components/TribesPage.component';
import * as tribesApi from '@/modules/tribes/client/api/tribes.api';
import type {
  MembershipUpdate,
  TribeSummary,
} from '@/modules/tribes/client/api/tribes.api';
import type { UserProfile } from '@/modules/users/client/types';

const api = { tribes: vi.mocked(tribesApi) };

vi.mock('@/modules/tribes/client/api/tribes.api');
vi.mock('@/modules/core/client/services/client-runtime');

const analytics = fakeAnalytics();
const render = (ui: React.ReactElement) =>
  renderWithQueries(ui, { wrapper: analytics.wrapper });

const onMembershipUpdated = vi.fn<(...args: [MembershipUpdate]) => void>();

const isMember = (user: UserProfile, tribe: TribeSummary) =>
  user.memberIds?.includes(tribe._id) ?? false;

// TextMatch function for finding an element with arbitrarily nested text
// https://testing-library.com/docs/dom-testing-library/api-queries#textmatch
const nestedTextMatch =
  (text: string) => (content: string, element: Element | null) =>
    element?.textContent?.includes(text) ?? false;

// helper that renders the TribesPage, waits for the tribes to be loaded from API and returns the rendered page
const renderAndWaitForTribes = async ({
  user,
}: {
  user?: UserProfile;
}): Promise<ReturnType<typeof render>> => {
  const page = render(
    <TribesPage onMembershipUpdated={onMembershipUpdated} user={user} />,
  );

  // the tribes should be displayed
  await waitFor(() => {
    const items = page.getAllByRole('listitem');
    // we always have the "Send us suggestions!" item
    // so we need to wait (i.e. throw error) until the tribes appear, too...
    expect(items.length).toBeGreaterThan(1);
    return items;
  });

  return page;
};

describe('CirclesPage', () => {
  const tribes: TribeSummary[] = [
    {
      _id: 'tribe-1',
      slug: 'hitchhikers',
      label: 'Hitchhikers',
      count: 3,
      new: true,
    },
    { _id: 'tribe-2', slug: 'forest-folk', label: 'Forest Folk', count: 4 },
    {
      _id: 'tribe-3',
      slug: 'coastal-walkers',
      label: 'Coastal Walkers',
      count: 1,
    },
    {
      _id: 'tribe-4',
      slug: 'city-gardeners',
      label: 'City Gardeners',
      count: 3,
    },
    { _id: 'tribe-5', slug: 'night-sky', label: 'Night Sky', count: 5 },
  ];
  const users: UserProfile[] = [
    {
      _id: 'member-1',
      username: 'sample-member',
      displayName: 'Sample Member',
      memberIds: ['tribe-1', 'tribe-3'],
    },
  ];
  const fake = { tribes, users };

  let page: ReturnType<typeof render>;

  beforeEach(() => {
    api.tribes.read.mockImplementation(async () => fake.tribes);
    api.tribes.join.mockImplementation(async id => ({
      tribe: fake.tribes.find(tribe => tribe._id === id),
    }));
    api.tribes.leave.mockImplementation(async id => ({
      tribe: fake.tribes.find(tribe => tribe._id === id),
    }));
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  it('keeps the list when a membership change returns no circle', async () => {
    api.tribes.join.mockResolvedValue({});
    const page = await renderAndWaitForTribes({ user: fake.users[0] });
    const tribe = page.getByText(nestedTextMatch('Forest Folk'), {
      selector: 'li',
    });

    fireEvent.click(within(tribe).getByText('Join', { selector: 'button' }));

    await waitFor(() => expect(onMembershipUpdated).toHaveBeenCalledWith({}));
    expect(tribe).toHaveTextContent('4');
  });

  it('waits for the catalogue before showing an empty filter result', () => {
    api.tribes.read.mockReturnValueOnce(new Promise(() => {}));
    const page = render(
      <TribesPage onMembershipUpdated={onMembershipUpdated} />,
    );

    fireEvent.change(page.getByRole('searchbox', { name: 'Filter circles' }), {
      target: { value: 'coastal' },
    });

    expect(page.getByRole('status')).toBeEmptyDOMElement();
  });

  describe('not signed in', () => {
    beforeEach(async () => {
      page = await renderAndWaitForTribes({ user: undefined });
    });

    it('fetch circles from api and show circles on page', async () => {
      fake.tribes.forEach(tribeData => {
        expect(
          page.getByText(nestedTextMatch(tribeData.label), {
            selector: 'li',
          }),
        ).toBeInTheDocument();
      });

      // the api should be called only once
      expect(api.tribes.read).toHaveBeenCalledTimes(1);
      expect(api.tribes.read).toHaveBeenCalledWith();
    });

    it('the join button should be a link to circle page', async () => {
      // get tribes and omit the last one, which is "Missing your Tribe?"
      const buttons = page.getAllByText('Join', { selector: 'a' });

      expect(buttons).toHaveLength(fake.tribes.length);

      fake.tribes.forEach((tribeData, i) => {
        expect(buttons[i]).toHaveAttribute(
          'href',
          `/signup?tribe=${tribeData.slug}`,
        );
      });
    });

    it('filters circle names and slugs and restores the catalogue on clearing', () => {
      const filter = page.getByRole('searchbox', { name: 'Filter circles' });
      expect(filter).toHaveAttribute('placeholder', 'Filter circles');
      const newCircles = page.getByRole('heading', { name: 'New circles' });
      const moreCircles = page.getByRole('heading', { name: 'More circles' });

      fireEvent.change(filter, { target: { value: '  FOREST-FOLK  ' } });
      expect(page.getByRole('link', { name: /^Forest Folk/ })).toBeVisible();
      expect(newCircles).not.toBeInTheDocument();

      fireEvent.change(filter, { target: { value: 'Hitch' } });
      expect(page.getByRole('link', { name: /^Hitchhikers/ })).toBeVisible();
      expect(moreCircles).not.toBeInTheDocument();

      fireEvent.change(filter, { target: { value: 'fictional unknown' } });
      expect(page.getByRole('status')).toHaveTextContent(
        'No circles match your filter.',
      );

      fireEvent.change(filter, { target: { value: '' } });
      expect(page.getAllByRole('heading', { level: 3 })).toEqual([
        page.getByRole('heading', { name: 'New circles' }),
        page.getByRole('heading', { name: 'More circles' }),
      ]);
    });
  });

  describe('signed in', () => {
    beforeEach(async () => {
      page = await renderAndWaitForTribes({ user: fake.users[0] });
    });

    it('show circles on page', async () => {
      fake.tribes.forEach(tribeData => {
        expect(
          page.getByText(nestedTextMatch(tribeData.label), {
            selector: 'li',
          }),
        ).toBeInTheDocument();
      });

      // during the test the api should be called only once
      expect(api.tribes.read).toHaveBeenCalledTimes(1);
      expect(api.tribes.read).toHaveBeenCalledWith();

      // it should broadcast photo credit changes
      expect(broadcastClientEvent).toHaveBeenCalledTimes(1);
      expect(broadcastClientEvent).toHaveBeenCalledWith(
        'photoCreditsUpdated',
        expect.anything(),
      );
      page.unmount();
      expect(broadcastClientEvent).toHaveBeenCalledTimes(2);
      expect(broadcastClientEvent).toHaveBeenLastCalledWith(
        'photoCreditsRemoved',
        expect.anything(),
      );
    });

    it('user is member of some circles and not member of others', async () => {
      fake.tribes.forEach(tribeData => {
        const tribe = page.getByText(nestedTextMatch(tribeData.label), {
          selector: 'li',
        });

        if (isMember(fake.users[0], tribeData)) {
          within(tribe).getByText('Joined', { selector: 'button' });
        } else {
          within(tribe).getByText('Join', { selector: 'button' });
        }
      });
    });

    it('keeps a new circle featured after a membership response omits its new marker', async () => {
      const { _id, slug, label } = fake.tribes[0];
      api.tribes.leave.mockResolvedValueOnce({
        tribe: { _id, slug, label, count: 2 },
      });
      const circle = page.getByText(nestedTextMatch(label), { selector: 'li' });
      fireEvent.click(
        within(circle).getByRole('button', { name: 'Leave circle' }),
      );
      const modal = await page.findByRole('dialog', {
        name: 'Leave this circle?',
      });
      fireEvent.click(
        within(modal).getByRole('button', { name: 'Leave circle' }),
      );

      expect(
        await within(circle).findByRole('button', { name: `Join (${label})` }),
      ).toBeVisible();
      expect(within(circle).getByText('New circle!')).toBeVisible();
      expect(within(circle).getByText('2 members')).toBeVisible();
    });

    for (const tribeData of fake.tribes) {
      if (isMember(fake.users[0], tribeData)) {
        it('[user is a member] click leave with modal and send api request', async () => {
          expect(api.tribes.leave).toHaveBeenCalledTimes(0);

          // Find the tribe item...
          const tribe = page.getByText(nestedTextMatch(tribeData.label), {
            selector: 'li',
          });
          // ...find the Joined button...
          const joined = within(tribe).getByText('Joined', {
            selector: 'button',
          });
          // ...and click it!
          fireEvent.click(joined);

          // Confirmation modal should open...
          const modal = await page.findByRole('dialog', {
            name: 'Leave this circle?',
          });

          // ...and we click Leave Tribe button within it.
          const confirm = within(modal).getByText('Leave circle', {
            selector: 'button',
          });
          fireEvent.click(confirm);

          // Wait until the Joined button changes to Join
          await waitFor(() =>
            within(tribe).getByText('Join', { selector: 'button' }),
          );

          // Check that api and onMembershipUpdated was called.
          expect(api.tribes.leave).toHaveBeenCalledTimes(1);
          expect(api.tribes.leave).toHaveBeenCalledWith(tribeData._id);
          expect(analytics.track).toHaveBeenCalledWith('circle_left', {
            source: 'circles_list',
          });
          expect(onMembershipUpdated).toHaveBeenCalledTimes(1);
          expect(onMembershipUpdated).toHaveBeenCalledWith({
            tribe: tribeData,
          });
        });
      } else {
        it('[user is not a member] click join and send api request', async () => {
          expect(api.tribes.join).toHaveBeenCalledTimes(0);

          // Find the tribe item...
          const tribe = page.getByText(nestedTextMatch(tribeData.label), {
            selector: 'li',
          });
          // ...find the Join button...
          const join = within(tribe).getByText('Join', { selector: 'button' });
          // ...and click it!
          fireEvent.click(join);

          // Wait until the Join button changes to Joined
          await waitFor(() =>
            within(tribe).getByText('Joined', { selector: 'button' }),
          );

          // Check that api and onMembershipUpdated was called.
          expect(api.tribes.join).toHaveBeenCalledTimes(1);
          expect(api.tribes.join).toHaveBeenCalledWith(tribeData._id);
          expect(analytics.track).toHaveBeenCalledWith('circle_joined', {
            source: 'circles_list',
          });
          expect(onMembershipUpdated).toHaveBeenCalledTimes(1);
          expect(onMembershipUpdated).toHaveBeenCalledWith({
            tribe: tribeData,
          });
        });
      }
    }
  });
});
