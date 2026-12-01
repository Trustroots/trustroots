import mongoose, { type Types } from 'mongoose';

type Id = Types.ObjectId | string;

interface MeetingMarker {
  user: Types.ObjectId;
  otherUser: Types.ObjectId;
  metInRealLife: boolean;
}

interface MeetingExperience {
  userFrom: Types.ObjectId;
  userTo: Types.ObjectId;
  public: boolean;
  removedAt?: Date;
  interactions: { met: boolean; guest: boolean; host: boolean };
}

const ConversationMet = mongoose.model<MeetingMarker>('ConversationMet');
const Experience = mongoose.model<MeetingExperience>('Experience');

function interactionQuery() {
  return {
    $or: [
      { 'interactions.met': true },
      { 'interactions.guest': true },
      { 'interactions.host': true },
    ],
  };
}

export async function effectiveMetInRealLife(
  viewerId: Id,
  otherUserId: Id,
): Promise<boolean> {
  return (await effectiveMetInRealLifeForPairs(viewerId, [otherUserId])).has(
    otherUserId.toString(),
  );
}

export async function effectiveMetInRealLifeForPairs(
  viewerId: Id,
  otherUserIds: Id[],
): Promise<Set<string>> {
  if (otherUserIds.length === 0) return new Set();
  const markers = await ConversationMet.find({
    user: viewerId,
    otherUser: { $in: otherUserIds },
    metInRealLife: true,
  })
    .select('otherUser')
    .lean()
    .exec();
  const effective = new Set(markers.map(marker => marker.otherUser.toString()));
  const experiences = await Experience.find({
    $and: [
      { removedAt: { $exists: false } },
      interactionQuery(),
      {
        $or: [
          { userFrom: viewerId, userTo: { $in: otherUserIds } },
          { userFrom: { $in: otherUserIds }, userTo: viewerId, public: true },
        ],
      },
    ],
  })
    .select('userFrom userTo')
    .lean()
    .exec();
  for (const experience of experiences) {
    effective.add(
      experience.userFrom.toString() === viewerId.toString()
        ? experience.userTo.toString()
        : experience.userFrom.toString(),
    );
  }
  return effective;
}
