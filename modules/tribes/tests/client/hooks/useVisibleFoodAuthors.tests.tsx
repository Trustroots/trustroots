import React from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import {
  fetchVisibleFoodAuthors,
  FOOD_AUTHOR_VISIBILITY_TTL_MS,
} from '@/modules/tribes/client/services/food-author-visibility.client.service';
import { useVisibleFoodAuthors } from '@/modules/tribes/client/hooks/useVisibleFoodAuthors';

vi.mock(
  '@/modules/tribes/client/services/food-author-visibility.client.service',
  () => ({
    FOOD_AUTHOR_VISIBILITY_TTL_MS: 5 * 60 * 1000,
    fetchVisibleFoodAuthors: vi.fn(),
  }),
);

beforeEach(() => vi.clearAllMocks());

function renderVisibilityHook(
  queryClient: QueryClient,
  items: { pubkey: string }[],
) {
  return renderHook(() => useVisibleFoodAuthors(items), {
    wrapper: ({ children }) => (
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    ),
  });
}

it('normalises and deduplicates authors, then returns the server-visible keys', async () => {
  const key = 'ab'.repeat(32);
  vi.mocked(fetchVisibleFoodAuthors).mockResolvedValue([key]);
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const { result } = renderVisibilityHook(queryClient, [
    { pubkey: key.toUpperCase() },
    { pubkey: key },
    { pubkey: 'invalid' },
  ]);
  expect(result.current).toBeUndefined();
  await waitFor(() => expect(result.current).toEqual([key]));
  expect(fetchVisibleFoodAuthors).toHaveBeenCalledWith(
    [key],
    expect.any(AbortSignal),
  );
  queryClient.clear();
});

it('hides expired cached visibility data when its refresh fails', async () => {
  const key = 'cd'.repeat(32);
  const queryKey = ['food-circle-visible-authors', [key]];
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  queryClient.setQueryData(queryKey, [key], {
    updatedAt: Date.now() - FOOD_AUTHOR_VISIBILITY_TTL_MS - 1,
  });
  vi.mocked(fetchVisibleFoodAuthors).mockRejectedValue(new Error('offline'));
  const { result } = renderVisibilityHook(queryClient, [{ pubkey: key }]);
  expect(result.current).toBeUndefined();
  await waitFor(() =>
    expect(fetchVisibleFoodAuthors).toHaveBeenCalledWith(
      [key],
      expect.any(AbortSignal),
    ),
  );
  queryClient.clear();
});

it('hides mounted cached visibility data when its timed refresh fails', async () => {
  vi.useFakeTimers();
  try {
    const key = 'ef'.repeat(32);
    vi.mocked(fetchVisibleFoodAuthors)
      .mockResolvedValueOnce([key])
      .mockRejectedValue(new Error('offline'));
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const { result, unmount } = renderVisibilityHook(queryClient, [
      { pubkey: key },
    ]);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(result.current).toEqual([key]);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(FOOD_AUTHOR_VISIBILITY_TTL_MS + 1);
    });
    await waitFor(() => expect(result.current).toBeUndefined());
    expect(fetchVisibleFoodAuthors).toHaveBeenCalledTimes(2);
    unmount();
    queryClient.clear();
  } finally {
    vi.useRealTimers();
  }
});
it('skips visibility requests when there are no valid authors', () => {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const { result } = renderVisibilityHook(queryClient, [{ pubkey: 'invalid' }]);
  expect(result.current).toBeUndefined();
  expect(fetchVisibleFoodAuthors).not.toHaveBeenCalled();
  queryClient.clear();
});
