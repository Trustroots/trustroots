import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useQuery } from '@tanstack/react-query';
import { Button } from '@trustroots/ui/Button';
import { list } from '../api/block.api';

// Reveal names only on demand. The blocked list is private to this account.
export default function BlockedMembers({ viewerId }: { viewerId: string }) {
  const { t } = useTranslation('users');
  const [open, setOpen] = useState(false);
  const { data, isPending, isError, refetch } = useQuery({
    queryKey: ['blocked-members', viewerId],
    queryFn: list,
    enabled: open,
    retry: false,
    gcTime: 0,
  });

  return (
    <details
      className="panel panel-default"
      onToggle={event => setOpen(event.currentTarget.open)}
    >
      <summary className="panel-heading tw:cursor-pointer tw:font-semibold">
        {t('Blocked members')}
      </summary>
      {open && (
        <div className="panel-body">
          {isPending && <p role="status">{t('Loading blocked members…')}</p>}
          {isError && (
            <p role="alert">
              {t('Could not load blocked members.')}{' '}
              <Button type="button" size="sm" onClick={() => void refetch()}>
                {t('Try again')}
              </Button>
            </p>
          )}
          {data?.length === 0 && <p>{t('You have not blocked anyone.')}</p>}
          {data && data.length > 0 && (
            <ul className="tw:m-0 tw:list-none tw:divide-y tw:divide-solid tw:divide-gray-200 tw:p-0">
              {data.map(member => (
                <li
                  key={member._id}
                  className="tw:flex tw:flex-wrap tw:items-center tw:justify-between tw:gap-2 tw:py-3"
                >
                  <span className="tw:min-w-0 tw:break-words">
                    {member.displayName && (
                      <strong className="tw:block">{member.displayName}</strong>
                    )}
                    @{member.username}
                  </span>
                  {member.hasConversation && (
                    <Button
                      size="sm"
                      render={
                        <a
                          href={`/messages/${encodeURIComponent(member.username)}`}
                        />
                      }
                    >
                      {t('View past messages')}
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </details>
  );
}
