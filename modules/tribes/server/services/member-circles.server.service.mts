import mongoose, { type Types } from 'mongoose';
import type { MemberDataProvider } from '../../../core/server/server-module.mts';
import type { TribeRecord } from '../models/tribe.server.model.mts';

/** Update the cached member count of a circle. */
export function updateCount(
  id: Types.ObjectId | string,
  difference: number,
  returnUpdated = false,
) {
  return mongoose
    .model<TribeRecord>('Tribe')
    .findByIdAndUpdate(
      id,
      { $inc: { count: difference } },
      { new: returnUpdated },
    )
    .exec();
}

export const memberCircles = {
  removal: {
    remove: async ({ member }) => {
      // Admin deletion continues after a failure, so finish every write first.
      const results = await Promise.allSettled(
        member.map(({ tribe }) => updateCount(tribe, -1)),
      );
      for (const result of results) {
        if (result.status === 'rejected') throw result.reason;
      }
    },
  },
} satisfies MemberDataProvider;
