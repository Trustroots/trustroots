import React from 'react';
import { useTranslation } from 'react-i18next';

export default function MetInRealLife() {
  const { t } = useTranslation('core');
  return (
    <span className="tw:inline-flex tw:items-center tw:gap-1 tw:rounded-full tw:bg-[#dff8ef] tw:px-2.5 tw:py-1 tw:text-sm tw:font-medium tw:text-[#075d4a]">
      <img
        src="/img/icons/meeting-handshake.svg"
        alt=""
        width={20}
        height={20}
        className="tw:shrink-0"
      />
      {t('Met in real life')}
    </span>
  );
}
