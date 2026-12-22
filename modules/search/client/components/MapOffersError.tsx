import React from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@trustroots/ui/Button';

export type MapOffersStatus = 'ready' | 'loading' | { retry: () => void };

export default function MapOffersError({ retry }: { retry: () => void }) {
  const { t } = useTranslation('search');
  return (
    <div
      role="alert"
      className="tw:flex tw:flex-wrap tw:items-center tw:justify-center tw:gap-2 tw:rounded-lg tw:bg-white tw:p-3 tw:text-text tw:shadow-md"
    >
      {t('Could not load offers in this area.')}
      <Button type="button" onClick={retry}>
        {t('Try again')}
      </Button>
    </div>
  );
}
