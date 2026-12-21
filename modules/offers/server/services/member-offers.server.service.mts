import { sharedOfferFields } from './offer-payload.server.service.mts';
import mongoose, { type Types } from 'mongoose';
import type { MemberDataProvider } from '../../../core/server/server-module.mts';

type ExportRecord = Record<string, unknown>;

interface ExportOfferRecord extends ExportRecord {
  _id: unknown;
  type: unknown;
  user: unknown;
  location: unknown;
  status?: unknown;
  description?: unknown;
  noOfferDescription?: unknown;
  maxGuests?: unknown;
  updated?: unknown;
  validUntil?: unknown;
  showOnlyInMyCircles?: unknown;
  createdAt?: unknown;
}

function selectOwnedOffer(offer: ExportOfferRecord): ExportRecord {
  return {
    _id: offer._id,
    type: offer.type,
    user: offer.user,
    location: offer.location,
    ...sharedOfferFields(offer),
    ...(offer.createdAt === undefined ? {} : { createdAt: offer.createdAt }),
  };
}

async function readOwnedOffers(
  userId: string | Types.ObjectId,
): Promise<ExportRecord[]> {
  const Offer = mongoose.model<ExportOfferRecord>('Offer');
  const offers = await Offer.find({ user: userId })
    .sort({ createdAt: 1 })
    .lean<ExportOfferRecord[]>();
  return offers.map(selectOwnedOffer);
}

export const memberOffers = {
  export: { section: 'hostingOffers', read: readOwnedOffers },
  removal: {
    bestEffort: true,
    remove: async ({ _id }) => {
      await mongoose.model('Offer').deleteMany({ user: _id });
    },
  },
} satisfies MemberDataProvider;
