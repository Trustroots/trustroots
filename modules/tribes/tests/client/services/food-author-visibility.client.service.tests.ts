import http from '@trustroots/core/http-client';
import { fetchVisibleFoodAuthors } from '@/modules/tribes/client/services/food-author-visibility.client.service';

vi.mock('@trustroots/core/http-client', () => ({
  __esModule: true,
  default: { get: vi.fn() },
}));

beforeEach(() => vi.clearAllMocks());

it('filters linked private authors and keeps public or unlinked authors in batches of 20', async () => {
  const keys = Array.from({ length: 21 }, (_, index) =>
    (index + 1).toString(16).padStart(64, '0'),
  );
  vi.mocked(http.get)
    .mockResolvedValueOnce({
      data: {
        linkedPubkeys: [keys[0], keys[1]],
        pubkeys: [keys[0]],
      },
    })
    .mockResolvedValueOnce({
      data: { linkedPubkeys: [], pubkeys: [] },
    });
  const controller = new AbortController();

  await expect(
    fetchVisibleFoodAuthors(keys, controller.signal),
  ).resolves.toEqual(keys.filter((_, index) => index !== 1));
  expect(
    vi.mocked(http.get).mock.calls.map(([path, config]) => {
      const url = new URL(path, 'https://example.test');
      expect(url.pathname).toBe('/api/nostr/author-visibility');
      expect(config?.signal).toBe(controller.signal);
      return url.searchParams.getAll('pubkey');
    }),
  ).toEqual([keys.slice(0, 20), keys.slice(20)]);
});

it('normalises and deduplicates author keys while skipping invalid values', async () => {
  const key = 'ab'.repeat(32);
  vi.mocked(http.get).mockResolvedValueOnce({
    data: { linkedPubkeys: [], pubkeys: [] },
  });
  await expect(
    fetchVisibleFoodAuthors([key.toUpperCase(), key, 'invalid']),
  ).resolves.toEqual([key]);
  expect(http.get).toHaveBeenCalledTimes(1);
});

it('does not request visibility when no valid authors are present', async () => {
  await expect(fetchVisibleFoodAuthors(['invalid'])).resolves.toEqual([]);
  expect(http.get).not.toHaveBeenCalled();
});

it('rejects invalid visibility responses and propagates lookup failures', async () => {
  const key = 'cd'.repeat(32);
  vi.mocked(http.get)
    .mockResolvedValueOnce({ data: { pubkeys: [] } })
    .mockRejectedValueOnce(new Error('offline'));
  await expect(fetchVisibleFoodAuthors([key])).rejects.toThrow(
    'Invalid food author visibility response',
  );
  await expect(fetchVisibleFoodAuthors([key])).rejects.toThrow('offline');
});

it('ignores malformed non-string author values returned by the endpoint', async () => {
  const key = 'ef'.repeat(32);
  vi.mocked(http.get).mockResolvedValueOnce({
    data: {
      linkedPubkeys: [42],
      pubkeys: [null],
    },
  });
  await expect(fetchVisibleFoodAuthors([key])).resolves.toEqual([key]);
});
