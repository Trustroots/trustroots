import React from 'react';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { deferred } from '@/testutils/client/deferred.testutil';
import { renderWithQueries as render } from '@/testutils/client/query.testutil';
import Offers from '@/modules/offers/client/components/Offers.component';
import { getOffers, updateOffer } from '@/modules/offers/client/api/offers.api';
import type { OfferPayload } from '@/modules/offers/shared/offer';

vi.mock('@/modules/offers/client/api/offers.api');
vi.mock('@/modules/offers/client/components/OfferLocation.component', () => ({
  default: function MockOfferLocation() {
    return <div data-testid="location-map" />;
  },
}));
const getOffersMock = vi.mocked(getOffers);
const updateOfferMock = vi.mocked(updateOffer);
const offer: OfferPayload = {
  _id: 'offer-1',
  type: 'host',
  user: 'member-1',
  status: 'no',
  location: [51, 4],
};
const owner = { _id: 'member-1', public: true, username: 'ada' };

beforeEach(() => {
  vi.resetAllMocks();
  getOffersMock.mockResolvedValue([offer]);
  updateOfferMock.mockResolvedValue({ message: 'Offer saved.' });
});

it('leaves Not set unselected and saves the three explicit states without changing hosting', async () => {
  render(<Offers authUser={owner} profile={owner} />);
  const group = await screen.findByRole('radiogroup');
  for (const label of ['Yes', 'Maybe', 'No']) {
    expect(within(group).getByRole('radio', { name: label })).not.toBeChecked();
  }
  expect(
    screen.queryByRole('radio', { name: 'Not set' }),
  ).not.toBeInTheDocument();
  for (const [label, meetingStatus] of [
    ['Yes', 'yes'],
    ['Maybe', 'maybe'],
    ['No', 'no'],
  ] as const) {
    fireEvent.click(screen.getByRole('radio', { name: label }));
    await waitFor(() => {
      const radio = screen.getByRole('radio', { name: label });
      expect(radio).toBeChecked();
      expect(radio).toBeEnabled();
    });
    expect(updateOfferMock).toHaveBeenLastCalledWith('offer-1', {
      meetingStatus,
      location: [51, 4],
    });
    expect(screen.getByText('Cannot host currently')).toBeVisible();
  }
});

it('leaves all choices unchecked for a stored not-set status', async () => {
  getOffersMock.mockResolvedValue([{ ...offer, meetingStatus: 'not-set' }]);
  render(<Offers authUser={owner} profile={owner} />);

  const group = await screen.findByRole('radiogroup');
  for (const label of ['Yes', 'Maybe', 'No']) {
    expect(within(group).getByRole('radio', { name: label })).not.toBeChecked();
  }
  expect(
    screen.queryByRole('radio', { name: 'Not set' }),
  ).not.toBeInTheDocument();
});

it('keeps the old value on failure and permits retry', async () => {
  getOffersMock.mockResolvedValue([{ ...offer, meetingStatus: 'maybe' }]);
  updateOfferMock.mockRejectedValueOnce(new Error('offline'));
  render(<Offers authUser={owner} profile={owner} />);
  fireEvent.click(await screen.findByRole('radio', { name: 'Yes' }));
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'Could not save meeting availability',
  );
  expect(screen.getByRole('radio', { name: 'Yes' })).not.toBeChecked();
  expect(screen.getByRole('radio', { name: 'Maybe' })).toBeChecked();
  expect(screen.getByRole('radio', { name: 'No' })).not.toBeChecked();
  fireEvent.click(screen.getByRole('radio', { name: 'Yes' }));
  await waitFor(() =>
    expect(screen.getByRole('radio', { name: 'Yes' })).toBeChecked(),
  );
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
});

it('disables controls and prevents duplicate writes while saving', async () => {
  const save = deferred<{ message: 'Offer saved.' }>();
  updateOfferMock.mockReturnValue(save.promise);
  render(<Offers authUser={owner} profile={owner} />);
  fireEvent.click(await screen.findByRole('radio', { name: 'Maybe' }));
  fireEvent.click(screen.getByRole('radio', { name: 'Yes' }));
  expect(await screen.findByRole('status')).toHaveTextContent('Saving');
  expect(screen.getByRole('radio', { name: 'Yes' })).toBeDisabled();
  expect(updateOfferMock).toHaveBeenCalledTimes(1);

  save.resolve({ message: 'Offer saved.' });
  await waitFor(() => {
    expect(screen.getByRole('radio', { name: 'Maybe' })).toBeChecked();
    expect(screen.getByRole('radio', { name: 'Yes' })).toBeEnabled();
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });
});

it('shows visitors only the saved status, without editing controls', async () => {
  getOffersMock.mockResolvedValue([{ ...offer, meetingStatus: 'maybe' }]);
  const visitor = { _id: 'visitor', public: true };
  render(<Offers authUser={visitor} profile={owner} />);

  expect(await screen.findByText('ada is maybe up for meeting')).toBeVisible();
  expect(screen.queryByRole('radio')).not.toBeInTheDocument();
  expect(updateOfferMock).not.toHaveBeenCalled();
});

const legacyOffer: OfferPayload = {
  ...offer,
  // @ts-expect-error Legacy offers may have no location.
  location: undefined,
};

it.each<[string, OfferPayload[]]>([
  ['no offer', []],
  ['no offer id', [{ ...offer, _id: '' }]],
  ['no location', [legacyOffer]],
  ['invalid coordinates', [{ ...offer, location: [91, 4] }]],
])('directs owners with %s to set a location', async (_, offers) => {
  getOffersMock.mockResolvedValue(offers);
  render(<Offers authUser={owner} profile={owner} />);

  expect(
    await screen.findByRole('link', {
      name: /Set your location and availability/,
    }),
  ).toHaveAttribute('href', '/offer/host?from=meet#location');
  expect(screen.queryByRole('radio')).not.toBeInTheDocument();
  expect(updateOfferMock).not.toHaveBeenCalled();
});
