import type { RequestHandler } from 'express';
import {
  chatTopics,
  type ChatRoom,
} from '../../../tribes/shared/circle-chat.ts';
import { readCircleChat } from '../../../tribes/server/services/circle-chat.server.mts';
import type { ChatActivity } from '../../shared/chat-activity.ts';

export const getChatActivity: RequestHandler = async (_req, res) => {
  const rooms = Object.keys(chatTopics) as ChatRoom[];
  const result = await Promise.all(
    rooms.map(async (room): Promise<ChatActivity> => {
      try {
        const { messages } = await readCircleChat(room);
        const latest = messages.length
          ? Math.max(...messages.map(event => event.created_at))
          : null;
        return { room, activity: { count: messages.length, latest } };
      } catch {
        return { room, activity: null };
      }
    }),
  );
  res.set('Cache-Control', 'private, no-store').json(result);
};
