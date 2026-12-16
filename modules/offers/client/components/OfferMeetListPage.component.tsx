import RichText from '@/modules/core/client/components/RichText';
import { plainText } from '@/modules/core/client/utils/filters';
import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button } from '@trustroots/ui/Button';

import LoadingIndicator from '@/modules/core/client/components/LoadingIndicator';
import { useAnalytics } from '@trustroots/analytics/client';
import { deleteOffer, getOffers } from '../api/offers.api';
import type { OfferPayload } from '../../shared/offer';
import NoMeets from './NoMeets.component';
import lazyMap from '@/modules/core/client/components/lazyMap';

const OfferLocation = lazyMap(() => import('./OfferLocation.component'));

type MeetOffer = Omit<OfferPayload, '_id' | 'type' | 'validUntil'> & {
  _id: string;
  type: 'meet';
  validUntil: string;
};

interface OfferMeetListPageProps {
  user: { _id: string };
}

export default function OfferMeetListPage({ user }: OfferMeetListPageProps) {
  const { track } = useAnalytics();
  const queryClient = useQueryClient();
  const queryKey = ['meet-offers', user._id];
  const { data: offers = [], isPending: isLoading } = useQuery({
    queryKey,
    queryFn: async () =>
      (await getOffers(user._id, 'meet'))
        .filter(
          (offer): offer is MeetOffer =>
            offer._id !== undefined &&
            offer.type === 'meet' &&
            offer.validUntil !== undefined,
        )
        .sort(
          (left, right) =>
            new Date(right.validUntil).getTime() -
            new Date(left.validUntil).getTime(),
        ),
    retry: false,
  });
  const remove = useMutation({
    mutationFn: (offer: MeetOffer) => deleteOffer(offer._id),
    onSuccess: (_, offer) => {
      queryClient.setQueryData<MeetOffer[]>(queryKey, current =>
        current?.filter(item => item._id !== offer._id),
      );
      track('offer_deleted', { type: 'meet' });
    },
  });
  const isRemoving = remove.isPending;
  const [expandedDescriptions, setExpandedDescriptions] = useState<
    Record<string, boolean>
  >({});

  function handleRemove(offer: MeetOffer) {
    if (
      !isRemoving &&
      window.confirm('Are you sure you want to remove this?')
    ) {
      remove.mutate(offer);
    }
  }

  if (isLoading) {
    return (
      <div className="text-center text-muted">
        <LoadingIndicator />
      </div>
    );
  }

  return (
    <section className="offers-list">
      <div className="tw:grid-row">
        <div className="tw:grid-col-12 tw:sm:grid-col-10">
          <h3>Your meetups</h3>
        </div>
        <div className="tw:grid-col-12 tw:sm:grid-col-2 text-right">
          <Button
            aria-label="Add new meet offer"
            intent="primary"
            size="lg"
            render={<a href="/offer/meet/add" />}
          >
            Add new
          </Button>
        </div>
      </div>

      <hr className="hr-gray hr-tight" />

      {!offers.length && <NoMeets />}

      {offers.map(offer => (
        <div
          className="panel panel-default"
          id={`offer-${offer._id}`}
          key={offer._id}
        >
          <div className="panel-body">
            <OfferLocation
              location={offer.location || []}
              offerType={offer.type}
            />

            <br />
            <br />

            {!offer.description && (
              <div className="text-center text-muted">
                <em>No description!</em>
                <br />
                <br />
                <Button
                  intent="primary"
                  render={<a href={`/offer/meet/${offer._id}`} />}
                >
                  Write description
                </Button>
              </div>
            )}

            {offer.description && offer.description.length < 2000 && (
              <RichText content={offer.description} />
            )}

            {offer.description && offer.description.length >= 2000 && (
              <div>
                {!expandedDescriptions[offer._id] ? (
                  <div className="panel-more-wrap">
                    <div
                      className="panel-more-excerpt"
                      onClick={() =>
                        setExpandedDescriptions(current => ({
                          ...current,
                          [offer._id]: true,
                        }))
                      }
                      role="presentation"
                    >
                      {plainText(offer.description).slice(0, 2000)}
                    </div>
                    <div
                      className="panel-more-fade"
                      onClick={() =>
                        setExpandedDescriptions(current => ({
                          ...current,
                          [offer._id]: true,
                        }))
                      }
                      role="presentation"
                    >
                      Show more...
                    </div>
                  </div>
                ) : (
                  <RichText content={offer.description} />
                )}
              </div>
            )}

            <br />
            <br />

            <div className="text-center">
              <Button
                variant="outline"
                intent="primary"
                render={<a href={`/search?offer=${offer._id}`} />}
              >
                <span className="tw:max-sm:hidden">See on big map</span>
                <span className="tw:inline tw:sm:hidden">Big Map</span>
              </Button>
              &nbsp;
              <Button
                aria-label="Modify this meet offer"
                variant="outline"
                intent="primary"
                render={<a href={`/offer/meet/${offer._id}`} />}
              >
                Modify
              </Button>
              &nbsp;
              <Button
                aria-label="Remove this meet offer"
                variant="outline"
                intent="primary"
                disabled={isRemoving}
                onClick={() => handleRemove(offer)}
                type="button"
              >
                Remove
              </Button>
            </div>
          </div>
          <div className="panel-footer text-muted text-center">
            Will be hidden at{' '}
            {new Date(offer.validUntil)
              .toISOString()
              .slice(0, 16)
              .replace('T', ' ')}{' '}
            UTC
          </div>
        </div>
      ))}

      {offers.length > 0 && (
        <div className="text-center">
          <br />
          <Button
            intent="primary"
            size="lg"
            render={<a href="/offer/meet/add" />}
          >
            Add new meetup
          </Button>
        </div>
      )}
    </section>
  );
}
