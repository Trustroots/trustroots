import { Select } from '@trustroots/ui/Select';
import { Input } from '@trustroots/ui/Input';
// External dependencies
import React, { useState, useEffect, useRef } from 'react';
import { useMutation } from '@tanstack/react-query';
import useDesktopAutofocus from '@/modules/core/client/hooks/use-desktop-autofocus';
import { Trans, useTranslation } from 'react-i18next';

// Internal dependencies
import {
  useAnalytics,
  type SupportCategory as AnalyticsSupportCategory,
} from '@trustroots/analytics/client';
import { send } from '../api/support.api';
import usePersistentSupportMessage from '../hooks/use-persistent-support-message';
import { SUPPORT_CATEGORIES } from '../../shared/categories.ts';
import { VOLUNTEERING_DISCLAIMER } from '../../shared/volunteering-copy.ts';
import { Button } from '@trustroots/ui/Button';
import { Alert } from '@trustroots/ui/Alert';
import { Textarea } from '@trustroots/ui/Textarea';

type SupportUser = { displayName?: string; username?: string; email?: string };
type SupportFormProps = { user?: SupportUser | null };
type SupportCategory = keyof typeof SUPPORT_CATEGORIES;

/** The form's categories as snake_case analytics values. */
const ANALYTICS_CATEGORIES: Record<SupportCategory, AnalyticsSupportCategory> =
  {
    account: 'account',
    reportMember: 'report_member',
    reportBug: 'report_bug',
    volunteering: 'volunteering',
    other: 'other',
  };

export default function SupportForm({ user }: SupportFormProps) {
  const categoryInput = useDesktopAutofocus<HTMLSelectElement>();
  const { t } = useTranslation('support');
  const { track } = useAnalytics();
  // Keep literal keys discoverable by the translation extractor.
  const categoryLabels: Record<SupportCategory, string> = {
    account: t('Account help'),
    reportMember: t('Report a member'),
    reportBug: t('Report a bug'),
    volunteering: t('Help run Trustroots'),
    other: t('Other'),
  };
  const errorRef = useRef<HTMLDivElement>(null);
  const [reportMember, setReportMember] = useState('');
  const [category, setCategory] = useState<SupportCategory>('other');
  const [email, setEmail] = useState('');
  const [username, setUsername] = useState('');
  const [supportMessage, setSupportMessage] = usePersistentSupportMessage('');

  const {
    mutate,
    isPending: isSending,
    isError: sendingFailed,
    isSuccess: isSent,
    submittedAt,
  } = useMutation({
    mutationFn: () =>
      send({
        category,
        email,
        message: supportMessage,
        reportMember: category === 'reportMember' ? reportMember : '',
        username,
      }),
    onSuccess: () => {
      setSupportMessage(''); // Clear out message from browser cache
      track('support_request_sent', {
        signed_in: user ? 'yes' : 'no',
        category: ANALYTICS_CATEGORIES[category],
      });
    },
  });

  const onSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    mutate();
  };

  useEffect(() => {
    try {
      const url = new URL(String(document.location)).searchParams;
      const username = url.get('report');
      if (username) {
        setReportMember(username);
        setCategory('reportMember');
      } else {
        const requestedCategory = url.get('category');
        if (
          requestedCategory &&
          Object.prototype.hasOwnProperty.call(
            SUPPORT_CATEGORIES,
            requestedCategory,
          )
        ) {
          setCategory(requestedCategory as SupportCategory);
        }
      }
    } catch {
      // Backup in parsing errors, just grab the whole URL part
      setReportMember(document.location.search);
      if (document.location.search) {
        setCategory('reportMember');
      }
    }
  }, []);

  useEffect(() => {
    if (sendingFailed) {
      // Sending can scroll the form's error above the viewport. Bring it back
      // below the fixed navigation and announce it to keyboard users.
      errorRef.current?.focus({ preventScroll: true });
      errorRef.current?.scrollIntoView({ block: 'center' });
    }
  }, [sendingFailed, submittedAt]);

  if (isSent) {
    return (
      <>
        <p className="lead">
          <em>
            {t('Thanks for getting in touch!')}
            <br />
            <br />
            {t(
              'Your message has been sent to the Trustroots team. We’re a small team of volunteers, so a reply may take a little time. We appreciate your patience.',
            )}
          </em>
        </p>
        <p>
          <br />
          <br />
          <Trans t={t} ns="support">
            Return to <a href="/">home</a> or browse our{' '}
            <a href="/faq">frequently asked questions</a>.
          </Trans>
        </p>
      </>
    );
  }

  return (
    <div className="panel panel-default">
      <div className="panel-heading">
        <h4>
          {category === 'reportMember'
            ? t('Report member to support')
            : t('Contact us')}
        </h4>
      </div>
      <div className="panel-body">
        {category === 'reportMember' && (
          <p className="tw:text-[16px]">
            <strong>
              {t(
                'Consider writing an experience on the member’s profile. It’s the most useful way to share what happened with other members.',
              )}
            </strong>{' '}
            {t(
              'Trustroots support can only take action if the member has broken Trustroots rules.',
            )}
          </p>
        )}
        {sendingFailed && (
          <Alert intent="danger" role="alert" ref={errorRef} tabIndex={-1}>
            <strong>{t('Something went wrong sending your message.')}</strong>
            <br />
            {t('Please ensure you are connected to internet and try again.')}
          </Alert>
        )}
        <form
          name="supportForm"
          onSubmit={onSubmit}
          noValidate
          autoComplete="off"
          className="form-horizontal"
        >
          <div className="form-group">
            <label
              htmlFor="category"
              className="tw:sm:grid-col-3 control-label"
            >
              {t('What can we help with?')}
            </label>
            <div className="tw:sm:grid-col-9">
              <Select
                ref={categoryInput}
                id="category"
                fieldSize="lg"
                value={category}
                disabled={isSending}
                onChange={event => {
                  const value = event.target.value;
                  setCategory(value as SupportCategory);
                }}
              >
                {(Object.keys(SUPPORT_CATEGORIES) as SupportCategory[]).map(
                  value => (
                    <option key={value} value={value}>
                      {categoryLabels[value]}
                    </option>
                  ),
                )}
              </Select>
            </div>
          </div>
          {/* Reporting another profile */}
          {category === 'reportMember' && (
            <div className="form-group">
              <label className="tw:sm:grid-col-3 control-label">
                {t('Reported member')}
              </label>
              <div className="tw:sm:grid-col-9">
                {reportMember ? (
                  <p className="tw:mb-0 tw:py-[7px]">
                    <strong>{reportMember}</strong>
                  </p>
                ) : (
                  <p className="help-block">
                    {t('Please include the member’s username in your message.')}
                  </p>
                )}
                <p className="tw:mb-0 tw:py-[7px]">
                  <em>
                    {t(
                      'This message goes to Trustroots support, not to the member.',
                    )}
                  </em>
                </p>
                {user && (
                  <p>
                    {t(
                      'Reporting this member lets our support team read your entire conversation and all experiences between you, including unpublished feedback. They can also see identical messages the reported member sent to three or more different people in the 30 days before the report. This access continues after the report is resolved.',
                    )}
                  </p>
                )}
                <p className="tw:mb-0 tw:py-[7px]">
                  <em>
                    {t(
                      'If you or someone you know have witnessed or been a victim of a crime, please report it to the police immediately.',
                    )}
                  </em>
                </p>
              </div>
            </div>
          )}

          <div className="form-group">
            <label htmlFor="message" className="tw:sm:grid-col-3 control-label">
              {t('Message')}
            </label>
            <div className="tw:sm:grid-col-9">
              {category === 'volunteering' && (
                <p className="help-block" id="volunteering-help">
                  {t(VOLUNTEERING_DISCLAIMER)}
                </p>
              )}
              <Textarea
                rows={7}
                id="message"
                required
                aria-describedby={
                  category === 'volunteering'
                    ? 'volunteering-help message-help'
                    : 'message-help'
                }
                disabled={isSending}
                defaultValue={supportMessage}
                onChange={event => {
                  setSupportMessage(event.target.value);
                }}
              />
              <span className="help-block" id="message-help">
                {category === 'volunteering' && (
                  <>
                    {t(
                      'Briefly tell us about your interests, skills, and availability.',
                    )}{' '}
                    <a
                      href="https://team.trustroots.org/"
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      {t('Team Guide')}
                    </a>
                    <br />
                  </>
                )}
                {t(
                  'Our support team speaks several languages. Write in whichever language you prefer — English is helpful when you can.',
                )}
                <br />
              </span>
            </div>
          </div>

          {/* Name is sent only for logged in users, don't bother to ask it from non-logged users */}
          {user?.displayName && (
            <div className="form-group">
              <label className="tw:sm:grid-col-3 control-label">
                {t('Name')}
              </label>
              <div className="tw:sm:grid-col-9">
                <p className="tw:mb-0 tw:py-[7px]">{user.displayName}</p>
              </div>
            </div>
          )}

          <div className="form-group">
            <label
              htmlFor="username"
              className="tw:sm:grid-col-3 control-label"
            >
              {t('Username')}
            </label>
            <div className="tw:sm:grid-col-9">
              {user?.username ? (
                <p className="tw:mb-0 tw:py-[7px]">{user.username}</p>
              ) : (
                <Input
                  type="text"
                  fieldSize="lg"
                  id="username"
                  onChange={event => {
                    setUsername(event.target.value);
                  }}
                  disabled={isSending}
                />
              )}
            </div>
          </div>

          <div className="form-group">
            <label htmlFor="email" className="tw:sm:grid-col-3 control-label">
              {t('Email')}
            </label>
            <div className="tw:sm:grid-col-9">
              {user?.email ? (
                <p className="tw:mb-0 tw:py-[7px]">{user.email}</p>
              ) : (
                <Input
                  type="email"
                  id="email"
                  name="email"
                  fieldSize="lg"
                  disabled={isSending}
                  onChange={event => {
                    setEmail(event.target.value);
                  }}
                />
              )}
            </div>
          </div>

          <div className="form-group">
            <div className="tw:min-[576px]:grid-offset-3 tw:sm:grid-col-9">
              <Button
                type="submit"
                intent="primary"
                size="lg"
                disabled={isSending || supportMessage?.trim()?.length === 0}
              >
                {isSending ? t('Wait…') : t('Send')}
              </Button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
