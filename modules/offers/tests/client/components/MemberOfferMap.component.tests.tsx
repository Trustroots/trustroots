import React from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';

import '@/config/client/i18n';
import {
  getOffers,
  type OfferPayload,
} from '@/modules/offers/client/api/offers.api';
import MemberOfferMap from '@/modules/offers/client/components/MemberOfferMap';
import type OfferLocation from '@/modules/offers/client/components/OfferLocation.component';

vi.mock('@/modules/offers/client/api/offers.api', () => ({
  getOffers: vi.fn(),
}));

vi.mock('@/modules/offers/client/components/OfferLocation.component', () => ({
  default: function MockOfferLocation({
    location,
    offerType,
  }: React.ComponentProps<typeof OfferLocation>) {
    return (
      <div>
        {offerType} map at {location?.join(', ')}
      </div>
    );
  },
}));

const memberId = 'other-member';
const offer: OfferPayload = {
  _id: 'host-offer',
  type: 'host',
  user: memberId,
  location: [51, 4],
};

function renderMap() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const result = render(
    <QueryClientProvider client={client}>
      <MemberOfferMap memberId={memberId} />
    </QueryClientProvider>,
  );
  return { client, ...result };
}

describe('MemberOfferMap', () => {
  beforeEach(() => {
    vi.mocked(getOffers).mockReset();
  });

  it('draws the approximate hosting area returned for the other member', async () => {
    vi.mocked(getOffers).mockResolvedValue([{ ...offer, status: 'maybe' }]);

    renderMap();

    expect(await screen.findByText('host map at 51, 4')).toBeVisible();
    expect(screen.getByText('Approximate hosting location')).toBeVisible();
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
    expect(getOffers).toHaveBeenCalledWith(
      memberId,
      'host',
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );
  });

  it('draws the meeting area when the member only offers to meet', async () => {
    vi.mocked(getOffers).mockResolvedValue([
      { ...offer, status: 'no', meetingStatus: 'yes' },
    ]);

    renderMap();

    expect(await screen.findByText('meet map at 51, 4')).toBeVisible();
    expect(screen.getByText('Approximate meeting location')).toBeVisible();
  });

  it.each([
    ['no offers', []],
    ['no available offer', [{ ...offer, status: 'no' }]],
  ] as const)('omits the map for %s', async (_label, offers) => {
    vi.mocked(getOffers).mockResolvedValue([...offers]);

    const { client, container } = renderMap();

    await waitFor(() => expect(client.isFetching()).toBe(0));
    expect(container).toBeEmptyDOMElement();
  });

  it('omits the map when the offer request fails', async () => {
    vi.mocked(getOffers).mockRejectedValue(new Error('Unavailable'));

    const { client, container } = renderMap();

    await waitFor(() => expect(client.isFetching()).toBe(0));
    expect(container).toBeEmptyDOMElement();
  });
});
