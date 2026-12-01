import React from 'react';
import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import type { Event } from 'nostr-tools';
import { renderWithQueries } from '@/testutils/client/query.testutil';
import FoodConversation from '@/modules/tribes/client/components/FoodConversation';
import { useCircleMapEvents } from '@/modules/tribes/client/hooks/useCircleMapEvents';
import { useVisibleFoodAuthors } from '@/modules/tribes/client/hooks/useVisibleFoodAuthors';
import { publishFoodEvent } from '@/modules/tribes/client/services/food-post.client.service';
import '@/config/client/i18n';
vi.mock('@/modules/tribes/client/hooks/useCircleMapEvents');
vi.mock('@/modules/tribes/client/hooks/useVisibleFoodAuthors');
vi.mock('@/modules/tribes/client/services/food-post.client.service');
const author = 'ab'.repeat(32);
const circle = ['l', 'foodsharing', 'trustroots-circle'];
function message(
  content: string,
  tags: string[][],
  kind = 30397,
  created_at = 1,
) {
  return {
    id: content,
    kind,
    content,
    tags,
    created_at,
    pubkey: author,
  } as Event;
}
it('reads circle messages and publishes a signed circle message after a retry', async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  try {
    const incoming = [
      message('A', [circle], 30397, 2),
      message('B', [circle]),
      message('hidden', [circle, ['expiration', '1']]),
      message('', [circle]),
      message('location', [circle, ['l', 'example', 'open-location-code']]),
      message('location namespace', [circle, ['L', 'open-location-code']]),
      message('unrelated', [['l', 'other', 'trustroots-circle']]),
      message('comment', [circle], 1111),
    ];
    vi.mocked(useCircleMapEvents).mockReturnValue({
      state: 'ready',
      events: incoming,
    });
    vi.mocked(useVisibleFoodAuthors).mockReturnValue([author]);
    const { rerender, unmount } = renderWithQueries(
      <FoodConversation thread={{ kind: 'circle' }} onClose={vi.fn()} />,
    );
    expect(
      screen
        .getAllByRole('listitem')
        .map(item => item.querySelector('p')?.textContent),
    ).toEqual(['B', 'A']);
    const send = async (value: string) => {
      fireEvent.change(screen.getByLabelText('Public message'), {
        target: { value },
      });
      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: 'Send message' }));
      });
    };
    await send('nsec1example');
    expect(screen.getByRole('alert')).toHaveTextContent('private keys');
    await send('   ');
    expect(publishFoodEvent).not.toHaveBeenCalled();
    vi.mocked(publishFoodEvent).mockRejectedValueOnce(Error('declined'));
    await send('Hello');
    expect(screen.getByLabelText('Public message')).toHaveValue('Hello');
    const reply = message('Hello', [circle], 30397, 3);
    vi.mocked(publishFoodEvent).mockResolvedValueOnce(reply);
    await send('Hello');
    expect(publishFoodEvent).toHaveBeenLastCalledWith(
      expect.objectContaining({
        kind: 30397,
        tags: expect.arrayContaining([circle]),
      }),
    );
    expect(screen.getByText('Hello')).toBeVisible();
    vi.mocked(useCircleMapEvents).mockReturnValue({
      state: 'ready',
      events: [...incoming, reply],
    });
    rerender(
      <FoodConversation thread={{ kind: 'circle' }} onClose={vi.fn()} />,
    );
    expect(screen.getAllByText('Hello')).toHaveLength(1);
    await act(() => vi.advanceTimersByTimeAsync(1000));
    unmount();
  } finally {
    vi.useRealTimers();
  }
});
it('threads public NIP-22 comments under their original listing', async () => {
  const thread = {
    kind: 'listing' as const,
    id: 'root',
    pubkey: author,
    title: 'Community fridge',
  };
  const tags = [
    ['E', 'root'],
    ['K', '30397'],
  ];
  const events = [
    message('Here', tags, 1111),
    message('Other', [['E', 'elsewhere']], 1111),
    message(
      'Wrong kind',
      [
        ['E', 'root'],
        ['K', '1'],
      ],
      1111,
    ),
    message('Wrong event', tags),
  ];
  vi.mocked(useCircleMapEvents).mockReturnValue({ state: 'error', events });
  vi.mocked(useVisibleFoodAuthors).mockReturnValue(undefined);
  const { rerender } = renderWithQueries(
    <FoodConversation thread={thread} onClose={vi.fn()} />,
  );
  expect(
    screen.getByText('The conversation could not be loaded.'),
  ).toBeVisible();
  vi.mocked(useCircleMapEvents).mockReturnValue({ state: 'ready', events });
  vi.mocked(useVisibleFoodAuthors).mockReturnValue([]);
  rerender(<FoodConversation thread={thread} onClose={vi.fn()} />);
  expect(screen.getByText('No messages yet.')).toBeVisible();
  vi.mocked(useVisibleFoodAuthors).mockReturnValue([author]);
  rerender(<FoodConversation thread={thread} onClose={vi.fn()} />);
  expect(screen.getByText('Here')).toBeVisible();
  expect(screen.queryByText('Other')).toBeNull();
  vi.mocked(publishFoodEvent).mockResolvedValueOnce(
    message('Posted', tags, 1111),
  );
  fireEvent.change(screen.getByLabelText('Public message'), {
    target: { value: 'Posted' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Send message' }));
  await waitFor(() => expect(screen.getByText('Posted')).toBeVisible());
  expect(publishFoodEvent).toHaveBeenCalledWith(
    expect.objectContaining({
      kind: 1111,
      tags: expect.arrayContaining([
        ['E', 'root', 'wss://relay.trustroots.org', author],
        ['k', '30397'],
      ]),
    }),
  );
});
