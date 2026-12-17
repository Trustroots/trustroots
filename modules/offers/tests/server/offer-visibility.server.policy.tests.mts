import { Types } from 'mongoose';
import { describe, expect, it } from 'vitest';
import {
  canReadCircleOffer,
  viewerCircleIds,
} from '../../server/policies/offer-visibility.server.policy.mts';

describe('Circle offer visibility', () => {
  const viewer = { _id: new Types.ObjectId() };
  const owner = { _id: new Types.ObjectId(), username: 'host' };

  it('requires both a viewer and an owner', () => {
    expect(canReadCircleOffer(undefined, owner)).toBe(false);
    expect(canReadCircleOffer(viewer, null)).toBe(false);
  });

  it('treats omitted memberships as empty, except for owner access', () => {
    expect(viewerCircleIds(viewer)).toEqual([]);
    expect(canReadCircleOffer(viewer, owner)).toBe(false);
    expect(
      canReadCircleOffer({ _id: new Types.ObjectId(owner._id) }, owner),
    ).toBe(true);
  });

  it('matches circle IDs by value anywhere in either membership list', () => {
    const shared = new Types.ObjectId();
    const first = new Types.ObjectId();
    const member = [{ tribe: first }, { tribe: shared }];
    const other = { tribe: { _id: new Types.ObjectId() } };
    const common = { tribe: { _id: new Types.ObjectId(shared) } };
    expect(viewerCircleIds({ ...viewer, member })).toEqual([first, shared]);
    expect(
      canReadCircleOffer({ ...viewer, member }, { ...owner, member: [other] }),
    ).toBe(false);
    expect(
      canReadCircleOffer(
        { ...viewer, member },
        { ...owner, member: [other, common] },
      ),
    ).toBe(true);
  });
});
