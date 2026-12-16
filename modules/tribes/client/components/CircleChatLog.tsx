import React from 'react';
import { useTranslation } from 'react-i18next';
import { CHAT_ATTRIBUTION_TAG } from '../../shared/circle-chat';
import type { Event } from 'nostr-tools';
import CircleNostrIdentity from './CircleNostrIdentity';

export default function CircleChatLog({
  messages,
  usernames,
  stationLink,
  servicePubkey,
}: {
  messages: Event[];
  usernames: Record<string, string>;
  servicePubkey?: string;
  stationLink?: (event: Event) => React.ReactNode;
}) {
  const { t } = useTranslation('circles');
  return (
    <ol
      className="tw:m-0 tw:mb-4 tw:max-h-[420px] tw:list-none tw:overflow-y-auto tw:p-0 tw:empty:hidden"
      aria-live="polite"
    >
      {messages.map(event => {
        const timestamp = new Date(event.created_at * 1000).toISOString();
        const attribution =
          event.pubkey === servicePubkey
            ? event.tags.find(([name]) => name === CHAT_ATTRIBUTION_TAG)?.[1]
            : undefined;
        return (
          <li
            key={event.id}
            className="tw:flex tw:gap-3 tw:py-3 tw:wrap-anywhere tw:first:pt-0 tw:border-0 tw:border-b tw:border-solid tw:border-black/10"
          >
            <span
              aria-hidden="true"
              className="tw:flex tw:size-9 tw:shrink-0 tw:items-center tw:justify-center tw:rounded-full tw:bg-teal-50 tw:font-semibold tw:text-teal-800"
            >
              {(attribution || usernames[event.pubkey] || event.pubkey)
                .slice(0, 1)
                .toUpperCase()}
            </span>
            <div className="tw:min-w-0 tw:flex-1">
              <div className="tw:flex tw:flex-wrap tw:items-baseline tw:gap-x-3">
                <strong>
                  {attribution ? (
                    t('{{username}} via Trustroots', { username: attribution })
                  ) : (
                    <CircleNostrIdentity
                      pubkey={event.pubkey}
                      username={usernames[event.pubkey]}
                    />
                  )}
                </strong>{' '}
                <span className="tw:ms-auto tw:text-xs tw:text-muted tw:tabular-nums">
                  <time dateTime={timestamp}>
                    {timestamp.slice(0, 16).replace('T', ' ')}
                  </time>{' '}
                  UTC
                </span>{' '}
              </div>
              {stationLink?.(event)}
              <p className="tw:m-0 tw:mt-1 tw:whitespace-pre-wrap tw:leading-relaxed">
                {event.content}
              </p>
            </div>
          </li>
        );
      })}
    </ol>
  );
}
