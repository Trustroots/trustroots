import React from 'react';
import { useTranslation } from 'react-i18next';
import { Badge } from '@trustroots/ui/Badge';
import {
  skipToken,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';

import { getOffers, updateOffer } from '../api/offers.api';
import type { OfferPayload } from '../../shared/offer';
import { hasHostingLocation } from './offerEdit.helpers';
import { hostStatusLabel } from './hostStatusLabel';
import { hostStatusIntent } from './hostStatusIntent';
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

function useHostOffer({ profile, authUser }: OffersProps) {
  const profileId = profile?._id;
  // Only the owner receives precise coordinates.
  const queryKey = ['profile-host-offer', profileId, authUser?._id];
  const { data: offer, isError } = useQuery({
    queryKey,
    queryFn: profileId
      ? async ({ signal }) =>
          (await getOffers(profileId, 'host', { signal }))?.[0] ?? null
      : skipToken,
    gcTime: 0,
    refetchOnWindowFocus: false,
    retry: false,
  });
  return { offer, queryKey, isError, isOwnOffer: authUser?._id === profileId };
}

export function ProfileHostingLink({
  profile,
  authUser,
  onClick,
}: OffersProps & { onClick: React.MouseEventHandler<HTMLAnchorElement> }) {
  const { t } = useTranslation('offers');
  const { offer, isError, isOwnOffer } = useHostOffer({ profile, authUser });
  if (offer === undefined || isError || (!isOwnOffer && !authUser?.public)) {
    return null;
  }

  const status = offer?.status ?? 'no';
  return (
    <a href={`/profile/${profile?.username}/accommodation`} onClick={onClick}>
      <Badge intent={hostStatusIntent[status]} variant="outline">
        {hostStatusLabel(status, key => String(t(key)))}
      </Badge>
    </a>
  );
}

export default function Offers({ profile, authUser }: OffersProps) {
  const queryClient = useQueryClient();
  const { offer, queryKey, isOwnOffer } = useHostOffer({ profile, authUser });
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
