import mongoose, { type Types } from 'mongoose';
import type { MessageRecord } from '../models/message.server.model.mts';
import type { ThreadRecord } from '../models/thread.server.model.mts';

// A thread records the direction of its latest delivered message.
export function findAwaitingReplyIds(viewerId: Types.ObjectId) {
  return mongoose
    .model<ThreadRecord>('Thread')
    .distinct('userTo', { userFrom: viewerId })
    .exec();
}

export async function readWrittenMessages(userId: Types.ObjectId | string) {
  const Message = mongoose.model<MessageRecord>('Message');
  return Message.find({ userFrom: userId })
    .sort({ created: 1 })
    .populate('userTo', 'username displayName')
    .lean();
}
