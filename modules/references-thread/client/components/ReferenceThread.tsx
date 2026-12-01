// External dependencies
import { useTranslation } from 'react-i18next';
import { Button } from '@trustroots/ui/Button';
import { ButtonGroup } from '@trustroots/ui/ButtonGroup';
import { cn } from '@trustroots/ui/cn';
import React, { useState, useEffect } from 'react';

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
  const [isAsking, setIsAsking] = useState(true);
  const [referenceThread, setReferenceThread] =
    useState<ReferenceThreadData | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [allowCreatingReference, setAllowCreatingReference] = useState(true);

  const question = t('Have their messages felt kind and respectful?') as string;

  const answer = async (value: 'yes' | 'no') => {
    setReferenceThread({
      reference: value,
      created: new Date(),
    });
    setIsAsking(false);
    try {
      await send(value, userToId);
    } catch {
      setIsAsking(true);
    }
  };

  useEffect(() => {
    const loadReference = async () => {
      try {
        const reference = await get(userToId);
        if (reference) {
          setIsAsking(false);
          setReferenceThread(reference);
        }
      } catch (error: unknown) {
        const apiError = readApiError(error);
        if (apiError.status === 404) {
          setAllowCreatingReference(
            typeof apiError.data.allowCreatingReference === 'boolean'
              ? apiError.data.allowCreatingReference
              : false,
          );
        } else {
          // Unknown error
          setAllowCreatingReference(false);
        }
      } finally {
        setIsLoading(false);
      }
    };

    loadReference();
  }, []);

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
              <Button type="button" onClick={() => answer('yes')}>
                {t('Yes') as string}
              </Button>
              <Button type="button" onClick={() => answer('no')}>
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
                onClick={() => setIsAsking(true)}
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
