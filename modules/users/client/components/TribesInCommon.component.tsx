import { Button } from '@trustroots/ui/Button';
import { cn } from '@trustroots/ui/cn';
import React, { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { TribeMembership } from '../types';

import MemberSummaryHeading from './MemberSummaryHeading';

const previewSize = 4;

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

  const [expanded, setExpanded] = useState(false);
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

  const visible = expanded
    ? commonMemberships
    : commonMemberships.slice(0, previewSize);

  return (
    <div
      className={cn(
        'profile-tribes-common tw:mb-3 tw:border-0 tw:border-b tw:border-solid tw:border-black/10 tw:pb-3 tw:text-start tw:wrap-anywhere',
        className,
      )}
    >
      <MemberSummaryHeading icon="icon-tribes">
        <span>{t('Circles in common')}</span>
        <span className="tw:text-xs tw:font-normal tw:text-muted">
          {commonMemberships.length}
        </span>
      </MemberSummaryHeading>
      <ul className="tw:m-0 tw:flex tw:list-none tw:flex-wrap tw:gap-1.5 tw:p-0">
        {visible.map(({ tribe, joinReason }) => (
          <li
            key={tribe._id}
            className={cn(
              'tw:min-w-0 tw:max-w-full',
              joinReason && 'tw:w-full',
            )}
          >
            <a
              className="tribe-link tw:inline-block tw:max-w-full tw:rounded-xl tw:bg-emerald-50 tw:px-2.5 tw:py-1 tw:text-[13px] tw:leading-4 tw:font-medium tw:text-emerald-900 tw:no-underline tw:hover:bg-emerald-100 tw:hover:underline"
              href={`/circles/${tribe.slug}`}
            >
              {tribe.label}
            </a>
            {joinReason && (
              <p className="tw:mx-1 tw:mt-1 tw:mb-0 tw:text-[13px] tw:text-black/65">
                {joinReason}
              </p>
            )}
          </li>
        ))}
      </ul>
      {commonMemberships.length > previewSize && (
        <Button
          type="button"
          variant="ghost"
          size="xs"
          className="tw:mt-1.5 tw:min-h-7 tw:text-emerald-800 tw:font-semibold tw:hover:underline"
          aria-expanded={expanded}
          onClick={() => setExpanded(!expanded)}
        >
          {expanded
            ? t('Show less')
            : t('Show {{count}} more', {
                count: commonMemberships.length - previewSize,
              })}
        </Button>
      )}
    </div>
  );
}
