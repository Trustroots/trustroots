import React, { useEffect, useMemo, useRef, useState } from 'react';
import useMediaQuery from '@/modules/core/client/hooks/use-media-query';
import { useTranslation } from 'react-i18next';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Navigate, useParams, useSearch } from '@tanstack/react-router';
import {
  messageSendFailureReason,
  readOutreachSource,
  useAnalytics,
  type MessageGateReason,
} from '@trustroots/analytics/client';

import * as messagesAPI from '@/modules/messages/client/api/messages.api';
import * as usersAPI from '@/modules/users/client/api/users.api';
import Monkeybox from '@/modules/users/client/components/Monkeybox';
import ReportMember from '@/modules/core/client/components/ReportMember.component';
import BlockMember from '@/modules/users/client/components/BlockMember.component';
import { Alert } from '@trustroots/ui/Alert';
import ThreadReply from '@/modules/messages/client/components/ThreadReply';
import ActivateProfileNotice from '@/modules/users/client/components/ActivateProfileNotice.component';
import ThreadMessages from '@/modules/messages/client/components/ThreadMessages';
import {
  hostingDeclinePattern,
  type HostingRequest,
} from '../../shared/messages';
import MeetingCheckbox from './MeetingCheckbox';
import QuickReply from '@/modules/messages/client/components/QuickReply';
import Flashcard from '@/modules/messages/client/components/Flashcard';
import LoadingIndicator from '@/modules/core/client/components/LoadingIndicator';
import { plainTextLength } from '@/modules/core/client/utils/filters';
import { update as updateUnreadMessageCount } from '@/modules/messages/client/services/unread-message-count.client.service';
import type {
  HostingContext,
  HostingDetails,
  Message,
  MessageUser,
  PageParams,
} from '../api/messages.api';

// Required by LanguageList in Monkeybox component.
const queryClient = new QueryClient();

const api = {
  messages: messagesAPI,
  users: usersAPI,
};

function YouHaveNotBeenTalkingYet({ name }: { name?: string | null }) {
  const { t } = useTranslation('messages');
  return (
    <div className="content-empty">
      <i className="icon-3x icon-messages-alt" />
      <h4>
        {name
          ? t("You haven't been talking with {{name}} yet.", { name })
          : t("You haven't been talking yet.")}
      </h4>
      <Flashcard />
    </div>
  );
}

function SafetyReminder() {
  const { t } = useTranslation('messages');
  return (
    <p className="text-muted text-center">
      {t('Before meeting someone new, read our ')}
      <a href="/safety">{t('safety tips')}</a>
      {t(' and ')}
      <a href="/rules">{t('community rules')}</a>
      {t('.')}
    </p>
  );
}

function YourProfileSeemsQuiteEmpty() {
  const { t } = useTranslation('messages');
  return (
    <div className="content-empty">
      <i className="icon-3x icon-messages-alt" />
      <p className="lead">
        {t('Your profile seems quite empty.')}
        <br />
        {t('Please write longer profile description before sending messages.')}
        <br />
        <a href="/profile/edit">{t('Edit your profile')}</a>
      </p>
    </div>
  );
}

function UserDoesNotExist() {
  const { t } = useTranslation('messages');
  return (
    <div className="content-empty">
      <i className="icon-3x icon-messages-alt" />
      <h4>{t("This user isn't a member anymore.")}</h4>
    </div>
  );
}

function FailedToLoadThread() {
  const { t } = useTranslation('messages');
  return (
    <div className="content-empty">
      <i className="icon-3x icon-messages-alt" />
      <h4>{t('Failed to load messages. Please try again.')}</h4>
    </div>
  );
}

function Loading() {
  return (
    <div className="thread-loading-container tw:absolute tw:top-0 tw:w-full tw:text-center">
      <LoadingIndicator />
    </div>
  );
}

type ThreadCurrentUser = MessageUser & {
  public?: boolean;
  description?: string;
  blocked?: string[];
};
type ThreadProps = {
  user: ThreadCurrentUser;
  profileMinimumLength: number;
  ReferencePanel: React.ComponentType<{
    userToId: string;
    compact?: boolean;
  }>;
  MemberMap?: React.ComponentType<{ memberId: string }>;
};

/** Counts, once per showing, that the reply form is hidden from the member. */
function MessageGateShown({ reason }: { reason: MessageGateReason }) {
  const { track } = useAnalytics();
  useEffect(() => {
    track('message_gate_shown', { reason });
  }, [reason, track]);
  return null;
}

// Stay dates are local calendar days. Refresh an open thread at midnight.
function useDeparturePassed(departure?: string) {
  const [, refresh] = React.useReducer(count => count + 1, 0);
  const today = new Date().setHours(0, 0, 0, 0);
  const passed = Boolean(
    departure && new Date(departure + 'T00:00:00').getTime() < today,
  );
  useEffect(() => {
    if (!departure || passed) return;
    const midnight = new Date(today).setHours(24, 0, 0, 0);
    const timer = window.setTimeout(refresh, midnight - Date.now());
    return () => window.clearTimeout(timer);
  }, [departure, passed, today]);
  return passed;
}

export default function Thread({
  user,
  profileMinimumLength,
  ReferencePanel,
  MemberMap,
}: ThreadProps) {
  const { t } = useTranslation('messages');
  const { track } = useAnalytics();

  if (!user.public) {
    return (
      <section className="container-spacer">
        <MessageGateShown reason="not_public" />
        <ActivateProfileNotice />
      </section>
    );
  }

  const { username } = useParams({ strict: false });
  const { userId } = useSearch({ strict: false });
  if (user.username === username) {
    return <Navigate to="/messages" />;
  }

  const [nextParams, setNextParams] = useState<PageParams | null>(null);
  const [isFetching, setIsFetching] = useState(false);
  const [isFetchingMore, setIsFetchingMore] = useState(false);
  const [otherUser, setOtherUser] = useState<MessageUser | null>(null);
  const [doesNotExist, setDoesNotExist] = useState(false);
  const [failedToLoad, setFailedToLoad] = useState(false);
  const [removed, setRemoved] = useState(false);
  const [messages, setMessages] = useState<Message[]>([]);
  const [request, setRequest] = useState<HostingRequest>();
  const [hostingReplyStatus, setHostingReplyStatus] = useState<boolean>();
  const [hostingContext, setHostingContext] = useState<HostingContext | null>(
    null,
  );
  const [hostingContextLoading, setHostingContextLoading] = useState(false);
  const [hostingContextError, setHostingContextError] = useState(false);
  const [hostingMode, setHostingMode] = useState(false);
  const hostingContextRequest = useRef(0);
  const cacheKey = `messages.thread.${user._id}-${username}`;
  const [historyOnly, setHistoryOnly] = useState(false);
  const isBlocked =
    historyOnly || Boolean(user.blocked?.includes(otherUser?._id || ''));

  const hasEmptyProfile = useMemo(
    () => plainTextLength(user.description) < profileMinimumLength,
    [user],
  );

  // Both send controls depend on this check. A new block in another tab
  // is handled by the server's read-only response when submitting.
  const showReply =
    !isBlocked && (messages.length > 0 || !hasEmptyProfile) && !removed;
  const latestOutgoingTime = messages
    .filter(message => message.userFrom?._id === user._id)
    .map(message => message.created)
    .sort()
    .pop();
  const userHasReplied = Boolean(latestOutgoingTime);
  const hasUnansweredHostingMessage = messages.some(
    message =>
      message.userFrom?._id !== user._id &&
      message.hostingDetails !== undefined &&
      (!latestOutgoingTime || message.created > latestOutgoingTime),
  );
  const unanswered = hostingReplyStatus ?? hasUnansweredHostingMessage;
  // Older servers only return the loaded messages.
  const currentRequest =
    request === undefined
      ? messages.reduce<HostingRequest>(
          (latest, message) => {
            if (hostingDeclinePattern.test(message.content)) return null;
            return message.hostingDetails ?? latest;
          },
          unanswered ? {} : null,
        )
      : request;
  const departed = useDeparturePassed(currentRequest?.departure);
  const showQuickReply = showReply && unanswered && !departed;
  const hasActiveRequest = currentRequest !== null && !departed;

  const isExtraSmall = useMediaQuery('(max-width: 767px)');

  useEffect(() => {
    const viewport = window.visualViewport;
    if (!viewport) return;
    let keyboardInset = 0;

    const updateKeyboardInset = () => {
      const isWritingMessage =
        document.activeElement?.id === 'message-reply-content';
      // Native text menus can temporarily take focus from the editor. Keep
      // the composer in place until the viewport shows the keyboard has closed.
      keyboardInset =
        isWritingMessage || keyboardInset > 0
          ? Math.max(
              0,
              Math.round(
                window.innerHeight - viewport.height - viewport.offsetTop,
              ),
            )
          : 0;
      document.documentElement.style.setProperty(
        '--trustroots-keyboard-inset',
        `${keyboardInset}px`,
      );
    };

    updateKeyboardInset();
    viewport.addEventListener('resize', updateKeyboardInset);
    viewport.addEventListener('scroll', updateKeyboardInset);
    window.addEventListener('resize', updateKeyboardInset);
    document.addEventListener('focusin', updateKeyboardInset);
    document.addEventListener('focusout', updateKeyboardInset);

    return () => {
      viewport.removeEventListener('resize', updateKeyboardInset);
      viewport.removeEventListener('scroll', updateKeyboardInset);
      window.removeEventListener('resize', updateKeyboardInset);
      document.removeEventListener('focusin', updateKeyboardInset);
      document.removeEventListener('focusout', updateKeyboardInset);
      document.documentElement.style.removeProperty(
        '--trustroots-keyboard-inset',
      );
    };
  }, []);

  async function fetchMoreData() {
    if (isFetchingMore || !nextParams) return;
    setIsFetchingMore(true);
    try {
      const {
        messages: moreMessages,
        nextParams: moreNextParams,
        readOnly,
      } = await api.messages.fetchMessages(otherUser!._id, nextParams);
      if (readOnly) setHistoryOnly(true);
      setMessages(messages => [
        ...moreMessages.sort((a, b) => a.created.localeCompare(b.created)),
        ...messages,
      ]);
      setNextParams(moreNextParams ?? null);
    } finally {
      setIsFetchingMore(false);
    }
  }

  function createFakeUserObject(userId: string): MessageUser {
    return {
      _id: userId,
      displayName: t('Unknown member'),
    };
  }

  async function fetchHostingContext(userId: string) {
    const requestId = ++hostingContextRequest.current;
    setHostingContextLoading(true);
    setHostingContextError(false);
    setHostingContext(null);
    try {
      const context = await api.messages.fetchHostingContext(userId);
      if (requestId === hostingContextRequest.current) {
        setHostingContext(context);
      }
    } catch {
      if (requestId === hostingContextRequest.current) {
        setHostingContextError(true);
      }
    } finally {
      if (requestId === hostingContextRequest.current) {
        setHostingContextLoading(false);
      }
    }
  }

  async function fetchData() {
    let lookupByName = false;
    try {
      setIsFetching(true);
      let otherUser: MessageUser;
      const removedMemberId = /^~([a-f\d]{24})$/i.exec(username)?.[1];
      let userRemoved = Boolean(removedMemberId);
      if (removedMemberId) {
        otherUser = createFakeUserObject(removedMemberId);
      } else {
        try {
          otherUser = await api.users.fetch(username);
        } catch (error) {
          const apiError = error as { response?: { status?: number } };
          if (apiError.response?.status !== 404) {
            setFailedToLoad(true);
            return;
          }
          // Old links include an ID. For newer links the history endpoint
          // resolves the name only for a participant with visible history.
          lookupByName = !userId;
          otherUser = createFakeUserObject(
            userId || `@${encodeURIComponent(username!)}`,
          );
          userRemoved = true;
        }
      }
      const {
        messages,
        readOnly,
        nextParams,
        hasUnansweredHostingMessage,
        hostingRequest,
      } = await api.messages.fetchMessages(otherUser._id);
      if (readOnly) {
        const first = messages[0];
        const peer =
          first?.userFrom?._id === user._id ? first.userTo : first?.userFrom;
        if (!peer?.username) {
          setDoesNotExist(true);
          return;
        }
        // Never trust a stale profile or URL to identify a report target.
        otherUser = peer;
        userRemoved = false;
        setHistoryOnly(true);
      } else if (lookupByName) {
        setDoesNotExist(true);
        return;
      }
      setRemoved(userRemoved);
      setRequest(hostingRequest);
      setHostingReplyStatus(hasUnansweredHostingMessage);
      setOtherUser(otherUser);
      const sortedMessages = messages.sort((a, b) =>
        a.created.localeCompare(b.created),
      );
      // TODO should be done at the back-end?
      if (userRemoved) {
        const filledMessages = messages.map(message => {
          if (!message.userTo) {
            message.userTo = { _id: otherUser._id };
          }
          if (!message.userFrom) {
            message.userFrom = { _id: otherUser._id };
          }
          return message;
        });
        setMessages(filledMessages);
      } else {
        setMessages(sortedMessages);
      }
      setNextParams(nextParams ?? null);
      track('message_thread_opened', {
        unread: messages.some(
          message => !message.read && message.userFrom?._id !== user._id,
        )
          ? 'yes'
          : 'no',
      });
    } catch (error) {
      if (
        lookupByName &&
        (error as { response?: { status?: number } }).response?.status === 404
      ) {
        setDoesNotExist(true);
      } else {
        setFailedToLoad(true);
      }
    } finally {
      setIsFetching(false);
    }
  }

  async function sendMessage(
    content: string,
    via: 'editor' | 'quick_reply',
    hostingDetails?: HostingDetails,
    hostingDescriptionAcknowledged?: boolean,
  ) {
    const userToId = (otherUser as MessageUser)._id;
    const messageRequest = hostingDetails
      ? api.messages.sendMessage(
          userToId,
          content,
          hostingDescriptionAcknowledged,
          hostingDetails,
        )
      : api.messages.sendMessage(userToId, content);
    const apiResponse = await messageRequest.catch(async error => {
      track('message_send_failed', {
        reason: messageSendFailureReason(error),
      });
      if (error?.response?.data?.error === 'conversation-read-only') {
        setHistoryOnly(true);
        return;
      }
      if (
        hostingDetails &&
        error?.response?.data?.error ===
          'hosting-description-acknowledgement-required'
      ) {
        await fetchHostingContext(otherUser!._id);
        return;
      }
      // Too many requests - error
      if (error?.response?.status === 429) {
        window.alert(
          t(
            'You are writing to too many people too fast. Slow down and try later again.',
          ),
        );
      } else {
        window.alert(
          t(
            'Failed to send the message. Perhaps your internet went down? Please try again.',
          ),
        );
      }
    });

    // Failed to send message
    if (!apiResponse?.data) {
      return false;
    }

    if (messages.length === 0) {
      track('message_sent', {
        kind: 'first',
        via,
        source: readOutreachSource((otherUser as MessageUser).username),
      });
    } else {
      // A reply answers the other member; a follow-up chases one's own
      // unanswered messages.
      track('message_sent', {
        kind:
          messages[messages.length - 1].userFrom?._id !== user._id
            ? 'reply'
            : 'followup',
        via,
      });
    }

    // Append in thread the formatted message we got as a response from API
    const { data: message } = apiResponse;
    setMessages(messages => [...messages, message]);
    setHostingReplyStatus(false);
    if (via === 'quick_reply' && hostingDeclinePattern.test(content)) {
      setRequest(null);
    }
    if (hostingDetails) {
      setRequest(hostingDetails);
      setHostingContext(context =>
        context ? { ...context, acknowledgementRequired: false } : context,
      );
    }
    focus();
    return true;
  }

  function focus() {
    document.querySelector<HTMLElement>('#message-reply-content')?.focus();
  }

  function toggleHostingMode(enabled: boolean) {
    setHostingMode(enabled);
    if (!enabled) hostingContextRequest.current += 1;
    setHostingContext(null);
    setHostingContextError(false);
    if (enabled && otherUser) fetchHostingContext(otherUser._id);
  }

  useEffect(() => {
    fetchData();
  }, []);

  useEffect(() => {
    async function markRead() {
      const unreadMessages = messages
        .filter(message => !message.read) // only unread
        .filter(message => message.userFrom?._id !== user._id); // only other persons messages
      if (unreadMessages.length > 0) {
        await api.messages.markRead(unreadMessages.map(message => message._id));
        setMessages(messages =>
          messages.map(message => ({ ...message, read: true })),
        );
        updateUnreadMessageCount();
      }
    }
    markRead();
  }, [messages]);

  if (doesNotExist) {
    return (
      <section className="container-spacer">
        <UserDoesNotExist />
      </section>
    );
  }

  if (failedToLoad) {
    return (
      <section className="container-spacer">
        <FailedToLoadThread />
      </section>
    );
  }

  const safetyReminder = !userHasReplied && showReply && <SafetyReminder />;
  const feedback = !isBlocked && otherUser && messages.length > 0 && (
    <section
      aria-label={t('Message feedback')}
      className="panel panel-default tw:m-0 tw:p-3 tw:text-start tw:empty:hidden"
    >
      <ReferencePanel userToId={otherUser._id} compact />
    </section>
  );
  const meeting = !isBlocked &&
    otherUser &&
    messages.length > 0 &&
    !removed && (
      <section
        aria-label={t('Meeting status')}
        className={
          isExtraSmall
            ? 'tw:mt-1 tw:empty:hidden'
            : 'panel panel-default tw:m-0 tw:p-3 tw:text-start tw:empty:hidden'
        }
      >
        <MeetingCheckbox
          key={cacheKey}
          memberId={otherUser._id}
          compact={isExtraSmall}
        />
      </section>
    );

  return (
    <section className="tw:page-container container-spacer">
      <div className="tw:grid-row">
        <div className="tw:grid-col-12 tw:sm:grid-col-9">
          {isFetching && <Loading />}
          {!isFetching && (
            <div className="thread-container tw:fixed tw:inset-s-0 tw:top-[var(--tr-header-height,44px)] tw:bottom-[var(--trustroots-keyboard-inset,0px)] tw:flex tw:min-h-0 tw:w-full tw:flex-col tw:overflow-hidden tw:sm:inset-s-auto tw:sm:bottom-3 tw:sm:w-[505px] tw:md:w-[667px] tw:lg:w-[800px]">
              {isFetchingMore && <Loading />}
              {messages.length === 0 ? (
                <>
                  <div className="tw:grow" />
                  {hasEmptyProfile ? (
                    <>
                      <MessageGateShown reason="profile_too_short" />
                      <YourProfileSeemsQuiteEmpty />
                    </>
                  ) : (
                    <YouHaveNotBeenTalkingYet
                      name={otherUser?.displayName || otherUser?.username}
                    />
                  )}
                  <div className="tw:grow" />
                </>
              ) : (
                <ThreadMessages
                  readOnly={isBlocked}
                  isExtraSmall={isExtraSmall}
                  user={
                    user as React.ComponentProps<typeof ThreadMessages>['user']
                  }
                  otherUser={
                    otherUser as React.ComponentProps<
                      typeof ThreadMessages
                    >['otherUser']
                  }
                  messages={messages}
                  profileMinimumLength={profileMinimumLength}
                  onFetchMore={fetchMoreData}
                  memberDetails={meeting}
                  footer={
                    isExtraSmall && (
                      <>
                        {safetyReminder}
                        <div className="tw:my-1 tw:grid tw:gap-1.5 tw:empty:hidden">
                          {feedback}
                        </div>
                      </>
                    )
                  }
                />
              )}
              {(!isExtraSmall || !messages.length) && safetyReminder}
              {showQuickReply && (
                <QuickReply
                  onSend={content => sendMessage(content, 'quick_reply')}
                  onFocus={focus}
                />
              )}
              {showReply && (
                <>
                  <ThreadReply
                    key={cacheKey}
                    cacheKey={cacheKey}
                    allowHostingDetails={!hasActiveRequest}
                    autoFocus={!isExtraSmall}
                    onSend={(content, details, acknowledged) =>
                      sendMessage(content, 'editor', details, acknowledged)
                    }
                    hostingContext={hostingMode ? hostingContext : null}
                    hostingContextLoading={hostingContextLoading}
                    hostingContextError={hostingContextError}
                    onHostingModeChange={toggleHostingMode}
                    onRetryHostingContext={() =>
                      otherUser && fetchHostingContext(otherUser._id)
                    }
                  />
                </>
              )}
              {removed && (
                <div className="panel panel-default">
                  <div className="panel-body">
                    <em className="text-danger">
                      {t('Member is not available anymore.')}
                    </em>
                  </div>
                </div>
              )}
              {isBlocked && (
                <Alert
                  intent="info"
                  role="status"
                  className="tw:mx-3 tw:mb-3 tw:shrink-0 tw:sm:mx-0"
                >
                  <div className="tw:flex tw:flex-wrap tw:items-center tw:justify-between tw:gap-3">
                    <div className="tw:min-w-0 tw:flex-1 tw:basis-60">
                      {otherUser?.username && (
                        <strong className="tw:block tw:break-words">
                          @{otherUser.username}
                        </strong>
                      )}
                      {t(
                        'This conversation is read-only. You can still view past messages and report a concern.',
                      )}
                    </div>
                    <ReportMember username={otherUser?.username} />
                  </div>
                </Alert>
              )}
            </div>
          )}
        </div>
        {!isBlocked && otherUser && !isExtraSmall && !removed && (
          <div className="tw:sm:grid-col-3 tw:flex tw:flex-col tw:items-stretch tw:gap-3 text-center">
            <QueryClientProvider client={queryClient}>
              <Monkeybox
                user={
                  otherUser as React.ComponentProps<typeof Monkeybox>['user']
                }
                otherUser={
                  user as React.ComponentProps<typeof Monkeybox>['otherUser']
                }
              >
                {MemberMap && otherUser._id !== user._id && (
                  <MemberMap memberId={otherUser._id} />
                )}
              </Monkeybox>
            </QueryClientProvider>
            {feedback}
            {meeting}
            <div className="tw:flex tw:flex-col tw:gap-3">
              <ReportMember username={otherUser.username as string} />
              <BlockMember username={otherUser.username as string} />
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
