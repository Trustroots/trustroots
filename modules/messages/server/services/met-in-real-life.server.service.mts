import mongoose, { type Types } from 'mongoose';
import type { ExperienceRecord } from '../../../experiences/server/models/experiences.server.model.mts';
import type { ConversationMetRecord } from '../models/conversation-met.server.model.mts';

type Id = Types.ObjectId | string;

const ConversationMet =
  mongoose.model<ConversationMetRecord>('ConversationMet');
const Experience = mongoose.model<ExperienceRecord>('Experience');

export async function effectiveMetInRealLife(viewerId: Id, peerId: Id) {
  return (await effectiveMetInRealLifeForPairs(viewerId, [peerId])).has(
    String(peerId),
  );
}

export async function effectiveMetInRealLifeForPairs(
  viewerId: Id,
  peerIds: Id[],
): Promise<Set<string>> {
  if (!peerIds.length) return new Set();
  const [confirmed, experiences] = await Promise.all([
    ConversationMet.distinct('otherUser', {
      user: viewerId,
      otherUser: { $in: peerIds },
      metInRealLife: true,
    }),
    Experience.find(
      {
        removedAt: { $exists: false },
        $or: [
          { userFrom: viewerId, userTo: { $in: peerIds } },
          { userTo: viewerId, userFrom: { $in: peerIds }, public: true },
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
    ).lean(),
  ]);
  const met = new Set(confirmed.map(String));
  for (const { userFrom, userTo } of experiences) {
    met.add(String(userFrom.equals(viewerId) ? userTo : userFrom));
  }
  return met;
}
