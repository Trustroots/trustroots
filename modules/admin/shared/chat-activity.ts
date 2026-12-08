import type { ChatRoom } from '../../tribes/shared/circle-chat';

export interface ChatActivity {
  room: ChatRoom;
  activity: { count: number; latest: number | null } | null;
}
