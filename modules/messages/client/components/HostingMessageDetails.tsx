import React from 'react';
import { useTranslation } from 'react-i18next';
import type { MessagePayload } from '../../shared/messages';
import { formatHostingDate, hostingDuration } from '../utils/hosting-dates';

export default function HostingMessageDetails({
  message: { hostingDetails, hostingDescriptionAcknowledged },
}: {
  message: Pick<
    MessagePayload,
    'hostingDetails' | 'hostingDescriptionAcknowledged'
  >;
}) {
  const { t } = useTranslation('messages');
  if (!hostingDetails) return null;
  const { guests, arrival, departure } = hostingDetails;

  return (
    <div className="message-hosting-details tw:mx-3 tw:grid tw:gap-1.5 tw:border-x-0 tw:border-t-0 tw:border-b tw:border-solid tw:border-emerald-900/15 tw:py-2.5 tw:wrap-anywhere tw:sm:mx-4 tw:sm:py-3">
      <strong className="tw:flex tw:items-center tw:gap-1.5 tw:text-emerald-900">
        <i className="icon-home" aria-hidden="true" />
        {t('Hosting details')}
      </strong>
      <div className="tw:flex tw:flex-wrap tw:gap-x-4 tw:gap-y-1 tw:text-[13px] tw:tabular-nums">
        <span>{t('Guests: {{count}}', { count: guests })}</span>
        {arrival && departure && (
          <>
            <span>
              {t('Arrival: {{date}}', { date: formatHostingDate(arrival) })}
            </span>
            <span>
              {t('Stay: {{count}} days', {
                count: hostingDuration(arrival, departure),
              })}
            </span>
          </>
        )}
      </div>
      {hostingDescriptionAcknowledged && (
        <span className="tw:text-[12px] tw:text-black/65">
          {t('Sender confirmed they read the hosting description.')}
        </span>
      )}
    </div>
  );
}
