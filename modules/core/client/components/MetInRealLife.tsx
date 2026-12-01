import React from 'react';
import { useTranslation } from 'react-i18next';
import Icon from './Icon';

export default function MetInRealLife() {
  const { t } = useTranslation('core');
  return (
    <span className="tw:inline-flex tw:items-center tw:gap-1.5 tw:text-sm tw:font-medium">
      <Icon icon="users" className="tw:text-primary" />
      {t('Met in real life')}
    </span>
  );
}
