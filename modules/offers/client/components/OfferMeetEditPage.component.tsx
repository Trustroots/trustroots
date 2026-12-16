import { Textarea } from '@trustroots/ui/Textarea';
import { DatePicker } from '@trustroots/ui/DatePicker';
import { useParams } from '@tanstack/react-router';
import React, { useMemo, useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Button } from '@trustroots/ui/Button';
import { Tab, Tabs, TabsList, TabsPanel } from '@trustroots/ui/Tabs';

import { saveFailureReason, useAnalytics } from '@trustroots/analytics/client';
import LoadingIndicator from '@/modules/core/client/components/LoadingIndicator';
import OfferLocationEditor from './OfferLocationEditor.component';
import { DEFAULT_LOCATION } from '@/modules/core/client/utils/constants';
import { createOffer, getOffer, updateOffer } from '../api/offers.api';
import type { CreateOfferRequest } from '../../shared/offer';
import { plainTextLength } from './offerEdit.helpers';
import MeetsExplanation from './MeetsExplanation.component';
import { Alert } from '@trustroots/ui/Alert';

const MIN_DESCRIPTION = 5;

interface MeetOffer {
  _id?: string;
  type: 'meet';
  description: string;
  location: [number, number] | null;
  validUntil: string | number | Date;
}

function defaultValidUntil() {
  const date = new Date();
  date.setDate(date.getDate() + 7);
  return date.toISOString();
}

export default function OfferMeetEditPage() {
  const { track } = useAnalytics();
  const { offerId } = useParams({ strict: false });
  const isNewOffer = !offerId;
  const [blankOffer] = useState<MeetOffer>(() => ({
    type: 'meet',
    description: '',
    location: null,
    validUntil: defaultValidUntil(),
  }));
  const [draft, setOffer] = useState<MeetOffer>();
  const [activeTab, setActiveTab] = useState(0);
  const { data: loaded } = useQuery({
    queryKey: ['meet-offer', offerId],
    queryFn: () => getOffer(offerId),
    select: (data): MeetOffer => ({
      ...data,
      type: 'meet',
      description: data.description || '',
      location: data.location || [DEFAULT_LOCATION.lat, DEFAULT_LOCATION.lng],
      validUntil: data.validUntil || defaultValidUntil(),
    }),
    enabled: !isNewOffer,
    retry: false,
  });
  const offer = draft ?? (isNewOffer ? blankOffer : loaded);
  const save = useMutation({
    mutationFn: (payload: CreateOfferRequest) =>
      isNewOffer
        ? createOffer(payload)
        : updateOffer(offer?._id || offerId!, payload),
    onSuccess: () => {
      track('offer_saved', {
        type: 'meet',
        action: isNewOffer ? 'create' : 'update',
      });
      window.location.assign('/offer/meet');
    },
    onError: (error: unknown) =>
      track('offer_save_failed', {
        type: 'meet',
        reason: saveFailureReason(error),
      }),
  });
  const isSaving = save.isPending || save.isSuccess;

  const descriptionLength = useMemo(
    () => plainTextLength(offer?.description),
    [offer?.description],
  );

  const hasLocation =
    Array.isArray(offer?.location) && offer.location.length === 2;
  const earliest = new Date().toISOString().slice(0, 10);
  const latest = defaultValidUntil().slice(0, 10);
  const [expiryDraft, setExpiryDraft] = useState<string>();
  const expiryInputValue =
    expiryDraft ??
    (offer && Number.isFinite(new Date(offer.validUntil).getTime())
      ? new Date(offer.validUntil).toISOString().slice(0, 10)
      : '');
  const hasValidExpiry =
    /^\d{4}-\d{2}-\d{2}$/.test(expiryInputValue) &&
    expiryInputValue >= earliest &&
    expiryInputValue <= latest &&
    Number.isFinite(Date.parse(expiryInputValue)) &&
    new Date(expiryInputValue).toISOString().startsWith(expiryInputValue);

  const loadedOffer = offer;
  if (!loadedOffer) {
    return (
      <div className="text-center text-muted">
        <LoadingIndicator />
      </div>
    );
  }

  function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (
      isSaving ||
      descriptionLength < MIN_DESCRIPTION ||
      !hasValidExpiry ||
      !hasLocation
    ) {
      return;
    }

    save.mutate({
      type: 'meet',
      description: loadedOffer!.description,
      location: loadedOffer!.location!,
      validUntil: new Date(
        expiryDraft ?? loadedOffer!.validUntil,
      ).toISOString(),
    });
  }

  return (
    <section className="offers-edit">
      <form autoComplete="off" noValidate onSubmit={handleSubmit}>
        {!isNewOffer && (
          <Button
            variant="outline"
            intent="primary"
            size="lg"
            className="pull-right"
            disabled={
              isSaving ||
              descriptionLength < MIN_DESCRIPTION ||
              !hasValidExpiry ||
              !hasLocation
            }
            type="submit"
          >
            Save and Exit
          </Button>
        )}

        <Button
          aria-label="Cancel adding a meet offer"
          variant="outline"
          intent="primary"
          size="lg"
          className="pull-right tw:max-sm:hidden"
          render={<a href="/offer/meet" />}
        >
          Cancel
        </Button>

        <Tabs value={activeTab} onValueChange={setActiveTab}>
          <TabsList variant="tabs" className="offer-tabs">
            <Tab value={0}>Details</Tab>
            <Tab disabled={descriptionLength < MIN_DESCRIPTION} value={1}>
              Location
            </Tab>
          </TabsList>
          <TabsPanel value={0}>
            <div className="tw:grid-row">
              <div className="tw:grid-col-12 tw:sm:grid-col-6 tw:sm:grid-push-6 text-center">
                <MeetsExplanation />
              </div>
              <div className="tw:grid-col-12 tw:sm:grid-col-6 tw:sm:grid-pull-6">
                <div className="panel panel-default">
                  <div className="panel-heading">
                    <h4 id="offerDescriptionLabel">
                      What is this about? <i>(required)</i>
                    </h4>
                  </div>
                  <div className="panel-body">
                    <Textarea
                      aria-labelledby="offerDescriptionLabel"
                      aria-required="true"
                      fieldSize="md"
                      className="offer-description"
                      onChange={({ target: { value } }) =>
                        setOffer({ ...loadedOffer, description: value })
                      }
                      placeholder="Write here..."
                      rows={8}
                      value={loadedOffer.description || ''}
                    />
                  </div>
                </div>

                <div className="panel panel-default">
                  <div className="panel-heading">
                    <h4 id="offerVisibilityLabel">
                      How long should this be visible?
                    </h4>
                  </div>
                  <div className="panel-body text-center">
                    <DatePicker
                      aria-labelledby="offerVisibilityLabel"
                      fieldSize="lg"
                      calendarLabel="Choose expiry date"
                      clearLabel="Clear date"
                      format="yyyy-mm-dd"
                      max={latest}
                      min={earliest}
                      onChange={setExpiryDraft}
                      value={expiryInputValue}
                    />
                    {!hasValidExpiry && (
                      <p role="alert">Please choose a valid expiry date.</p>
                    )}
                    <br />
                    <br />
                    <p className="lead">
                      Visible through{' '}
                      {hasValidExpiry &&
                        new Date(
                          expiryDraft ?? loadedOffer.validUntil,
                        ).toLocaleDateString(undefined, {
                          dateStyle: 'medium',
                          timeZone: 'UTC',
                        })}
                    </p>
                    <small className="text-muted">
                      You can set visibility at most seven days ahead.
                    </small>
                  </div>
                </div>
              </div>
            </div>
          </TabsPanel>
          <TabsPanel value={1}>
            {!hasLocation && (
              <Alert intent="info" role="status">
                Search for a place or move the map to set your meeting location.
              </Alert>
            )}
            <OfferLocationEditor
              location={loadedOffer.location}
              offerType="meet"
              onLocationChange={location =>
                setOffer({ ...loadedOffer, location })
              }
            />
          </TabsPanel>
        </Tabs>

        <div className="offer-meet-actions text-center">
          <br />
          {activeTab > 0 && (
            <Button
              aria-label="Previous section"
              variant="link"
              size="xl"
              onClick={() => setActiveTab(activeTab - 1)}
              type="button"
            >
              <span className="icon-left"></span>
              Back
            </Button>
          )}
          {activeTab < 1 && (
            <Button
              aria-label="Next section"
              intent="primary"
              size="xl"
              disabled={descriptionLength < MIN_DESCRIPTION}
              onClick={() => setActiveTab(activeTab + 1)}
              type="button"
            >
              Next
            </Button>
          )}
          {activeTab === 1 && (
            <Button
              aria-label="Finish editing and save"
              intent="primary"
              size="xl"
              disabled={isSaving || !hasValidExpiry || !hasLocation}
              type="submit"
            >
              Finish
            </Button>
          )}
        </div>
      </form>
    </section>
  );
}
