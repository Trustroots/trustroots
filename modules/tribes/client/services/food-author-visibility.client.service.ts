import http from '@trustroots/core/http-client';

export const FOOD_AUTHOR_VISIBILITY_TTL_MS = 5 * 60 * 1000;
const endpoint = '/api/nostr/author-visibility';
const MAX_AUTHOR_BATCH_SIZE = 20;

export async function fetchVisibleFoodAuthors(
  pubkeys: string[],
  signal?: AbortSignal,
): Promise<string[]> {
  const authors = [
    ...new Set(
      pubkeys
        .map(pubkey => pubkey.toLowerCase())
        .filter(pubkey => /^[0-9a-f]{64}$/.test(pubkey)),
    ),
  ];
  const visible = new Set<string>();

  for (let index = 0; index < authors.length; index += MAX_AUTHOR_BATCH_SIZE) {
    const batch = authors.slice(index, index + MAX_AUTHOR_BATCH_SIZE);
    const query = new URLSearchParams();
    batch.forEach(pubkey => query.append('pubkey', pubkey));
    const { data: result } = await http.get<unknown>(`${endpoint}?${query}`, {
      signal,
    });
    if (
      !result ||
      typeof result !== 'object' ||
      !('linkedPubkeys' in result) ||
      !Array.isArray(result.linkedPubkeys) ||
      !('pubkeys' in result) ||
      !Array.isArray(result.pubkeys)
    ) {
      throw new Error('Invalid food author visibility response');
    }

    const linked = new Set(
      result.linkedPubkeys
        .filter((pubkey): pubkey is string => typeof pubkey === 'string')
        .map(pubkey => pubkey.toLowerCase()),
    );
    const publicAuthors = new Set(
      result.pubkeys
        .filter((pubkey): pubkey is string => typeof pubkey === 'string')
        .map(pubkey => pubkey.toLowerCase()),
    );
    batch.forEach(pubkey => {
      if (!linked.has(pubkey) || publicAuthors.has(pubkey)) visible.add(pubkey);
    });
  }

  return authors.filter(pubkey => visible.has(pubkey));
}
