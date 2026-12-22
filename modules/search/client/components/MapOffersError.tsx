import React from 'react';
import { useTranslation } from 'react-i18next';
import { Alert } from '@trustroots/ui/Alert';
import { Button } from '@trustroots/ui/Button';

export type MapOffersStatus = 'ready' | 'loading' | { retry: () => void };

export default function MapOffersError({ retry }: { retry: () => void }) {
  const { t } = useTranslation('search');
  return (
    <Alert
      intent="danger"
      role="alert"
      className="tw:flex tw:flex-wrap tw:items-center tw:justify-center tw:gap-2 tw:shadow-md"
    >
      {t('Could not load offers in this area.')}
      <Button type="button" onClick={retry}>
        {t('Try again')}
      </Button>
    </Alert>
  );
}
