import React from 'react';
import { render, screen } from '@testing-library/react';

import '@/config/client/i18n';
import OffersPresentational from '@/modules/offers/client/components/OffersPresentational';
import type { Offer } from '@/modules/offers/client/api/offers.api';
import type OfferLocation from '@/modules/offers/client/components/OfferLocation.component';

vi.mock(
  '@/modules/offers/client/components/OfferLocation.component',
  async () => {
    const React = await vi.importActual<typeof import('react')>('react');
    return {
      default: function MockOfferLocation({
        location,
        height,
        offerStatus,
        offerType,
      }: React.ComponentProps<typeof OfferLocation>) {
        return location ? (
          <div
            data-testid="hosting-map"
            data-location={JSON.stringify(location)}
            data-height={height}
            data-status={offerStatus}
            data-type={offerType}
          />
        ) : null;
      },
    };
  },
);

const hostingOffer: Offer = {
  status: 'yes',
  description: 'You are welcome to stay.',
  maxGuests: 2,
};

describe('<OffersPresentational />', () => {
  it.each([undefined, false, true])(
    'shows a volunteering badge only when enabled: %s',
    volunteering => {
      render(
        <OffersPresentational
          isOwnOffer={false}
          isUserPublic={true}
          offer={{ ...hostingOffer, volunteering }}
        />,
      );
      expect(
        screen.queryByText('Offers volunteering')?.getAttribute('data-slot'),
      ).toBe(volunteering === true ? 'badge' : undefined);
    },
  );

  it('shows meeting availability separately from the unavailable hosting state', () => {
    render(
      <OffersPresentational
        isOwnOffer={false}
        isUserPublic={true}
        offer={{ status: 'no', meetingStatus: 'yes' }}
      />,
    );
    expect(screen.getByText('This member wants to meet people!')).toBeVisible();
    expect(screen.getByText('Cannot host currently')).toBeVisible();
    expect(screen.queryByText('Can host')).not.toBeInTheDocument();
  });

  it.each([
    ['yes', 'ada wants to meet people!'],
    ['maybe', 'ada is maybe up for meeting'],
    ['no', 'ada is too busy to meet people'],
  ] as const)('shows %s to visitors', (meetingStatus, message) => {
    render(
      <OffersPresentational
        isOwnOffer={false}
        isUserPublic={true}
        username="ada"
        offer={{ ...hostingOffer, meetingStatus }}
      />,
    );
    expect(screen.getByText(message)).toBeVisible();
    expect(screen.queryByRole('radiogroup')).not.toBeInTheDocument();
  });

  it.each([undefined, 'not-set'] as const)(
    'hides unanswered availability from visitors: %s',
    meetingStatus => {
      render(
        <OffersPresentational
          isOwnOffer={false}
          isUserPublic={true}
          offer={{ status: 'no', meetingStatus }}
        />,
      );
      expect(screen.queryByText(/meet people/)).not.toBeInTheDocument();
    },
  );

  it.each(['maybe', 'no'] as const)(
    'uses a generic member label without a username: %s',
    async meetingStatus => {
      render(
        <OffersPresentational
          isOwnOffer={false}
          isUserPublic={true}
          offer={{ status: 'no', meetingStatus, location: [51, 4] }}
        />,
      );
      expect(
        screen.getByText(
          meetingStatus === 'maybe'
            ? 'This member is maybe up for meeting'
            : 'This member is too busy to meet people',
        ),
      ).toBeVisible();
      if (meetingStatus === 'maybe') {
        expect(await screen.findByTestId('hosting-map')).toBeVisible();
      } else {
        expect(screen.queryByTestId('hosting-map')).toBeNull();
      }
    },
  );

  it.each([true, false])(
    'shows a meeting map without the hosting description (owner: %s)',
    async isOwnOffer => {
      render(
        <OffersPresentational
          isOwnOffer={isOwnOffer}
          isUserPublic={true}
          offer={{
            status: 'no',
            meetingStatus: 'yes',
            description: 'I can host',
            noOfferDescription: 'I am away from home.',
            location: [51, 4],
          }}
        />,
      );
      expect(screen.getByText('Approximate meeting location')).toBeVisible();
      expect(screen.getByText('Cannot host currently')).toBeVisible();
      expect(screen.getByText('I am away from home.')).toBeVisible();
      expect(screen.queryByText('I can host')).not.toBeInTheDocument();
      expect(
        screen.queryByText('Approximate hosting location'),
      ).not.toBeInTheDocument();
      const map = await screen.findByTestId('hosting-map');
      expect(map).toHaveAttribute('data-location', '[51,4]');
      expect(map).toHaveAttribute('data-height', '220');
      expect(map).toHaveAttribute('data-status', 'yes');
      expect(map).toHaveAttribute('data-type', 'meet');
      if (isOwnOffer) {
        expect(
          screen.getByRole('link', { name: 'Edit location' }),
        ).toHaveAttribute('href', '/offer/host#location');
      } else {
        expect(
          screen.queryByRole('link', { name: 'Edit location' }),
        ).not.toBeInTheDocument();
      }
    },
  );

  it.each([[undefined], [[51]]])(
    'omits a meeting map without valid coordinates: %s',
    location => {
      const offer: Offer = {
        status: 'no',
        meetingStatus: 'yes',
        // @ts-expect-error Exercise malformed coordinates received at runtime.
        location,
      };
      render(
        <OffersPresentational
          isOwnOffer={false}
          isUserPublic={true}
          offer={offer}
        />,
      );
      expect(screen.queryByTestId('hosting-map')).not.toBeInTheDocument();
    },
  );

  it('keeps the hosting map when the member also welcomes meetings', async () => {
    render(
      <OffersPresentational
        isOwnOffer={false}
        isUserPublic={true}
        offer={{ ...hostingOffer, meetingStatus: 'yes', location: [51, 4] }}
      />,
    );
    expect(screen.getByText('Approximate hosting location')).toBeVisible();
    expect(await screen.findByTestId('hosting-map')).toHaveAttribute(
      'data-type',
      'host',
    );
  });

  it('links the owner directly to the location editor', () => {
    render(
      <OffersPresentational
        isOwnOffer={true}
        isUserPublic={true}
        offer={{ ...hostingOffer, location: [51, 4] }}
      />,
    );
    expect(screen.getByText('Approximate hosting location')).toBeVisible();
    expect(screen.getByRole('link', { name: 'Edit location' })).toHaveAttribute(
      'href',
      '/offer/host#location',
    );
  });
  it.each(['yes', 'maybe'] as const)(
    'shows a compact map for status %s',
    async status => {
      render(
        <OffersPresentational
          isOwnOffer={false}
          isUserPublic={true}
          offer={{ ...hostingOffer, status, location: [51, 4] }}
        />,
      );
      const map = await screen.findByTestId('hosting-map');
      expect(map).toHaveAttribute('data-location', '[51,4]');
      expect(map).toHaveAttribute('data-height', '220');
      expect(map).toHaveAttribute('data-status', status);
      expect(map).toHaveAttribute('data-type', 'host');
    },
  );

  it('omits the map when the member is not hosting', () => {
    render(
      <OffersPresentational
        isOwnOffer={false}
        isUserPublic={true}
        offer={{ status: 'no', location: [51, 4] }}
      />,
    );
    expect(screen.queryByTestId('hosting-map')).not.toBeInTheDocument();
  });
  it('renders a hosting offer with description and guest count', () => {
    render(
      <OffersPresentational
        isOwnOffer={false}
        isUserPublic={true}
        username="alice"
        offer={hostingOffer}
      />,
    );

    expect(screen.getByText('Accommodation')).toBeInTheDocument();
    expect(screen.getByText('You are welcome to stay.')).toBeInTheDocument();
    expect(screen.getByText('At most 2 guests.')).toBeInTheDocument();
  });

  it('uses empty content and zero guests when optional hosting details are absent', () => {
    render(
      <OffersPresentational
        isOwnOffer={false}
        isUserPublic={true}
        username="alice"
        offer={{ status: 'yes' }}
      />,
    );

    expect(screen.getByText('No guests.')).toBeInTheDocument();
    expect(screen.getByText('Accommodation')).toBeInTheDocument();
  });

  it('renders owner edit action and no-guest copy for an active hosting offer', () => {
    render(
      <OffersPresentational
        isOwnOffer={true}
        isUserPublic={true}
        username="alice"
        offer={{
          status: 'maybe',
          description: 'I can host if dates work.',
          maxGuests: 0,
        }}
      />,
    );

    expect(
      screen.getByRole('link', { name: 'Modify hosting offer' }),
    ).toHaveAttribute('href', '/offer/host');
    expect(screen.getByText('No guests.')).toBeInTheDocument();
  });

  it('renders the not-hosting fallback for other members', () => {
    render(
      <OffersPresentational
        isOwnOffer={false}
        isUserPublic={true}
        username="alice"
        offer={{ status: 'no' }}
      />,
    );

    expect(
      screen.getByText('Sorry, user is not hosting currently.'),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('link', { name: 'Modify hosting offer' }),
    ).not.toBeInTheDocument();
  });

  it('renders a custom not-hosting explanation when one exists', () => {
    render(
      <OffersPresentational
        isOwnOffer={false}
        isUserPublic={true}
        username="alice"
        offer={{
          status: 'no',
          noOfferDescription: 'I am travelling this month.',
        }}
      />,
    );

    expect(screen.getByText('I am travelling this month.')).toBeInTheDocument();
    expect(
      screen.queryByText('Sorry, user is not hosting currently.'),
    ).not.toBeInTheDocument();
  });

  it('renders nothing when the user is neither public nor the owner', () => {
    const { container } = render(
      <OffersPresentational
        isOwnOffer={false}
        isUserPublic={false}
        username="alice"
        offer={{ status: 'yes' }}
      />,
    );

    expect(container).toBeEmptyDOMElement();
  });

  it.each([
    [undefined, '/offer/host?from=meet#location'],
    [[51.5, -0.12] as [number, number], '/offer/meet'],
  ])(
    'links owners to the appropriate route for location %j',
    (location, meetUrl) => {
      render(
        <OffersPresentational
          isOwnOffer={true}
          isUserPublic={true}
          username="alice"
          offer={{ status: 'no', location }}
        />,
      );

      expect(
        screen.getByRole('link', { name: 'Start hosting travellers' }),
      ).toHaveAttribute('href', '/offer/host?status=yes');
      expect(
        screen.getByRole('link', { name: 'Modify hosting offer' }),
      ).toHaveAttribute('href', '/offer/host');
      expect(screen.getByRole('link', { name: 'Meet people' })).toHaveAttribute(
        'href',
        meetUrl,
      );
    },
  );
});
