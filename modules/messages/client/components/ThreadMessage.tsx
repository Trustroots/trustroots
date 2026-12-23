import React from 'react';
import { useTranslation } from 'react-i18next';

import MessageBubble from './MessageBubble';
import RichText from '@/modules/core/client/components/RichText';

import MemberIdentity from '@/modules/users/client/components/MemberIdentity';
import TimeAgo from '@/modules/core/client/components/TimeAgo';
import type { Message, MessageUser } from '../api/messages.api';
import HostingMessageDetails from './HostingMessageDetails';

function isHosting(content: string): boolean | null {
  if (content.substr(0, 21) === '<p data-hosting="yes"') {
    return true;
  } else if (content.substr(0, 20) === '<p data-hosting="no"') {
    return false;
  } else {
    return null;
  }
}

function getHostingData(content: string): { 'data-hosting'?: 'yes' | 'no' } {
  const hosting = isHosting(content);
  if (hosting === null) return {};
  return {
    'data-hosting': hosting ? 'yes' : 'no',
  };
}

type ThreadMessageProps = {
  message: Message;
  user: MessageUser;
  readOnly?: boolean;
};

export default function ThreadMessage({
  message,
  user,
  readOnly,
}: ThreadMessageProps) {
  const { t } = useTranslation('messages');

  const sender = message.userFrom ?? { _id: '' };
  const sentByMe = sender._id === user._id;

  return (
    <MessageBubble
      {...getHostingData(message.content)}
      className={sentByMe ? 'message-sender-me' : 'message-sender-other'}
    >
      <div className="message-main">
        <div className="message-meta">
          {sentByMe ? (
            <span>{t('You')}</span>
          ) : (
            <MemberIdentity
              user={sender.username ? sender : {}}
              size={32}
              profileLink={!readOnly}
              renderAvatar={readOnly ? () => null : undefined}
            />
          )}
          <span aria-hidden="true">·</span>
          <TimeAgo date={new Date(message.created)} />
        </div>
        <div className="panel panel-default">
          <HostingMessageDetails message={message} />
          <RichText
            className="panel-body"
            content={message.content}
            messageFormatting
            allowTrustrootsLinks
          />
        </div>
      </div>
    </MessageBubble>
  );
}
