import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  nostrService,
  AUTHOR_VISIBILITY_CACHE_TTL_MS,
} from '@/modules/core/client/services/nostr.client.service';
export function useVisibleFoodAuthors(items: { pubkey: string }[]) {
  const authors = useMemo(
    () => [...new Set(items.map(item => item.pubkey).filter(Boolean))].sort(),
    [items],
  );
  return useQuery({
    queryKey: ['food-circle-visible-authors', authors],
    queryFn: async () =>
      (
        await nostrService.filterCommunityNotesByAuthorVisibility(
          authors.map(pubkey => ({ pubkey })),
        )
      ).map(note => note.pubkey),
    refetchInterval: AUTHOR_VISIBILITY_CACHE_TTL_MS,
  }).data;
}
