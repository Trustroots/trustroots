import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Button } from '@trustroots/ui/Button';

import { read } from '../api/experiences.api';
import Experience from './read-experiences/Experience';

type Cards = ReadonlyMap<string, () => React.ReactNode>;

export default function PendingAuthoredExperiences({
  userId,
  received,
  renderContact,
  children,
}: {
  userId: string;
  received?: Cards;
  renderContact?: (memberId: string) => React.ReactNode;
  children?: (
    section: React.ReactNode,
    cards: Cards,
    loaded: boolean,
  ) => React.ReactNode;
}) {
  const { t } = useTranslation('experiences');
  const { data, isError, refetch } = useQuery({
    queryKey: ['pending-authored-experiences', userId],
    queryFn: () => read({ userTo: userId, view: 'pending-authored' }),
    retry: false,
  });

  // The other member on an outgoing experience is the recipient. A paired
  // reply is already part of the received card for that member.
  const cards = new Map<string, () => React.ReactNode>();
  if (data && !isError) {
    for (const experience of [...data].reverse()) {
      const memberId = experience.userTo._id;
      if (received?.has(memberId)) continue;
      cards.set(memberId, () => (
        <Experience
          key={experience._id}
          experience={experience}
          onReceiverProfile={false}
          showPendingRecipient
        >
          {renderContact?.(memberId)}
        </Experience>
      ));
    }
  }

  const section = isError ? (
    <p role="alert">
      {t('Could not load the experiences you shared that are still private.')}{' '}
      <Button size="sm" onClick={() => void refetch()}>
        {t('Try again')}
      </Button>
    </p>
  ) : cards.size ? (
    <section aria-labelledby="pending-authored-experiences-heading">
      <h3 id="pending-authored-experiences-heading">
        {t('Experiences you shared that are still private')}
      </h3>
      {Array.from(cards.values(), render => render())}
    </section>
  ) : null;
  return children ? children(section, cards, !!data && !isError) : section;
}
