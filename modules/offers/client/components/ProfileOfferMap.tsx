import React from 'react';
import { useTranslation } from 'react-i18next';

import lazyMap from '@/modules/core/client/components/lazyMap';
import type { Offer } from '../api/offers.api';

const OfferLocation = lazyMap(() => import('./OfferLocation.component'));

export default function ProfileOfferMap({
  offer,
  canEdit = false,
  height = 220,
}: {
  offer: Offer;
  canEdit?: boolean;
  height?: number;
}) {
  const { t } = useTranslation('offers');
  const isHosting = offer.status === 'yes' || offer.status === 'maybe';
  const canMeet =
    offer.meetingStatus === 'yes' || offer.meetingStatus === 'maybe';

  if ((!isHosting && !canMeet) || offer.location?.length !== 2) {
    return null;
  }

  return (
    <div className="offer-location-section">
      <div className="offer-location-heading">
        <span>
          {isHosting
            ? t('Approximate hosting location')
            : t('Approximate meeting location')}
        </span>
        {canEdit && <a href="/offer/host#location">{t('Edit location')}</a>}
      </div>
      <OfferLocation
        height={height}
        location={offer.location}
        offerStatus={isHosting ? offer.status : 'yes'}
        offerType={isHosting ? 'host' : 'meet'}
      />
    </div>
  );
}
