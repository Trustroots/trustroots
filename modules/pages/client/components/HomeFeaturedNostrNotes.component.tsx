import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { listFeaturedNostrNotes } from '@/modules/core/client/api/featured-nostr-notes.api';
import FeaturedNostrNoteContent from '@/modules/core/client/components/FeaturedNostrNote.component';
import type { FeaturedNostrNote } from '@/modules/core/shared/featured-nostr-notes.mts';
import type { PageTranslator } from '../types';

export default function HomeFeaturedNostrNotes({
  initialNotes,
}: {
  initialNotes?: FeaturedNostrNote[];
}) {
  const { t: rawT } = useTranslation('pages');
  const t = rawT as unknown as PageTranslator;
  const [fetchedNotes, setFetchedNotes] = useState<FeaturedNostrNote[]>([]);
  const notes = initialNotes ?? fetchedNotes;

  useEffect(() => {
    if (initialNotes !== undefined) return;
    const controller = new AbortController();
    listFeaturedNostrNotes(controller.signal).then(setFetchedNotes, () => {});
    return () => controller.abort();
  }, [initialNotes]);

  if (!notes.length) return null;

  return (
    <section
      className="home-updates"
      aria-labelledby="home-featured-nostr-notes"
    >
      <div className="tw:page-container home-updates-layout">
        <h2 id="home-featured-nostr-notes">{t('Trustroots updates')}</h2>
        {notes.map(note => (
          <article key={note.id}>
            <FeaturedNostrNoteContent note={note} />
          </article>
        ))}
      </div>
    </section>
  );
}
