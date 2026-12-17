import { useTranslation } from 'react-i18next';
import React from 'react';
import { Button } from '@trustroots/ui/Button';

import MemberSearchCard from '@/modules/users/client/components/MemberSearchCard.component';
import ContentState from '@/modules/core/client/components/ContentState';
import type { UserProfile } from '@/modules/users/client/types';

export default function UsersResults({
  users,
  query = '',
  mapQuery,
}: {
  users: UserProfile[] | null;
  query?: string;
  mapQuery?: unknown;
}) {
  const { t } = useTranslation('search');
  // A new place keeps the map filters but leaves the previous pin behind.
  const map = new URLSearchParams(typeof mapQuery === 'string' ? mapQuery : '');
  const filters = new URLSearchParams();
  for (const key of ['filters', 'tribe']) {
    const value = map.get(key);
    if (value) filters.set(key, value);
  }
  const mapHref = `/search?location=${encodeURIComponent(query.trim())}${filters.size ? '&' + filters : ''}`;

  if (!users || users.length === 0) {
    return (
      <ContentState
        kind="empty"
        heading={String(t('No members found.'))}
        description={String(t('Try a different name or username.'))}
      >
        {query.trim() && (
          <p className="text-center">
            <Button render={<a href={mapHref} />}>
              <i className="icon-map" aria-hidden="true" />{' '}
              {String(t('Search this place on the map'))}
            </Button>
          </p>
        )}
      </ContentState>
    );
  }

  return (
    <>
      <h4 className="text-muted">
        {String(t('{{count}} members found', { count: users.length }))}
      </h4>
      {query.trim() && (
        <p>
          <Button render={<a href={mapHref} />}>
            <i className="icon-map" aria-hidden="true" />{' '}
            {String(t('Search this place on the map'))}
          </Button>
        </p>
      )}
      <div className="tw:grid tw:grid-cols-[1fr] tw:gap-3 tw:min-[616px]:grid-cols-[1fr_1fr]">
        {users.map(user => (
          <MemberSearchCard key={user._id} user={user} query={query} />
        ))}
      </div>
    </>
  );
}
