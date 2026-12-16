import { useTranslation } from 'react-i18next';
import { DatePicker } from '@trustroots/ui/DatePicker';
import SignupRecovery from './SignupRecovery.component';
import SparkpostDaily from './SparkpostDaily.component';
import { useQuery } from '@tanstack/react-query';
import React, { useState } from 'react';
import AdminHeader from './AdminHeader.component';
import AdminEmailNavigation from './AdminEmailNavigation.component';
import {
  getSparkpostOverview,
  getSparkpostPreview,
} from '../api/sparkpost.api';
import { Button } from '@trustroots/ui/Button';
import { Alert } from '@trustroots/ui/Alert';

function formatDateTime(value: string) {
  return value.slice(0, 16).replace('T', ' ');
}

function parseDateTime(value: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(value)) return null;
  const time = Date.parse(value.replace(' ', 'T') + ':00.000Z');
  return Number.isFinite(time) &&
    formatDateTime(new Date(time).toISOString()) === value
    ? time
    : null;
}

function Preview({ window }: { window: { from: string; to: string } }) {
  const [showAccounts, setShowAccounts] = useState(false);
  const { data, isError: error } = useQuery({
    queryKey: ['admin-sparkpost-preview', window],
    queryFn: () => getSparkpostPreview(window.from, window.to),
    retry: false,
  });
  if (error)
    return (
      <p role="alert">
        Could not load the preview. The server could not read the diagnostic
        data. Please try again.
      </p>
    );
  if (!data) return <p role="status">Loading preview…</p>;
  return (
    <section aria-label="Outage preview results">
      <h4>What we found</h4>
      <p>
        {formatDateTime(data.from)} to {formatDateTime(data.to)} UTC. The start
        is included; the end is excluded.
      </p>
      <Alert intent="info" role="note">
        <strong>Delivery unverified.</strong> This report cannot tell us how
        many emails were missed. It compares account status and stored job
        records, without checking individual deliveries with SparkPost.
      </Alert>
      <div className="table-responsive">
        <table className="table">
          <caption>Two separate counts for the selected period</caption>
          <thead>
            <tr>
              <th>What was counted</th>
              <th>Count</th>
              <th>What it means</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <th scope="row">New accounts awaiting confirmation</th>
              <td>
                <strong>{data.awaitingConfirmation}</strong>
                <br />
                <Button size="sm" onClick={() => setShowAccounts(true)}>
                  Review unconfirmed accounts
                </Button>
              </td>
              <td>
                Created during this period and still unconfirmed. Some members
                may have received an email but not confirmed it. Suspended and
                shadowbanned accounts are excluded.
              </td>
            </tr>
            <tr>
              <th scope="row">Email-job records marked complete</th>
              <td>
                <strong>{data.jobsInspected}</strong>
              </td>
              <td>
                Saved records of email tasks completed during this period,
                including notifications to existing members. A task could be
                marked complete even while sending was disabled.
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      {showAccounts && <SignupRecovery from={data.from} to={data.to} />}
      {data.capped && (
        <Alert intent="warning" role="note">
          Partial preview: only the first 1,000 completed jobs are included.
          Narrow the time window.
        </Alert>
      )}
      <p>
        To recover confirmations, we will need to identify affected accounts and
        generate fresh links. This page does not resend anything.
      </p>
      {!data.campaigns.length ? (
        <Alert intent="warning" role="note">
          No stored email-job records were found for this period. This does not
          mean zero emails were sent or missed: records may have been removed or
          may not match the search. The unconfirmed-account count above comes
          from user profiles and is independent of these records.
        </Alert>
      ) : (
        <table className="table table-striped">
          <caption>Completed jobs by campaign (delivery unverified)</caption>
          <thead>
            <tr>
              <th>Campaign</th>
              <th>Jobs</th>
            </tr>
          </thead>
          <tbody>
            {data.campaigns.map(row => (
              <tr key={row.campaign}>
                <td>{row.campaign}</td>
                <td>{row.count}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}

export default function AdminSparkpost() {
  const { t, i18n } = useTranslation('core');
  const [days, setDays] = useState('30');
  const [date, setDate] = useState('');
  const [from, setFrom] = useState('2026-10-28 07:30');
  const [to, setTo] = useState('2026-10-31 12:00');
  const [inputError, setInputError] = useState('');
  const [adjusted, setAdjusted] = useState(false);
  const [window, setWindow] = useState<{ from: string; to: string } | null>(
    null,
  );
  const { data, isError: error } = useQuery({
    queryKey: ['admin-sparkpost-overview', days],
    queryFn: () => getSparkpostOverview(days),
    retry: false,
  });
  return (
    <>
      <AdminHeader />
      <main className="tw:page-container">
        <h2>SparkPost email diagnostics</h2>
        <AdminEmailNavigation current="/admin/email/sparkpost" />
        <p>
          Inspect email delivery and review recovery candidates. Recovery emails
          are queued only after you review recipients and confirm.
        </p>
        <label htmlFor="sparkpost-period">Reporting period</label>{' '}
        <select
          id="sparkpost-period"
          value={days}
          onChange={event => {
            setDays(event.target.value);
            setDate('');
          }}
        >
          <option value="7">7 days</option>
          <option value="30">30 days</option>
          <option value="90">90 days</option>
        </select>
        <p>
          All dates are UTC. Sign-ups and private-message counts come from the
          current application database. Today is incomplete. Provider metrics
          cover the configured SparkPost account; they are not a one-to-one
          match with application activity.
        </p>
        {error ? (
          <p role="alert">
            Could not load email diagnostics. Change the period to try again.
          </p>
        ) : !data ? (
          <p role="status">Loading email diagnostics…</p>
        ) : (
          <>
            {data.provider !== 'ready' && (
              <Alert intent="warning" role="note">
                {data.provider === 'disabled'
                  ? 'SparkPost is not configured. Set SPARKPOST_API_KEY on the server to enable provider metrics.'
                  : 'SparkPost metrics are unavailable. Check provider access and configuration.'}
              </Alert>
            )}
            <div className="table-responsive">
              <table className="table table-striped">
                <caption>
                  Daily application activity and SparkPost delivery; — means
                  unavailable
                </caption>
                <thead>
                  <tr>
                    <th>Date (UTC)</th>
                    <th>Sign-ups</th>
                    <th>Private messages</th>
                    <th>SP sent</th>
                    <th>SP delivered</th>
                    <th>SP bounced</th>
                    <th>SP unique opens</th>
                    <th>SP complaints</th>
                    <th>Events</th>
                  </tr>
                </thead>
                <tbody>
                  {data.rows.map(row => (
                    <tr key={row.date}>
                      <td>{row.date}</td>
                      <td>{row.signups}</td>
                      <td>{row.messages}</td>
                      {[
                        row.sent,
                        row.delivered,
                        row.bounced,
                        row.opens,
                        row.complaints,
                      ].map((count, index) => (
                        <td key={index}>{count ?? '—'}</td>
                      ))}
                      <td>
                        {data.provider === 'ready' &&
                        Date.parse(row.date) >= Date.now() - 10 * 86400000 ? (
                          <Button
                            type="button"
                            size="sm"
                            onClick={() => setDate(row.date)}
                            aria-label={`Inspect events for ${row.date}`}
                          >
                            Inspect
                          </Button>
                        ) : (
                          'Unavailable'
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
        {date && <SparkpostDaily key={date} date={date} />}
        <hr />
        <h3>Preview a sending interruption</h3>
        <p>
          The suggested window covers the reported October 2026 interruption.
          Adjust it to the confirmed capture window. These inputs are UTC,
          regardless of your browser time zone. Nothing is sent or changed.
        </p>
        <p id="sparkpost-date-format">
          Use yyyy-mm-dd hh:mm (24-hour UTC). Future dates are changed to now.
          Maximum period: 31 days.
        </p>
        <form
          onSubmit={event => {
            event.preventDefault();
            setInputError('');
            setAdjusted(false);
            setWindow(null);
            const start = parseDateTime(from);
            const end = parseDateTime(to);
            if (start === null || end === null) {
              setInputError(
                'Enter valid dates as yyyy-mm-dd hh:mm, using the 24-hour clock (UTC).',
              );
              return;
            }
            const now = Date.now();
            const clampedStart = Math.min(start, now);
            const clampedEnd = Math.min(end, now);
            const fromIso = new Date(clampedStart).toISOString();
            const toIso = new Date(clampedEnd).toISOString();
            setFrom(formatDateTime(fromIso));
            setTo(formatDateTime(toIso));
            setAdjusted(start > now || end > now);
            if (clampedStart >= clampedEnd) {
              setInputError('The start must be earlier than the end.');
              return;
            }
            if (clampedEnd - clampedStart > 31 * 86400000) {
              setInputError('Choose a period of 31 days or less.');
              return;
            }
            setWindow({ from: fromIso, to: toIso });
          }}
        >
          <div className="form-group">
            <label htmlFor="sparkpost-from">From (UTC, inclusive)</label>
            <DatePicker
              id="sparkpost-from"
              calendarLabel={t('Choose start date (UTC)')}
              clearLabel={t('Clear date')}
              todayLabel={t('Today')}
              locale={i18n.language || 'en'}
              max={new Date().toISOString().slice(0, 10)}
              format="yyyy-mm-dd hh:mm"
              aria-describedby="sparkpost-date-format"
              required
              value={from}
              onChange={setFrom}
            />
          </div>
          <div className="form-group">
            <label htmlFor="sparkpost-to">To (UTC, exclusive)</label>
            <DatePicker
              id="sparkpost-to"
              calendarLabel={t('Choose end date (UTC)')}
              clearLabel={t('Clear date')}
              todayLabel={t('Today')}
              locale={i18n.language || 'en'}
              max={new Date().toISOString().slice(0, 10)}
              format="yyyy-mm-dd hh:mm"
              aria-describedby="sparkpost-date-format"
              required
              value={to}
              onChange={setTo}
            />
          </div>
          <Button intent="primary" type="submit">
            Preview completed jobs
          </Button>
        </form>
        {adjusted && (
          <p role="status">
            Future dates were changed to the current time (UTC).
          </p>
        )}
        {inputError && <p role="alert">{inputError}</p>}
        {window && <Preview key={JSON.stringify(window)} window={window} />}
      </main>
    </>
  );
}
