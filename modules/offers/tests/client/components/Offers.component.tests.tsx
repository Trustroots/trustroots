import React from 'react';
import { QueryClient } from '@tanstack/react-query';
import { act, screen, waitFor } from '@testing-library/react';

import { deferred } from '@/testutils/client/deferred.testutil';
import { renderWithQueries as render } from '@/testutils/client/query.testutil';
import Offers, {
  ProfileHostingLink,
} from '@/modules/offers/client/components/Offers.component';
import { getOffers } from '@/modules/offers/client/api/offers.api';
import type { OfferPayload } from '@/modules/offers/shared/offer';

vi.mock('@/modules/offers/client/api/offers.api');
vi.mock('@/modules/offers/client/components/ProfileOfferMap', () => ({
  default: () => null,
}));

const getOffersMock = vi.mocked(getOffers);
const owner = { _id: 'member-1', username: 'forest-host', public: true };
const visitor = { _id: 'visitor', public: true };
const offer: OfferPayload = {
  _id: 'offer-1',
  type: 'host',
  user: owner._id,
  location: [51, 4],
  status: 'yes',
};

describe('<Offers />', () => {
  beforeEach(() => {
    getOffersMock.mockReset();
  });

  it('shares the offer between the jump link and message action', async () => {
    getOffersMock.mockResolvedValue([offer]);
    render(
      <>
        <ProfileHostingLink
          authUser={visitor}
          profile={owner}
          onClick={vi.fn()}
        />
        <Offers authUser={visitor} profile={owner} />
      </>,
    );

    const links = await screen.findAllByRole('link', { name: 'Can host' });
    expect(links).toHaveLength(2);
    expect(links[0]).toHaveAttribute(
      'href',
      '/profile/forest-host/accommodation',
    );
    expect(links[1]).toHaveAttribute('href', '/messages/forest-host');
    expect(getOffers).toHaveBeenCalledTimes(1);
  });

  it('waits for the private owner’s hosting status', async () => {
    const load = deferred<OfferPayload[]>();
    getOffersMock.mockReturnValue(load.promise);
    const member = { ...owner, public: false };
    const { container } = render(
      <ProfileHostingLink
        authUser={member}
        profile={member}
        onClick={vi.fn()}
      />,
    );
    expect(container).toBeEmptyDOMElement();
    await act(async () => load.resolve([{ ...offer, status: 'maybe' }]));
    expect(await screen.findByText('Might be able to host')).toBeVisible();
  });

  it('distinguishes an empty offer from a failed status lookup', async () => {
    const client = new QueryClient();
    getOffersMock.mockRejectedValueOnce(new Error('offline'));
    const link = (profile: typeof owner) => (
      <ProfileHostingLink
        authUser={visitor}
        profile={profile}
        onClick={vi.fn()}
      />
    );
    const { container, rerender } = render(link(owner), { client });
    await waitFor(() => expect(client.isFetching()).toBe(0));
    expect(container).toBeEmptyDOMElement();
    getOffersMock.mockResolvedValueOnce([]);
    rerender(link({ ...owner, _id: 'member-2', username: 'lake' }));
    expect(await screen.findByText('Cannot host currently')).toBeVisible();
  });

  it('lets the owner edit their offer even with a private profile', async () => {
    getOffersMock.mockResolvedValue([offer]);

    const privateOwner = { ...owner, public: false };
    render(<Offers authUser={privateOwner} profile={privateOwner} />);

    const link = await screen.findByRole('link', { name: 'Can host' });
    expect(link).toHaveAttribute('href', '/offer/host');
    expect(getOffers).toHaveBeenCalledWith(owner._id, 'host', {
      signal: expect.any(AbortSignal),
    });
    expect(
      screen.getByRole('link', { name: 'Modify hosting offer' }),
    ).toBeVisible();
  });

  it('shows no status while loading, then lets visitors message the host', async () => {
    const load = deferred<OfferPayload[]>();
    getOffersMock.mockReturnValue(load.promise);

    const { container } = render(<Offers authUser={visitor} profile={owner} />);

    expect(container).toBeEmptyDOMElement();
    await act(async () => load.resolve([offer]));
    const link = await screen.findByRole('link', { name: 'Can host' });
    expect(link).toHaveAttribute('href', '/messages/forest-host');
    expect(
      screen.queryByRole('link', { name: 'Modify hosting offer' }),
    ).not.toBeInTheDocument();
  });

  it('shows not hosting when the profile has no host offers', async () => {
    getOffersMock.mockResolvedValue([]);

    render(<Offers authUser={visitor} profile={owner} />);

    expect(await screen.findByText('Cannot host currently')).toBeVisible();
    expect(
      screen.getByText('Sorry, user is not hosting currently.'),
    ).toBeVisible();
  });

  it('does not present a failed request as an empty offer', async () => {
    getOffersMock.mockRejectedValue(new Error('offline'));
    const client = new QueryClient();

    const { container } = render(
      <Offers authUser={visitor} profile={owner} />,
      { client },
    );

    await waitFor(() => expect(client.isFetching()).toBe(0));
    expect(getOffers).toHaveBeenCalledTimes(1);
    expect(container).toBeEmptyDOMElement();
  });

  it('waits for a profile id before loading offers', async () => {
    getOffersMock.mockResolvedValue([offer]);
    const { container, rerender } = render(<Offers authUser={visitor} />);
    rerender(<Offers authUser={visitor} profile={{ username: 'member' }} />);

    expect(getOffers).not.toHaveBeenCalled();
    expect(container).toBeEmptyDOMElement();

    rerender(<Offers authUser={visitor} profile={owner} />);
    expect(await screen.findByText('Can host')).toBeVisible();
  });

  it.each([undefined, { ...visitor, public: false }])(
    'hides the offer from a visitor without a public profile (%j)',
    async authUser => {
      getOffersMock.mockResolvedValue([offer]);
      const client = new QueryClient();

      const { container } = render(
        <>
          <ProfileHostingLink
            authUser={authUser}
            profile={owner}
            onClick={vi.fn()}
          />
          <Offers authUser={authUser} profile={owner} />
        </>,
        { client },
      );

      await waitFor(() => expect(client.isFetching()).toBe(0));
      expect(getOffers).toHaveBeenCalledTimes(1);
      expect(container).toBeEmptyDOMElement();
    },
  );

  it('does not reuse owner data when the viewer changes', async () => {
    getOffersMock
      .mockResolvedValueOnce([offer])
      .mockResolvedValueOnce([{ ...offer, status: 'maybe' }]);

    const { rerender } = render(<Offers authUser={owner} profile={owner} />);
    expect(await screen.findByText('Can host')).toBeVisible();

    rerender(<Offers authUser={visitor} profile={owner} />);
    expect(screen.queryByText('Can host')).not.toBeInTheDocument();
    expect(await screen.findByText('Might be able to host')).toBeVisible();
    expect(screen.queryByRole('radiogroup')).not.toBeInTheDocument();
  });
});
