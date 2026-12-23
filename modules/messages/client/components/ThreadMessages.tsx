import React from 'react';
import { useTranslation } from 'react-i18next';

import InfiniteMessages from '@/modules/messages/client/components/InfiniteMessages';
import MemberIdentity from '@/modules/users/client/components/MemberIdentity';
import ThreadMessage from '@/modules/messages/client/components/ThreadMessage';
import type { Message, MessageUser } from '../api/messages.api';
import { Alert } from '@trustroots/ui/Alert';

function MessagesContainer(
  props: Pick<React.ComponentProps<'div'>, 'children' | 'onScroll' | 'ref'>,
) {
  return (
    <div
      {...props}
      className="thread-messages tw:min-h-0 tw:flex-[1_1_auto] tw:overflow-x-hidden tw:overflow-y-auto tw:overscroll-x-none tw:px-[15px] tw:pt-[30px] tw:sm:px-0"
    />
  );
}

type ThreadMessagesProps = {
  isExtraSmall: boolean;
  readOnly?: boolean;
  user: MessageUser;
  otherUser: MessageUser;
  messages: Message[];
  onFetchMore: () => void;
  profileMinimumLength?: number;
  memberDetails?: React.ReactNode;
  footer?: React.ReactNode;
};

export default function ThreadMessages({
  isExtraSmall,
  readOnly,
  user,
  otherUser,
  messages,
  onFetchMore,
  memberDetails,
  footer,
}: ThreadMessagesProps) {
  const { t, i18n } = useTranslation('messages');
  return (
    <InfiniteMessages component={MessagesContainer} onFetchMore={onFetchMore}>
      <details className="tw:mb-3">
        <summary className="tw:w-fit tw:cursor-pointer tw:text-sm">
          {t('Safety note')}
        </summary>
        <Alert intent="warning" role="note" className="tw:mt-2">
          {t(
            'Trustroots will never ask you for your ID, credit card details, or payment of any kind.',
          )}{' '}
          {t(
            'Asking for payment breaks our community rules. Never share credit card details with other members. We discourage hosts and guests from requesting ID or passports. If you agree to a check, do it in person and avoid making or keeping digital copies.',
          )}
        </Alert>
      </details>
      {!readOnly && isExtraSmall && otherUser.username && (
        <div className="message">
          <div className="message-recipient panel panel-default">
            <div className="panel-body">
              <MemberIdentity user={otherUser} size={32} profileLink />
              {memberDetails}
            </div>
          </div>
        </div>
      )}
      <div className="message">
        <div className="divider divider-first text-muted">
          <small>
            {t('Conversation started {{ date }}', {
              date: new Date(messages[0].created).toLocaleDateString(
                i18n.language?.replace(/_/g, '-'),
                {
                  dateStyle: 'long',
                },
              ),
            })}
          </small>
        </div>
      </div>
      {messages.map(message => (
        <ThreadMessage
          readOnly={readOnly}
          key={message._id}
          message={message}
          user={user}
        />
      ))}
      {footer}
    </InfiniteMessages>
  );
}
