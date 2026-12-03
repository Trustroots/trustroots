import mongoose, { type Types } from 'mongoose';
import { restrictedMessagingRoles } from '../../../core/server/services/user-roles.server.service.mts';
import type { ExperienceRecord } from '../../../experiences/server/models/experiences.server.model.mts';
import type { RelationshipRecord } from '../../../core/server/models/relationship.server.model.mts';

type Id = Types.ObjectId | string;

const Relationship = mongoose.model<RelationshipRecord>('Relationship');
const Experience = mongoose.model<ExperienceRecord>('Experience');

export function createMeetingWriter() {
  let pairIndexReady: Promise<void> | undefined;

  return async function setMetInRealLife(
    user: Types.ObjectId,
    otherUser: Types.ObjectId,
    metInRealLife: boolean,
  ) {
    // Production disables automatic indexing. Gate upserts on the unique index.
    pairIndexReady ??= Relationship.createIndexes().catch((error: unknown) => {
      pairIndexReady = undefined;
      throw error;
    });
    await pairIndexReady;
    const member = user.toHexString();
    const [firstMember, secondMember] = [
      member,
      otherUser.toHexString(),
    ].sort();
    const answer = member === secondMember ? 'secondMet' : 'firstMet';
    await Relationship.updateOne(
      { firstMember, secondMember },
      { $set: { [answer]: metInRealLife } },
      { upsert: true },
    );
  };
}

export const setMetInRealLife = createMeetingWriter();

// An explicit answer wins. Mutual published "met" Experiences count until then.
function applyAnswer(confirmed: Set<string>, peerId: string, answer?: boolean) {
  if (answer === true) confirmed.add(peerId);
  if (answer === false) confirmed.delete(peerId);
}

async function confirmations(viewerId: Id, peerIds: Id[]) {
  const own = new Set<string>();
  const peer = new Set<string>();
  if (peerIds.length) {
    const [markers, experiences] = await Promise.all([
      Relationship.find(
        {
          $or: [
            { firstMember: viewerId, secondMember: { $in: peerIds } },
            { secondMember: viewerId, firstMember: { $in: peerIds } },
          ],
        },
        'firstMember secondMember firstMet secondMet',
      ).lean(),
      Experience.find(
        {
          public: true,
          removedAt: { $exists: false },
          'interactions.met': true,
          $or: [
            { userFrom: viewerId, userTo: { $in: peerIds } },
            { userTo: viewerId, userFrom: { $in: peerIds } },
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
    const recordedByMe = new Set<string>();
    const recordedByThem = new Set<string>();
    for (const { userFrom, userTo } of experiences) {
      if (!userFrom) continue;
      if (String(userFrom._id) === String(viewerId)) {
        recordedByMe.add(String(userTo));
      } else recordedByThem.add(String(userFrom._id));
    }
    for (const peerId of recordedByMe) {
      if (!recordedByThem.has(peerId)) continue;
      own.add(peerId);
      peer.add(peerId);
    }
    for (const { firstMember, secondMember, firstMet, secondMet } of markers) {
      const firstIsViewer = String(firstMember) === String(viewerId);
      const peerId = String(firstIsViewer ? secondMember : firstMember);
      applyAnswer(own, peerId, firstIsViewer ? firstMet : secondMet);
      applyAnswer(peer, peerId, firstIsViewer ? secondMet : firstMet);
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
