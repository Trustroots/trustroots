// External dependencies
import { useTranslation } from 'react-i18next';
import { Button } from '@trustroots/ui/Button';
import { ButtonGroup } from '@trustroots/ui/ButtonGroup';
import { cn } from '@trustroots/ui/cn';
import React, { useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';

// Internal dependencies
import {
  get,
  send,
  type ReferenceThreadData,
} from '../api/reference-thread.api';
import TimeAgo from '@/modules/core/client/components/TimeAgo';
import { readApiError } from '@/modules/users/client/utils/api-error';

interface ReferenceThreadProps {
  userToId: string;
  compact?: boolean;
}

export default function ReferenceThread({
  userToId,
  compact = false,
}: ReferenceThreadProps) {
  const { t } = useTranslation('messages') as {
    t: (key: string, options?: Record<string, unknown>) => string;
  };
  const query = useQuery({
    queryKey: ['reference-thread', userToId],
    queryFn: () => get(userToId),
    retry: false,
  });
  const [asking, setAsking] = useState<boolean>();
  const [answered, setAnswered] = useState<ReferenceThreadData>();
  const referenceThread = answered ?? query.data;
  const isAsking = asking ?? !query.data;
  const isLoading = query.isPending;
  const sendAnswer = useMutation({
    mutationFn: (value: 'yes' | 'no') => send(value, userToId),
    onError: () => setAsking(true),
  });
  const allowCreatingReference = query.isError
    ? readApiError(query.error).status === 404 &&
      readApiError(query.error).data.allowCreatingReference === true
    : true;

  const readOnly = Boolean(window.viewContext?.username);
  const question = t('Have their messages felt kind and respectful?') as string;

  const answer = (value: 'yes' | 'no') => {
    setAnswered({ reference: value, created: new Date() });
    setAsking(false);
    sendAnswer.mutate(value);
  };

  // Don't allow when there were no messages from other person yet
  if (!allowCreatingReference || isLoading) {
    return null;
  }

  return (
    <div
      className={cn('text-start', {
        panel: !compact,
        'text-center': !compact,
        'tw:my-2': !compact,
        'panel-default': !compact && isAsking,
        'panel-transparent': !compact && !isAsking,
      })}
    >
      <div className={compact ? 'tw:p-0' : 'panel-body'}>
        {isAsking && (
          <>
            <p className="tw:mb-2">{question}</p>
            <ButtonGroup
              size="sm"
              role="group"
              aria-label={question}
              className="tw:justify-start"
            >
              <Button
                type="button"
                disabled={readOnly}
                onClick={() => answer('yes')}
              >
                {t('Yes') as string}
              </Button>
              <Button
                type="button"
                disabled={readOnly}
                onClick={() => answer('no')}
              >
                {t('No') as string}
              </Button>
            </ButtonGroup>
          </>
        )}
        {!isAsking && (
          <>
            <p className="text-muted tw:mb-2">{question}</p>
            <div className="tw:flex tw:flex-wrap tw:items-center tw:gap-x-2 tw:gap-y-1">
              <span
                className={cn({
                  'text-danger': referenceThread?.reference === 'no',
                  'text-muted': referenceThread?.reference === 'yes',
                })}
              >
                {referenceThread?.reference === 'yes' && (t('Yes') as string)}
                {referenceThread?.reference === 'no' && (t('No') as string)}
              </span>
              <span>
                <TimeAgo date={new Date(referenceThread?.created || '')} />
              </span>
              <span aria-hidden="true">·</span>
              <Button
                type="button"
                className="tw:m-0 tw:inline tw:p-0"
                variant="link"
                disabled={readOnly}
                onClick={() => setAsking(true)}
              >
                {t('Change') as string}
              </Button>
            </div>
          </>
        )}
        <small className="tw:mt-1 tw:block tw:text-muted">
          {t(
            'Only you, Trustroots admins and the support team can see your answer.',
          )}
        </small>
      </div>
    </div>
  );
}
