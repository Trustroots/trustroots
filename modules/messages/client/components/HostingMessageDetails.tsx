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
    <div className="message-hosting-details">
      <strong>{t('Hosting details')}</strong>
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
      {hostingDescriptionAcknowledged && (
        <span>{t('Sender confirmed they read the hosting description.')}</span>
      )}
    </div>
  );
}
