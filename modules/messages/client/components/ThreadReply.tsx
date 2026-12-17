import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { DatePicker } from '@trustroots/ui/DatePicker';
import { Button } from '@trustroots/ui/Button';
import TrEditor from '@/modules/core/client/components/TrEditor';
import { plainTextLength } from '@/modules/core/client/utils/filters';
import {
  previewMessage,
  type HostingContext,
  type HostingDetails,
} from '../api/messages.api';
import RichText from '@/modules/core/client/components/RichText';
import MessageBubble from './MessageBubble';
import {
  defaultHostingArrival,
  hostingDateRange,
  formatHostingDate,
  stayLength,
} from '../utils/hosting-dates';

type ThreadReplyProps = {
  onSend: (
    content: string,
    hostingDetails?: HostingDetails,
    hostingDescriptionAcknowledged?: boolean,
  ) => Promise<unknown>;
  cacheKey?: string;
  allowHostingDetails?: boolean;
  autoFocus?: boolean;
  hostingContext?: HostingContext | null;
  hostingContextLoading?: boolean;
  hostingContextError?: boolean;
  onHostingModeChange?: (enabled: boolean) => void;
  onRetryHostingContext?: () => void;
};

export default function ThreadReply({
  onSend,
  cacheKey,
  allowHostingDetails = true,
  autoFocus = false,
  hostingContext = null,
  hostingContextLoading = false,
  hostingContextError = false,
  onHostingModeChange = () => {},
  onRetryHostingContext = () => {},
}: ThreadReplyProps) {
  const { t, i18n } = useTranslation('messages');
  const sendShortcut = navigator.platform.startsWith('Mac')
    ? 'Command+Enter'
    : 'Ctrl+Enter';

  const [sending, setSending] = useState(false);
  const [composerHeight, setComposerHeight] = useState<number | null>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const drag = useRef<{ y: number; height: number } | null>(null);
  const [editorKeyCounter, setEditorKeyCounter] = useState(0);
  const [content, setContent] = useState(() => getDraft() || '');
  const [previewing, setPreviewing] = useState(false);
  const [previewContent, setPreviewContent] = useState<string | null>(null);
  const [previewError, setPreviewError] = useState(false);
  const previewRequest = useRef(0);
  const editButton = useRef<HTMLButtonElement>(null);
  const [hostingMode, setHostingMode] = useState(false);
  const [guests, setGuests] = useState(1);
  const [arrival, setArrival] = useState<string | null>(null);
  // Keep the last edited field fixed when arrival changes.
  const [stay, setStay] = useState<
    { days: string; departure?: never } | { departure: string; days?: never }
  >({ days: '' });
  const [hostingDescriptionAcknowledged, setHostingDescriptionAcknowledged] =
    useState(false);

  function toggleHostingMode(enabled: boolean) {
    setHostingMode(enabled);
    if (enabled && arrival === null) setArrival(defaultHostingArrival());
    setHostingDescriptionAcknowledged(false);
    onHostingModeChange(enabled);
  }

  const arrivalInput = arrival ?? '';
  const days = stay.days ?? stayLength(arrivalInput, stay.departure);
  const dates = hostingDateRange(arrivalInput, days);
  const departure =
    stay.departure ?? (dates ? formatHostingDate(dates.departure) : '');
  const datesValid =
    (!arrivalInput && !days && !departure) || dates !== undefined;
  const dateProps = {
    format: 'dd-mm-yyyy' as const,
    locale: i18n.resolvedLanguage || i18n.language,
    todayLabel: t('Today'),
    clearLabel: t('Clear date'),
    'aria-describedby': datesValid ? undefined : 'hosting-visit-help',
  };
  const guestsValid = Number.isInteger(guests) && guests >= 1 && guests <= 100;
  const hostingDisabled =
    hostingMode &&
    (hostingContextLoading ||
      hostingContextError ||
      !hostingContext ||
      !guestsValid ||
      !datesValid ||
      (hostingContext.acknowledgementRequired &&
        !hostingDescriptionAcknowledged));

  function resize(height: number) {
    const maximum = formRef.current!.parentElement!.clientHeight * 0.8;
    setComposerHeight(Math.max(88, Math.min(maximum, height)));
  }

  function startResize(event: React.PointerEvent<HTMLDivElement>) {
    if (event.button !== 0) return;
    event.preventDefault();
    drag.current = {
      y: event.clientY,
      height: formRef.current!.getBoundingClientRect().height,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function moveResize(event: React.PointerEvent<HTMLDivElement>) {
    if (drag.current) {
      resize(drag.current.height + drag.current.y - event.clientY);
    }
  }

  function resizeWithKeyboard(event: React.KeyboardEvent<HTMLDivElement>) {
    const height = formRef.current!.getBoundingClientRect().height;
    switch (event.key) {
      case 'ArrowUp':
        resize(height + 32);
        break;
      case 'ArrowDown':
        resize(height - 32);
        break;
      case 'Home':
        resize(88);
        break;
      case 'End':
        resize(Infinity);
        break;
      default:
        return;
    }
    event.preventDefault();
  }

  useEffect(() => {
    return () => {
      previewRequest.current += 1;
    };
  }, []);

  useEffect(() => {
    if (previewing) editButton.current?.focus();
  }, [previewing]);

  useEffect(() => {
    setHostingDescriptionAcknowledged(false);
  }, [hostingContext]);

  async function showPreview() {
    const request = ++previewRequest.current;
    setPreviewing(true);
    setPreviewContent(null);
    setPreviewError(false);
    try {
      const formatted = await previewMessage(content);
      if (request === previewRequest.current) setPreviewContent(formatted);
    } catch {
      if (request === previewRequest.current) setPreviewError(true);
    }
  }

  function edit() {
    previewRequest.current += 1;
    setPreviewing(false);
    setEditorKeyCounter(n => n + 1);
  }

  useLayoutEffect(() => {
    if (!previewing && (autoFocus || editorKeyCounter > 0)) {
      document.getElementById('message-reply-content')?.focus();
    }
  }, [autoFocus, editorKeyCounter, previewing]);

  async function send(event: React.SyntheticEvent | KeyboardEvent) {
    event.preventDefault();
    event.stopPropagation();

    if (sending || hostingDisabled) {
      return;
    }

    if (plainTextLength(content) === 0) {
      return;
    }

    setSending(true);
    const hostingDetails = hostingMode ? { guests, ...dates } : undefined;
    const sent = await (hostingMode
      ? onSend(
          content,
          hostingDetails,
          hostingContext?.acknowledgementRequired
            ? hostingDescriptionAcknowledged
            : undefined,
        )
      : onSend(content));

    // Clear only when really sent to avoid data loss
    if (sent) {
      previewRequest.current += 1;
      setPreviewing(false);
      setComposerHeight(null);
      setContent('');
      setGuests(1);
      setArrival(null);
      setStay({ days: '' });
      setHostingDescriptionAcknowledged(false);
      if (hostingMode) toggleHostingMode(false);
      // There is a bug somewhere that means just setting content to '' does not
      // set the text in the editor after pressing send, we can work around that by
      // recreating the TrEditor component after each send by setting a fresh key
      setEditorKeyCounter(n => n + 1);
      clearDraft();
    }

    setSending(false);
  }

  function onChange(text: string) {
    saveDraft(text);
    setContent(text);
  }

  function saveDraft(text: string) {
    if (window.localStorage && cacheKey) {
      window.localStorage.setItem(cacheKey, text);
    }
  }

  function getDraft() {
    if (window.localStorage && cacheKey) {
      return window.localStorage.getItem(cacheKey);
    } else {
      return null;
    }
  }

  function clearDraft() {
    if (window.localStorage && cacheKey) {
      window.localStorage.removeItem(cacheKey);
    }
  }

  return (
    <form
      ref={formRef}
      id="message-reply"
      name="messageForm"
      className={`form-horizontal${
        composerHeight === null ? '' : ' message-reply-resized'
      }${hostingMode ? ' message-reply-hosting' : ''}`}
      style={{ height: composerHeight ?? undefined }}
      onSubmit={event => send(event)}
    >
      <div
        hidden={!allowHostingDetails}
        className={`hosting-message-options tw:flex-[0_1_auto] tw:min-h-0 tw:overflow-y-auto tw:border tw:border-solid tw:border-(--tr-panel-border) tw:bg-(--tr-panel-bg) tw:px-3 tw:py-2 ${hostingMode ? 'tw:max-h-[57vh] tw:sm:max-h-[45vh]' : 'tw:max-h-[40vh]'}`}
      >
        <label>
          <input
            type="checkbox"
            checked={hostingMode}
            onChange={event => toggleHostingMode(event.target.checked)}
          />{' '}
          {t('Add hosting details')}
        </label>
        {hostingMode && (
          <div className="hosting-message-details">
            {hostingContextLoading && (
              <p role="status">{t('Loading hosting details…')}</p>
            )}
            {hostingContextError && (
              <div role="alert">
                <p>{t('Could not load the hosting information.')}</p>
                <button
                  type="button"
                  className="btn btn-default btn-sm"
                  onClick={onRetryHostingContext}
                >
                  {t('Retry')}
                </button>
              </div>
            )}
            {hostingContext && !hostingContextLoading && (
              <>
                {hostingContext.description && (
                  <p className="text-muted">
                    {t(
                      'Please read the host’s description and discuss the visit together.',
                    )}
                  </p>
                )}
                {(hostingContext.description ||
                  hostingContext.acknowledgementRequired) && (
                  <section
                    className="hosting-description-acknowledgement"
                    aria-label={t('Hosting description and requirements')}
                  >
                    <h4 className="tw:mt-0 tw:mb-1 tw:text-base tw:font-semibold">
                      {t('Hosting description and requirements')}
                    </h4>
                    {/* The description needs focus for keyboard scrolling. */}
                    {/* eslint-disable jsx-a11y/no-noninteractive-tabindex */}
                    {hostingContext.description && (
                      <div
                        className="tw:max-h-[12vh] tw:overflow-auto tw:wrap-anywhere"
                        role="region"
                        aria-label={t('Host’s description')}
                        tabIndex={0}
                      >
                        <RichText content={hostingContext.description} />
                      </div>
                    )}
                    {/* eslint-enable jsx-a11y/no-noninteractive-tabindex */}
                    {hostingContext.acknowledgementRequired && (
                      <label>
                        <input
                          type="checkbox"
                          required
                          checked={hostingDescriptionAcknowledged}
                          onChange={event =>
                            setHostingDescriptionAcknowledged(
                              event.target.checked,
                            )
                          }
                        />{' '}
                        {t(
                          'I have read this host’s hosting description and requirements.',
                        )}
                      </label>
                    )}
                  </section>
                )}
              </>
            )}
            <div className="tw:grid tw:grid-cols-2 tw:sm:grid-cols-[minmax(154px,2fr)_minmax(154px,2fr)_1fr_1fr] tw:gap-2 tw:[&_label]:min-w-0 tw:[&_label]:text-sm tw:[&_label]:font-normal tw:[&_input]:block tw:[&_input]:w-full tw:[&_input]:p-1.5">
              <div>
                <label htmlFor="hosting-arrival">{t('Arrival')}</label>
                <DatePicker
                  id="hosting-arrival"
                  {...dateProps}
                  calendarLabel={t('Choose arrival date')}
                  max="9998-12-30"
                  value={arrivalInput}
                  onChange={setArrival}
                />
              </div>
              <div>
                <label htmlFor="hosting-departure">{t('Departure')}</label>
                <DatePicker
                  id="hosting-departure"
                  {...dateProps}
                  calendarLabel={t('Choose departure date')}
                  min={hostingDateRange(arrivalInput, '1')?.departure}
                  value={departure}
                  onChange={value => setStay({ departure: value })}
                />
              </div>
              <label>
                {t('Guests')}
                <input
                  className="form-control"
                  type="number"
                  min={1}
                  max={100}
                  step={1}
                  value={guests}
                  onChange={event => setGuests(Number(event.target.value))}
                />
              </label>
              <label>
                {t('Days')}
                <input
                  className="form-control"
                  type="number"
                  min={1}
                  step={1}
                  aria-describedby={
                    datesValid ? undefined : 'hosting-visit-help'
                  }
                  value={days}
                  onChange={event => setStay({ days: event.target.value })}
                />
              </label>
            </div>
            {!datesValid && (
              <p id="hosting-visit-help" className="tw:mb-0 tw:text-sm">
                {t(
                  'Enter arrival and a later departure (dd-mm-yyyy) or a whole number of days. Clear all three fields for an undated stay.',
                )}
              </p>
            )}
          </div>
        )}
      </div>
      {/* A focusable separator is the ARIA window-splitter pattern; the
          keyboard handler below changes its announced value. */}
      {/* eslint-disable jsx-a11y/no-noninteractive-element-interactions, jsx-a11y/no-noninteractive-tabindex */}
      <div
        className="message-reply-resize-handle"
        role="separator"
        tabIndex={0}
        aria-orientation="horizontal"
        aria-label={t('Resize message editor')}
        aria-controls="message-reply-writing-area"
        aria-keyshortcuts="ArrowUp ArrowDown Home End"
        aria-valuemin={88}
        aria-valuemax={
          composerHeight === null
            ? undefined
            : Math.max(88, formRef.current!.parentElement!.clientHeight * 0.8)
        }
        aria-valuenow={composerHeight ?? undefined}
        onPointerDown={startResize}
        onPointerMove={moveResize}
        onLostPointerCapture={() => {
          drag.current = null;
        }}
        onKeyDown={resizeWithKeyboard}
      />
      {/* eslint-enable jsx-a11y/no-noninteractive-element-interactions, jsx-a11y/no-noninteractive-tabindex */}
      <div
        id="message-reply-writing-area"
        className="tw:grid-row message-reply-editor-row"
      >
        <div className="tw:grid-col-12">
          {previewing ? (
            <section
              className="message-draft-preview"
              aria-label={t('Message preview')}
              aria-live="polite"
            >
              <small className="text-muted">{t('Message preview')}</small>
              {previewError ? (
                <div role="alert">
                  <p>{t('Failed to load preview. Please try again.')}</p>
                  <Button
                    type="button"
                    disabled={sending}
                    onClick={showPreview}
                  >
                    {t('Retry')}
                  </Button>
                </div>
              ) : previewContent === null ? (
                <p role="status">{t('Loading preview…')}</p>
              ) : (
                <MessageBubble className="message-sender-me">
                  <div className="message-main">
                    <div className="panel panel-default">
                      <RichText
                        className="panel-body"
                        content={previewContent}
                        messageFormatting
                        allowTrustrootsLinks
                      />
                    </div>
                  </div>
                </MessageBubble>
              )}
            </section>
          ) : (
            <div className="panel panel-default">
              <TrEditor
                key={editorKeyCounter}
                id="message-reply-content"
                messageFormatting
                text={content}
                onChange={text => onChange(text)}
                onSubmitShortcut={send}
              />
            </div>
          )}
        </div>
      </div>
      <div className="tw:grid-col-2 tw:sm:grid-col-12 message-reply-actions">
        <Button
          ref={editButton}
          type="button"
          className="message-preview-toggle"
          aria-pressed={previewing}
          disabled={sending || (!previewing && plainTextLength(content) === 0)}
          onClick={previewing ? edit : showPreview}
        >
          {previewing ? t('Edit') : t('Preview')}
        </Button>
        <small className="text-muted tw:max-sm:hidden">
          {t('Highlight text to change its appearance. {{shortcut}} to send.', {
            shortcut: sendShortcut,
          })}
        </small>
        <Button
          id="messageReplySubmit"
          intent="primary"
          className="message-reply-btn"
          type="submit"
          disabled={sending || hostingDisabled}
        >
          <i className="icon-send" />
          <span className="tw:max-sm:hidden">&nbsp;{t('Send')}</span>
        </Button>
      </div>
    </form>
  );
}
