import mongoose, { type Types } from 'mongoose';
import { restrictedMessagingRoles } from '../../../core/server/services/user-roles.server.service.mts';
import type { ExperienceRecord } from '../../../experiences/server/models/experiences.server.model.mts';
import type { ConversationMetRecord } from '../models/conversation-met.server.model.mts';

type Id = Types.ObjectId | string;

const ConversationMet =
  mongoose.model<ConversationMetRecord>('ConversationMet');
const Experience = mongoose.model<ExperienceRecord>('Experience');

let pairIndexReady: Promise<void> | undefined;

export async function confirmMetInRealLife(
  user: Types.ObjectId,
  otherUser: Types.ObjectId,
) {
  // Production disables automatic indexing. Gate upserts on the unique index.
  pairIndexReady ??= ConversationMet.createIndexes().catch((error: unknown) => {
    pairIndexReady = undefined;
    throw error;
  });
  await pairIndexReady;
  await ConversationMet.updateOne(
    { user, otherUser },
    { $set: { metInRealLife: true } },
    { upsert: true },
  );
}

async function confirmations(viewerId: Id, peerIds: Id[]) {
  const own = new Set<string>();
  const peer = new Set<string>();
  if (peerIds.length) {
    const [markers, experiences] = await Promise.all([
      ConversationMet.find(
        {
          metInRealLife: true,
          $or: [
            { user: viewerId, otherUser: { $in: peerIds } },
            { otherUser: viewerId, user: { $in: peerIds } },
          ],
        },
        'user otherUser',
      ).lean(),
      Experience.find(
        {
          public: true,
          removedAt: { $exists: false },
          $or: [
            { userFrom: viewerId, userTo: { $in: peerIds } },
            { userTo: viewerId, userFrom: { $in: peerIds } },
          ],
          $and: [
            {
              $or: [
                { 'interactions.met': true },
                { 'interactions.guest': true },
                { 'interactions.host': true },
              ],
            },
          ],
        },
        'userFrom userTo',
      )
        .lean()
        .populate<{ userFrom: { _id: Types.ObjectId } | null }>({
          path: 'userFrom',
          select: '_id',
          match: { roles: { $nin: restrictedMessagingRoles } },
        }),
    ]);
    function record(author: Id, recipient: Id) {
      if (String(author) === String(viewerId)) own.add(String(recipient));
      else peer.add(String(author));
    }
    for (const marker of markers) record(marker.user, marker.otherUser);
    for (const { userFrom, userTo } of experiences) {
      if (userFrom) record(userFrom._id, userTo);
    }
  }
  return { own, peer };
}

export async function effectiveMetInRealLife(viewerId: Id, peerId: Id) {
  const { own, peer } = await confirmations(viewerId, [peerId]);
  const confirmedByMe = own.has(String(peerId));
  return {
    confirmedByMe,
    metInRealLife: confirmedByMe && peer.has(String(peerId)),
  };
}

export async function effectiveMetInRealLifeForPairs(
  viewerId: Id,
  peerIds: Id[],
) {
  const { own, peer } = await confirmations(viewerId, peerIds);
  return new Set([...own].filter(id => peer.has(id)));
}
