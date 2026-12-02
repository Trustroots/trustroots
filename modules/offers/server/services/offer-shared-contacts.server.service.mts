import type { PipelineStage, Types } from 'mongoose';
import { findConfirmedContactIds } from '../../../contacts/server/services/confirmed-contacts.server.service.mts';
import { restrictedMessagingRoles } from '../../../core/server/services/user-roles.server.service.mts';

// Stryker disable next-line ArrayDeclaration: the inserted string is neither a restricted role nor a member ObjectId.
const missingProfileValues: never[] = [];

export async function offerSharedContactsStages(
  viewerId: Types.ObjectId,
  blocked: Types.ObjectId[],
  connectionIds: Types.ObjectId[],
): Promise<PipelineStage[]> {
  const directContacts = await findConfirmedContactIds(viewerId);
  const blockedIds = new Set(blocked.map(String));
  const eligibleContacts = directContacts.filter(
    id => !blockedIds.has(String(id)),
  );

  const excludedOwners = [viewerId, ...blocked];
  if (eligibleContacts.length === 0) {
    return [
      {
        $match: {
          'user._id': { $in: connectionIds, $nin: excludedOwners },
          'user.blocked': { $ne: viewerId },
        },
      },
    ];
  }

  const connections = new Set(connectionIds.map(String));
  // A confirmed contact excluded from Connections by a negative Experience
  // cannot re-enter Connections + through a shared-contact path.
  const excludedDirectContacts = directContacts.filter(
    id => !connections.has(String(id)),
  );

  return [
    {
      $match: {
        'user._id': { $nin: [...excludedOwners, ...excludedDirectContacts] },
        'user.blocked': { $ne: viewerId },
      },
    },
    // Both endpoints are indexed and confirmation does not depend on direction.
    {
      $lookup: {
        from: 'contacts',
        localField: 'user._id',
        foreignField: 'userFrom',
        as: 'contactsFromOwner',
      },
    },
    {
      $lookup: {
        from: 'contacts',
        localField: 'user._id',
        foreignField: 'userTo',
        as: 'contactsToOwner',
      },
    },
    {
      $set: {
        sharedContactIds: {
          $setIntersection: [
            eligibleContacts,
            {
              $concatArrays: [
                confirmedEndpoints('$contactsFromOwner', 'userTo'),
                confirmedEndpoints('$contactsToOwner', 'userFrom'),
              ],
            },
          ],
        },
      },
    },
    {
      $lookup: {
        from: 'users',
        localField: 'sharedContactIds',
        foreignField: '_id',
        as: 'sharedContactUsers',
      },
    },
    {
      $set: {
        contactsInCommon: {
          $map: {
            input: {
              $filter: {
                input: '$sharedContactUsers',
                as: 'contact',
                cond: {
                  $and: [
                    { $eq: ['$$contact.public', true] },
                    {
                      $eq: [
                        {
                          $setIntersection: [
                            {
                              $ifNull: [
                                '$$contact.roles',
                                missingProfileValues,
                              ],
                            },
                            restrictedMessagingRoles,
                          ],
                        },
                        [],
                      ],
                    },
                    {
                      $not: [
                        {
                          $in: [
                            '$$contact._id',
                            {
                              $ifNull: ['$user.blocked', missingProfileValues],
                            },
                          ],
                        },
                      ],
                    },
                    {
                      $eq: [
                        {
                          $setIntersection: [
                            {
                              $ifNull: [
                                '$$contact.blocked',
                                missingProfileValues,
                              ],
                            },
                            [viewerId, '$user._id'],
                          ],
                        },
                        [],
                      ],
                    },
                  ],
                },
              },
            },
            as: 'contact',
            in: {
              _id: { $toString: '$$contact._id' },
              displayName: '$$contact.displayName',
              username: '$$contact.username',
            },
          },
        },
      },
    },
    {
      $match: {
        $or: [
          { 'user._id': { $in: connectionIds } },
          { 'contactsInCommon.0': { $exists: true } },
        ],
      },
    },
  ];
}

function confirmedEndpoints(input: string, endpoint: 'userTo' | 'userFrom') {
  return {
    $map: {
      input: {
        $filter: {
          input,
          as: 'contact',
          cond: { $eq: ['$$contact.confirmed', true] },
        },
      },
      as: 'contact',
      in: `$$contact.${endpoint}`,
    },
  };
}
