import React from 'react';
import { act, fireEvent, screen } from '@testing-library/react';
import type { Event } from 'nostr-tools';
import { renderWithQueries } from '@/testutils/client/query.testutil';
import '@/config/client/i18n';
import FoodsharingMap from '@/modules/tribes/client/components/FoodsharingMap';
import type CircleLocationMap from '@/modules/tribes/client/components/CircleLocationMap';
import { useCircleMapEvents } from '@/modules/tribes/client/hooks/useCircleMapEvents';
import { useVisibleFoodAuthors } from '@/modules/tribes/client/hooks/useVisibleFoodAuthors';

vi.mock('@/modules/tribes/client/hooks/useCircleMapEvents');
vi.mock('@/modules/tribes/client/hooks/useVisibleFoodAuthors');
vi.mock('@/modules/core/client/react-app/app-context', () => ({
  useSettings: () => ({}),
}));
vi.mock('@/modules/tribes/client/components/CircleLocationMap', () => ({
  default: (props: React.ComponentProps<typeof CircleLocationMap>) => (
    <section data-map-state={props.state}>
      {props.locations.map(item => (
        <article key={item.id}>{JSON.stringify(item)}</article>
      ))}
      {props.controls}
      {props.children}
      {props.attribution}
    </section>
  ),
}));

const circleTag = ['l', 'foodsharing', 'trustroots-circle'];
const areaTag = ['l', '8FVC9G8F+5W', 'open-location-code'];
function note(id: string, tags: string[][], content = id, overrides = {}) {
  return {
    kind: 30397,
    pubkey: 'visible',
    id,
    tags,
    content,
    ...overrides,
  } as Event;
}

it('keeps the map loading until food author visibility is known', () => {
  vi.mocked(useCircleMapEvents).mockReturnValue({
    state: 'ready',
    events: [note('listing', [circleTag, areaTag])],
  });
  vi.mocked(useVisibleFoodAuthors).mockReturnValue(undefined);
  renderWithQueries(<FoodsharingMap />);
  expect(document.querySelector('[data-map-state="loading"]')).not.toBeNull();
});

it('maps public areas, honours visibility and expiration, and omits chat and invalid listings', async () => {
  const expiry = Math.floor(Date.now() / 1000) + 60;
  vi.mocked(useVisibleFoodAuthors).mockReturnValue(['visible']);
  vi.mocked(useCircleMapEvents).mockReturnValue({
    state: 'ready',
    events: [
      note(
        'surplus',
        [
          circleTag,
          areaTag,
          ['expiration', String(expiry)],
          ['t', 'food-vegan'],
          ['l', 'popup', 'org.trustroots:food-circle:type'],
          ['l', 'free', 'org.trustroots:food-circle:cost'],
        ],
        'Fruit\nBring a bag.',
      ),
      note(
        'fridge',
        [['t', 'foodsharing'], areaTag, ['title', 'Community fridge']],
        'Open daily.',
      ),
      note('request', [circleTag, areaTag, ['t', 'food-request']]),
      note('donations', [
        circleTag,
        areaTag,
        ['l', 'dumpsterdivers', 'trustroots-circle'],
        ['l', 'donation', 'org.trustroots:food-circle:cost'],
      ]),
      note('private', [circleTag, areaTag], 'Hidden', { pubkey: 'hidden' }),
      note('expired', [circleTag, areaTag, ['expiration', '1']]),
      note('bad date', [circleTag, areaTag, ['expiration', 'invalid']]),
      note('chat', [circleTag]),
      note('unsafe-code', [circleTag, ['l', 'invalid', 'open-location-code']]),
      note('other circle', [['l', 'foodsharing', 'other'], areaTag]),
      note('mirror', [circleTag, areaTag], 'mirror', { kind: 30398 }),
      note('empty', [circleTag, areaTag], ' '),
    ],
  });
  vi.useFakeTimers({ shouldAdvanceTime: true });
  try {
    const { unmount } = renderWithQueries(<FoodsharingMap />);
    const items = await screen.findAllByRole('article');
    expect(items.map(item => JSON.parse(item.textContent!))).toEqual([
      expect.objectContaining({
        name: 'Fruit',
        details: ['Bring a bag.'],
        facts: [{ label: 'Approximate area', value: areaTag[1] }],
      }),
      expect.objectContaining({
        name: 'Community fridge',
        details: ['Open daily.'],
      }),
      expect.objectContaining({
        name: 'request',
        details: [],
        latitude: expect.closeTo(47.3654, 3),
        longitude: expect.closeTo(8.5248, 3),
      }),
    ]);
    expect(screen.getByText(/vegan · Until/)).toBeVisible();
    expect(useVisibleFoodAuthors).toHaveBeenCalled();
    expect(screen.getByRole('link')).toHaveAttribute(
      'href',
      '/circles/foodsharing',
    );
    await act(() => vi.advanceTimersByTimeAsync(60_000));
    expect(screen.getAllByRole('article')).toHaveLength(2);
    fireEvent.change(screen.getByLabelText('Food type'), {
      target: { value: 'dumpster' },
    });
    expect(screen.queryAllByRole('article')).toHaveLength(0);
    fireEvent.click(screen.getByLabelText('Free food only'));
    expect(screen.getByRole('article')).toHaveTextContent('donations');
    expect(
      screen.getByRole('heading', { name: 'Food listings' }),
    ).toBeVisible();
    unmount();
  } finally {
    vi.useRealTimers();
  }
});

it('manages device-local listings, publication and conversations on the food page', async () => {
  const service =
    await import('@/modules/tribes/client/services/food-post.client.service');
  const draft = service.createFoodDraft({
    type: 'fridge',
    cost: 'free',
    diet: '',
    details: 'Nearby fridge',
    area: '8FVC9G8F+',
    hours: 4,
  });
  draft.created_at -= 24 * 3600;
  draft.tags = draft.tags.map(([key, value, ...rest]) =>
    key === 'expiration'
      ? [key, String(Number(value) - 24 * 3600), ...rest]
      : [key, value, ...rest],
  );
  localStorage.clear();
  service.saveFoodDraft(draft);
  vi.mocked(useCircleMapEvents).mockReturnValue({ state: 'ready', events: [] });
  vi.mocked(useVisibleFoodAuthors).mockReturnValue(['visible']);
  const publish = vi
    .spyOn(service, 'publishFoodDraft')
    .mockRejectedValueOnce(Error('declined'));
  const { rerender } = renderWithQueries(<FoodsharingMap />);
  fireEvent.click(await screen.findByText('Publish to Food Circle'));
  expect(await screen.findByText(/Publication was unsuccessful/)).toBeVisible();
  const publishedAt = Math.floor(Date.now() / 1000);
  const remote = {
    ...draft,
    id: 'published',
    pubkey: 'visible',
    created_at: publishedAt,
    tags: draft.tags.map(([key, value, ...rest]) =>
      key === 'expiration'
        ? [key, String(publishedAt + 4 * 3600), ...rest]
        : [key, value, ...rest],
    ),
  } as unknown as Event;
  publish.mockResolvedValueOnce(remote);
  fireEvent.click(screen.getByText('Publish to Food Circle'));
  expect(await screen.findByText('Published to Food Circle.')).toBeVisible();
  expect(service.readFoodDrafts()).toHaveLength(0);
  vi.mocked(useCircleMapEvents).mockReturnValue({
    state: 'ready',
    events: [remote],
  });
  rerender(<FoodsharingMap />);
  fireEvent.click(await screen.findByText('Listing conversation'));
  expect(screen.getByRole('dialog', { name: 'Nearby fridge' })).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Close' }));
  fireEvent.click(screen.getByText('Foodsharing chat'));
  expect(
    screen.getByRole('dialog', { name: 'Foodsharing chat' }),
  ).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Close' }));
  fireEvent.click(screen.getByText('Share or request food'));
  fireEvent.click(screen.getByRole('button', { name: 'Close' }));
  fireEvent.click(screen.getByText('Share or request food'));
  fireEvent.change(screen.getByLabelText('Details'), {
    target: { value: 'Fresh apples' },
  });
  fireEvent.change(screen.getByLabelText('Public Plus Code'), {
    target: { value: '8FVC9G8F+' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Save on this device' }));
  expect(await screen.findByText('Only on this device')).toBeVisible();
  fireEvent.click(screen.getByText('Remove draft'));
  expect(service.readFoodDrafts()).toHaveLength(0);
  service.saveFoodDraft(draft);
  act(() => window.dispatchEvent(new StorageEvent('storage')));
  expect(await screen.findByText('Only on this device')).toBeVisible();
  localStorage.clear();
});
