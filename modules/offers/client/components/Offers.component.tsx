import React from 'react';
import {
  skipToken,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';

import { getOffers, updateOffer } from '../api/offers.api';
import type { OfferPayload } from '../../shared/offer';
import { hasHostingLocation } from './offerEdit.helpers';
import OffersPresentational from './OffersPresentational';

interface ProfileSummary {
  _id?: string;
  username?: string;
  public?: boolean;
}

interface OffersProps {
  authUser?: ProfileSummary | null;
  profile?: ProfileSummary | null;
}

export default function Offers({ profile, authUser }: OffersProps) {
  const profileId = profile?._id;
  const queryClient = useQueryClient();
  // Only the owner receives precise coordinates.
  const queryKey = ['profile-host-offer', profileId, authUser?._id];
  const { data: offer } = useQuery({
    queryKey,
    queryFn: profileId
      ? async ({ signal }) =>
          (await getOffers(profileId, 'host', { signal }))?.[0] ?? null
      : skipToken,
    gcTime: 0,
    refetchOnWindowFocus: false,
    retry: false,
  });
  const save = useMutation({
    mutationKey: queryKey,
    mutationFn: ({ _id, location, meetingStatus }: OfferPayload) =>
      updateOffer(_id, { location, meetingStatus }),
    onSuccess: (_, savedOffer) => {
      queryClient.setQueryData(queryKey, savedOffer);
    },
  });

  // Only a successful empty response means the member is not hosting.
  if (offer === undefined) return null;

  const isOwnOffer = authUser?._id === profileId;
  return (
    <OffersPresentational
      isOwnOffer={isOwnOffer}
      isUserPublic={Boolean(authUser?.public)}
      offer={offer ?? { status: 'no' }}
      onMeetingStatusChange={
        isOwnOffer && offer?._id && hasHostingLocation(offer.location)
          ? meetingStatus => {
              if (!queryClient.isMutating({ mutationKey: queryKey })) {
                save.mutate({ ...offer, meetingStatus });
              }
            }
          : undefined
      }
      isSavingMeeting={save.isPending}
      meetingError={save.isError}
      username={profile?.username}
    />
  );
}
