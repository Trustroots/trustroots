import { cn } from '@trustroots/ui/cn';
import React, { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import type { TribeMembership } from '../types';

export default function TribesInCommon({
  className,
  memberships = [],
  memberIds = [],
}: {
  className?: string;
  memberships?: TribeMembership[];
  memberIds?: string[];
}) {
  const { t } = useTranslation('users') as {
    t: (key: string, options?: Record<string, unknown>) => string;
  };

  const commonMemberships = useMemo(
    () =>
      memberships.filter(
        membership =>
          membership.tribe && memberIds.includes(membership.tribe._id),
      ),
    [memberIds, memberships],
  );

  if (commonMemberships.length === 0) {
    return null;
  }

  return (
    <div className={cn('profile-tribes-common', className)}>
      <h4>{t('Circles in common')}</h4>
      <ul className="list-unstyled">
        {commonMemberships.map(membership => (
          <li key={membership.tribe._id}>
            <a
              className="tribe-link"
              href={`/circles/${membership.tribe.slug}`}
            >
              {membership.tribe.label}
            </a>
            {membership.joinReason && (
              <p className="tw:wrap-anywhere">{membership.joinReason}</p>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
