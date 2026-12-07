import mongoose, { type Types } from 'mongoose';
import type { MemberDataProvider } from '../../../core/server/server-module.mts';
import userMiniService from '../../../users/server/services/user-mini.server.service.mts';
import type { ContactRecord } from '../models/contacts.server.model.mts';

export interface ContactListItem extends Partial<ContactRecord> {
  _id?: Types.ObjectId;
  metInRealLife?: boolean;
  user: {
    _id: Types.ObjectId;
    username?: string;
    displayName?: string;
    locationFrom?: string;
    locationLiving?: string;
  };
}

/** Contacts of a member with the other party's mini profile. */
export function findContactList(
  userId: Types.ObjectId,
  includeUnconfirmed: boolean,
) {
  return mongoose
    .model<ContactRecord>('Contact')
    .aggregate<ContactListItem>([
      // Finds all documents where requested user id equals `userFrom` OR `userTo`
      // Optionally limits to documents with `confirmed:true` only
      {
        $match: {
          $or: [{ userFrom: userId }, { userTo: userId }],
          ...(includeUnconfirmed ? {} : { confirmed: true }),
        },
      },
      // Format results
      {
        $project: {
          // Normal contact document fields here
          _id: '$_id',
          confirmed: '$confirmed',
          created: '$created',
          userFrom: '$userFrom',
          userTo: '$userTo',
          // Project a new `user` field, picking ID of either `userFrom` or `userTo` field,
          // depending on which one equals to requested user. This is to avoid populating
          // requested user's profile, as it would just repeat on every document.
          user: {
            $cond: {
              if: {
                $eq: ['$userFrom', userId],
              },
              then: '$userTo',
              else: '$userFrom',
            },
          },
        },
      },
      // Populate user field: receives whole document of user
      // Because `$lookup`s return an array with one user `[{userObject}]`,
      // the helper unwinds it back to `{userObject}`
      // Existing relationship records may outlive a moderation action. Keep
      // restricted members out of all user-facing contact lists.
      ...userMiniService.visibleUserLookupStages({
        localField: 'user',
        as: 'user',
      }),

      // Another round of formating results as we now have `user` field populated
      {
        $project: {
          // Normal contact document fields here
          _id: '$_id',
          confirmed: '$confirmed',
          created: '$created',
          userFrom: '$userFrom',
          userTo: '$userTo',
          // Project here fields for the user which isn't the user who's list
          // we requested. I.e. "the other party"
          // Projection is derived from the shared mini profile service,
          // extended with contact-specific location fields.
          user: userMiniService.userMiniProjection('$user', {
            locationFrom: '$user.locationFrom',
            locationLiving: '$user.locationLiving',
          }),
        },
      },
    ])
    .exec();
}

export const memberContacts = {
  export: {
    section: 'contacts',
    read: async userId =>
      (await findContactList(userId, true)).map(
        ({ _id, confirmed, created, userFrom, userTo, user }) => ({
          _id,
          confirmed,
          created,
          userFrom,
          userTo,
          user: {
            _id: user._id,
            username: user.username,
            displayName: user.displayName,
          },
        }),
      ),
  },
  removal: {
    bestEffort: true,
    remove: async ({ _id }) => {
      await mongoose
        .model<ContactRecord>('Contact')
        .deleteMany({ $or: [{ userTo: _id }, { userFrom: _id }] });
    },
  },
} satisfies MemberDataProvider;
