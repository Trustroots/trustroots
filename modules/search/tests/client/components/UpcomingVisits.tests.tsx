import { deferred } from '@/testutils/client/deferred.testutil';
import React from 'react';
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import UpcomingVisits from '../../../client/components/UpcomingVisits';
import http from '@trustroots/core/http-client';

vi.mock('@trustroots/core/http-client', () => ({
  default: { get: vi.fn(), post: vi.fn(), delete: vi.fn() },
}));
const point = { lat: 12, lng: 34 };
const city = {
  name: 'Example Bay',
  placeId: 'place.example',
  centre: point,
  bounds: { northEast: point, southWest: point },
};
const trip = {
  _id: 'example',
  arrival: '2030-04-12',
  departure: '2030-04-16',
  destination: city.name,
  own: false,
  user: { username: 'visitor', displayName: 'Rowan' },
};
const get = vi.mocked(http.get);
const button = (name: string) => screen.getByRole('button', { name });
function open() {
  render(<UpcomingVisits city={city} />);
  fireEvent.click(button('Upcoming visits to Example Bay'));
}
function fill(label: string, value: string) {
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
}
beforeEach(() => {
  vi.resetAllMocks();
  get.mockResolvedValue({ data: [] });
});
it('searches by selected city and hosting dates, retries failures and opens private messages', async () => {
  get
    .mockRejectedValueOnce(new Error())
    .mockResolvedValueOnce({ data: [trip] });
  open();
  fireEvent.click(await screen.findByRole('button', { name: 'Try again' }));
  expect(
    await screen.findByRole('link', { name: 'Message Rowan' }),
  ).toHaveAttribute('href', '/messages/visitor');
  expect(screen.getByRole('link', { name: 'Rowan' })).toHaveAttribute(
    'href',
    '/profile/visitor',
  );
  fill('From', '2030-04-14');
  fill('Until', '2030-04-13');
  expect(screen.getByRole('alert')).toHaveTextContent('Choose an end date');
  fill('Until', '2030-04-15');
  expect(
    await screen.findByText('No published visits match these dates.'),
  ).toBeVisible();
  expect(get).toHaveBeenLastCalledWith(
    '/api/public-trips',
    expect.objectContaining({
      params: {
        placeId: city.placeId,
        from: '2030-04-14',
        until: '2030-04-15',
      },
    }),
  );
});
it('requires explicit publication, supports cancellation and lets the owner withdraw', async () => {
  open();
  await screen.findByText('No published visits match these dates.');
  fireEvent.click(button('Add my visit'));
  fill('Arrival', trip.arrival);
  fireEvent.click(button('Cancel'));
  expect(http.post).not.toHaveBeenCalled();
  fireEvent.click(button('Add my visit'));
  expect(screen.getByLabelText('Arrival')).toHaveValue('');
  fill('Arrival', trip.arrival);
  fill('Departure', trip.departure);
  expect(screen.getByText(/Signed-in members can see/)).toBeVisible();
  vi.mocked(http.post)
    .mockRejectedValueOnce(new Error())
    .mockResolvedValueOnce({});
  fireEvent.click(button('Publish visit'));
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'Could not publish',
  );
  get.mockResolvedValueOnce({
    data: [{ ...trip, own: true, user: { username: 'visitor' } }],
  });
  fireEvent.click(button('Publish visit'));
  expect(await screen.findByText('Your visit is published.')).toBeVisible();
  expect(http.post).toHaveBeenCalledWith('/api/public-trips', {
    placeId: city.placeId,
    destination: city.name,
    ...point,
    arrival: trip.arrival,
    departure: trip.departure,
  });
  vi.mocked(http.delete)
    .mockRejectedValueOnce(new Error())
    .mockResolvedValueOnce({});
  fireEvent.click(
    await screen.findByRole('button', { name: 'Withdraw my visit' }),
  );
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'Could not withdraw',
  );
  fireEvent.click(button('Withdraw my visit'));
  expect(
    await screen.findByText('Your visit has been withdrawn.'),
  ).toBeVisible();
  expect(http.delete).toHaveBeenCalledWith('/api/public-trips/example');
});
it.each([true, false])(
  'discards late responses after the panel closes (%s)',
  async success => {
    const request = deferred<{ data: unknown[] }>();
    get.mockReturnValueOnce(request.promise);
    open();
    expect(screen.getByRole('status')).toHaveTextContent('Loading visits');
    fireEvent.click(button('Upcoming visits to Example Bay'));
    await act(async () => {
      if (success) request.resolve({ data: [trip] });
      else request.reject(new Error());
    });
    await waitFor(() => expect(screen.queryByRole('link')).toBeNull());
  },
);
