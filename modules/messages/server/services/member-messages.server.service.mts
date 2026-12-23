import mongoose, { type Types } from 'mongoose';
import type { MemberDataProvider } from '../../../core/server/server-module.mts';
import { selectMember } from '../../../users/server/services/data-export-canonical.server.service.mts';
import type { MessageRecord } from '../models/message.server.model.mts';
import type { ThreadRecord } from '../models/thread.server.model.mts';

// A thread records the direction of its latest delivered message.
export function findAwaitingReplyIds(viewerId: Types.ObjectId) {
  return mongoose
    .model<ThreadRecord>('Thread')
    .distinct('userTo', { userFrom: viewerId })
    .exec();
}

// A block does not make an otherwise hidden incoming message visible.
export async function findConversationPeers(
  viewer: Types.ObjectId,
  peers: Types.ObjectId[],
) {
  if (!peers.length) return new Set<string>();
  const messages = mongoose.model<MessageRecord>('Message');
  const [sent, received] = await Promise.all([
    messages.distinct('userTo', { userFrom: viewer, userTo: { $in: peers } }),
    messages.distinct('userFrom', {
      userTo: viewer,
      userFrom: { $in: peers },
      shadowHidden: { $ne: true },
    }),
  ]);
  return new Set([...sent, ...received].map(String));
}

export const memberMessages = {
  export: {
    section: 'messages',
    read: async userId => {
      const messages = await mongoose
        .model<MessageRecord>('Message')
        .find({ userFrom: userId })
        .sort({ created: 1 })
        .populate('userTo', 'username displayName')
        .lean();
      return messages.map(({ _id, created, content, read, userTo }) => ({
        _id,
        created,
        content,
        read,
        userTo: selectMember(userTo),
      }));
    },
  },
  removal: {
    remove: async ({ _id }) => {
      await mongoose
        .model<MessageRecord>('Message')
        .updateMany({ userTo: _id }, { $set: { notificationCount: 2 } });
    },
  },
} satisfies MemberDataProvider;
