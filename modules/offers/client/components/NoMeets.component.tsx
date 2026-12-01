// External dependencies
import { useTranslation } from 'react-i18next';
import React from 'react';

// Internal dependencies
import Icon from '@/modules/core/client/components/Icon';

export default function NoMeets() {
  const { t } = useTranslation('offers');

  return (
    <div className="content-empty">
      <Icon icon="users" size="3x" />
      <br />
      <p className="lead text-center">{String(t('No meetups to show.'))}</p>
    </div>
  );
}
