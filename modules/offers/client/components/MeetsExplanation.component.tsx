// External dependencies
import { useTranslation } from 'react-i18next';
import React from 'react';

// Internal dependencies
import Icon from '@/modules/core/client/components/Icon';

export default function MeetsExplanation() {
  const { t } = useTranslation('offers');

  return (
    <>
      <Icon icon="users" size="3x" className="text-muted tw:max-sm:hidden" />
      <p className="lead">
        <strong>
          {String(
            t(
              'Travelling? Organising an event? Just making a dinner and would like to invite people over?',
            ),
          )}
        </strong>
        <br />
        <br />
        {String(t('Choose how long your meetup stays visible on the map.'))}
      </p>
    </>
  );
}
