import { api } from './http-client';
import type { FeaturedNostrNote } from '../../shared/featured-nostr-notes.mts';

export async function listFeaturedNostrNotes(signal?: AbortSignal) {
  return api.get<FeaturedNostrNote[]>('/api/nostr/featured-notes', { signal });
}
