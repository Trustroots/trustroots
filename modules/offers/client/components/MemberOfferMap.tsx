import React from 'react';
import { useQuery } from '@tanstack/react-query';

import { getOffers } from '../api/offers.api';
import ProfileOfferMap from './ProfileOfferMap';

export default function MemberOfferMap({ memberId }: { memberId: string }) {
  const { data: offer, isError } = useQuery({
    queryKey: ['member-host-offer', memberId],
    queryFn: async ({ signal }) =>
      (await getOffers(memberId, 'host', { signal }))[0] ?? null,
  });

  if (isError || !offer) return null;

  return <ProfileOfferMap offer={offer} height={160} />;
}
