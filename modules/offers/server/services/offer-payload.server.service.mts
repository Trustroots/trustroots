import type {
  OfferMutationResponse,
  OfferPayload,
  OfferSearchAggregationFeature,
  OfferSearchFeatureCollection,
} from '../../shared/offer.js';

const offerUpdateFields = [
  'status',
  'description',
  'noOfferDescription',
  'maxGuests',
  'location',
  'validUntil',
  'meetingStatus',
  'volunteering',
  'showOnlyInMyCircles',
  'requireHostingDescriptionAcknowledgement',
] as const;

export type OfferUpdateInput = Partial<
  Record<(typeof offerUpdateFields)[number], unknown>
>;

const sharedOptionalFields = [
  'status',
  'description',
  'noOfferDescription',
  'maxGuests',
  'updated',
  'validUntil',
  'showOnlyInMyCircles',
] as const satisfies readonly (keyof OfferPayload)[];

/** Only include defined fields shared by the API and member exports. */
export function sharedOfferFields<
  T extends Partial<Record<(typeof sharedOptionalFields)[number], unknown>>,
>(offer: T) {
  const fields: Partial<Pick<T, (typeof sharedOptionalFields)[number]>> = {};
  for (const key of sharedOptionalFields) {
    if (offer[key] !== undefined) fields[key] = offer[key];
  }
  return fields;
}

/** Pick only the fields exposed by the offer read endpoints. */
export function prepareOfferPayload<Id, Timestamp>(
  offer: OfferPayload<Id, Timestamp>,
): OfferPayload<Id, Timestamp> {
  return {
    _id: offer._id,
    type: offer.type,
    user: offer.user,
    location: offer.location,
    ...(offer.volunteering === undefined
      ? {}
      : { volunteering: offer.volunteering }),
    ...(offer.meetingStatus === undefined
      ? {}
      : { meetingStatus: offer.meetingStatus }),
    ...sharedOfferFields(offer),
    ...(offer.requireHostingDescriptionAcknowledgement === undefined
      ? {}
      : {
          requireHostingDescriptionAcknowledgement:
            offer.requireHostingDescriptionAcknowledgement,
        }),
  };
}

/** Pick writable fields from an unvalidated HTTP body for Mongoose casting. */
export function prepareOfferUpdateInput(
  body: Record<string, unknown>,
): OfferUpdateInput {
  const update: OfferUpdateInput = {};
  for (const field of offerUpdateFields) {
    if (body[field] !== undefined) update[field] = body[field];
  }
  return update;
}

/** Preserve the legacy create path, passing raw writable values to Mongoose. */
export function prepareNewOfferInput(
  body: Record<string, unknown>,
): OfferUpdateInput & { type?: unknown } {
  return { ...prepareOfferUpdateInput(body), type: body.type };
}

export function prepareOfferMutationResponse(
  message: OfferMutationResponse['message'],
): OfferMutationResponse {
  return { message };
}

/** Build public GeoJSON and convert Mongo [lat, lng] to GeoJSON [lng, lat]. */
export function prepareOfferSearchResults<Id extends { toString(): string }>(
  features: OfferSearchAggregationFeature<Id>[],
): OfferSearchFeatureCollection {
  return {
    features: features.map(feature => ({
      type: 'Feature',
      properties: {
        id: feature.properties.id.toString(),
        ...(feature.properties.status === undefined
          ? {}
          : { status: feature.properties.status }),
        ...(feature.properties.type === undefined
          ? {}
          : { type: feature.properties.type }),
        ...(feature.properties.offer === undefined
          ? {}
          : { offer: feature.properties.offer }),
        ...(feature.properties.awaitingReply ? { awaitingReply: true } : {}),
        ...(feature.properties.meeting ? { meeting: true } : {}),
        ...(feature.properties.volunteering ? { volunteering: true } : {}),

        ...(feature.properties.contactsInCommon === undefined
          ? {}
          : { contactsInCommon: feature.properties.contactsInCommon }),
      },
      geometry: {
        type: 'Point',
        coordinates: [
          feature.geometry.coordinates[1],
          feature.geometry.coordinates[0],
        ],
      },
    })),
    type: 'FeatureCollection',
  };
}
