import React from 'react';
import { useTranslation } from 'react-i18next';
import MeetingHandshakeIcon from './MeetingHandshakeIcon';

export default function MetInRealLife() {
  const { t } = useTranslation('core');
  return (
    <span className="tw:inline-flex tw:items-center tw:gap-1 tw:rounded-full tw:bg-[#dff8ef] tw:px-2.5 tw:py-1 tw:text-sm tw:font-medium tw:text-[#075d4a]">
      <MeetingHandshakeIcon />
      {t('Met in real life')}
    </span>
  );
}
