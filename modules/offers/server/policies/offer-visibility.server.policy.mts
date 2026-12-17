import type {
  AuthenticatedOfferUser,
  PopulatedOfferUser,
} from '../controllers/offers.server.contracts.mts';

export function viewerCircleIds(viewer: AuthenticatedOfferUser) {
  return viewer.member?.map(({ tribe }) => tribe._id) ?? [];
}

// Owners must still be able to manage their offer after leaving a circle.
export function canReadCircleOffer(
  viewer: AuthenticatedOfferUser | null | undefined,
  owner: PopulatedOfferUser | null,
): boolean {
  if (!viewer || !owner) return false;
  if (viewer._id.equals(owner._id)) return true;

  const circles = new Set(viewerCircleIds(viewer).map(String));
  return (
    owner.member?.some(({ tribe }) => circles.has(String(tribe._id))) ?? false
  );
}
