import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  fetchVisibleFoodAuthors,
  FOOD_AUTHOR_VISIBILITY_TTL_MS,
} from '../services/food-author-visibility.client.service';

export function useVisibleFoodAuthors(items: { pubkey: string }[]) {
  const authors = useMemo(
    () =>
      [
        ...new Set(
          items
            .map(item => item.pubkey.toLowerCase())
            .filter(pubkey => /^[0-9a-f]{64}$/.test(pubkey)),
        ),
      ].sort(),
    [items],
  );
  const { data, dataUpdatedAt } = useQuery({
    queryKey: ['food-circle-visible-authors', authors],
    queryFn: ({ signal }) => fetchVisibleFoodAuthors(authors, signal),
    enabled: authors.length > 0,
    staleTime: FOOD_AUTHOR_VISIBILITY_TTL_MS,
    refetchInterval: FOOD_AUTHOR_VISIBILITY_TTL_MS,
  });
  return dataUpdatedAt > Date.now() - FOOD_AUTHOR_VISIBILITY_TTL_MS
    ? data
    : undefined;
}
