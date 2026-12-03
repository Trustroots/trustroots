import React from 'react';
import { useInfiniteQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import {
  getAccountActivity,
  type AccountActivityEventType,
} from '../api/activity.api';

const queryKey = ['account-activity'];

// English-as-key i18n entries in public/locales/*/users.json.
const EVENT_I18N_KEYS: Record<AccountActivityEventType, string> = {
  session_created: 'New session started',
  session_revoked: 'A session was signed out',
  sessions_signed_out: 'Sessions signed out',
  password_changed: 'Password changed',
  password_reset: 'Password reset',
  email_changed: 'Email address changed',
  mfa_enabled: 'Authenticator MFA enabled',
  mfa_disabled: 'Authenticator MFA disabled',
  recovery_codes_replaced: 'Recovery codes replaced',
  recovery_code_used: 'A recovery code was used',
};

function formatDate(value: string) {
  return new Date(value).toLocaleString(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
  });
}

export default function AccountActivity() {
  const { t } = useTranslation('users') as {
    t: (key: string) => string;
  };
  const queryClient = useQueryClient();
  const { data, status, isFetchingNextPage, fetchNextPage } = useInfiniteQuery({
    queryKey,
    queryFn: ({ pageParam }) => getAccountActivity(pageParam),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: page => page.nextCursor ?? undefined,
    retry: false,
  });
  const events = data?.pages.flatMap(page => page.events) ?? [];
  const nextCursor = data?.pages[data.pages.length - 1].nextCursor;

  return (
    <section aria-labelledby="account-activity-title">
      <h2 id="account-activity-title">{t('Account activity')}</h2>
      <p>{t('Recent sign-ins and account changes are kept for 90 days.')}</p>
      <button
        type="button"
        className="btn btn-default"
        onClick={() => void queryClient.resetQueries({ queryKey })}
      >
        {t('Refresh activity')}
      </button>
      {status === 'pending' && <p role="status">{t('Loading activity…')}</p>}
      {status === 'error' && (
        <p role="status">{t('Could not load account activity. Try again.')}</p>
      )}
      {status === 'success' && events.length === 0 && (
        <p>{t('No recent account activity.')}</p>
      )}
      {events.length > 0 && (
        <ul aria-label={t('Recent account activity')}>
          {events.map((event, index) => (
            <li key={`${event.eventType}-${event.createdAt}-${index}`}>
              <span>{t(EVENT_I18N_KEYS[event.eventType])}</span>{' '}
              <time dateTime={event.createdAt}>
                {formatDate(event.createdAt)}
              </time>
            </li>
          ))}
        </ul>
      )}
      {status === 'success' && nextCursor && (
        <button
          type="button"
          className="btn btn-default"
          disabled={isFetchingNextPage}
          onClick={() => void fetchNextPage()}
        >
          {isFetchingNextPage
            ? t('Loading activity…')
            : t('Load more activity')}
        </button>
      )}
    </section>
  );
}
