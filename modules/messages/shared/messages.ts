/** Minimal public identity used beside a message or in an inbox thread. */
export interface MessageMember<Id = string> {
  _id: Id;
  updated?: string;
  displayName?: string;
  username?: string;
  avatarSource?: string;
  avatarUploaded?: boolean;
  avatarVersion?: string;
  emailHash?: string;
  additionalProvidersData?: {
    facebook?: { id?: string };
  };
}

export type MessageParticipant<Id = string> =
  | MessageMember<Id>
  | { _id: Id }
  | null;

/** Calendar dates describe the visit, without a time zone or booking status. */
export interface HostingDetails {
  guests: number;
  arrival?: string;
  departure?: string;
}

export const hostingDeclinePattern = /^\s*<p data-hosting="no"/;

export type HostingRequest = Pick<HostingDetails, 'departure'> | null;

export interface MessageConversationPage<Message = MessagePayload> {
  messages: Message[];
  /** Present when the sender must extend their profile to start this conversation. */
  profileMinimumLength?: number;
  readOnly?: boolean;
  hasUnansweredHostingMessage: boolean;
  hostingRequest: HostingRequest;
}

export interface MessageHostingContext {
  description: string;
  acknowledgementRequired: boolean;
}

/** POST /api/messages request. The server ignores `read`; the client sends false. */
export interface SendMessageRequest {
  userTo: string;
  content: string;
  read?: false;
  hostingDescriptionAcknowledged?: boolean;
  hostingDetails?: HostingDetails;
}

export interface MarkMessagesReadRequest {
  messageIds: string[];
}

export interface PreviewMessageRequest {
  content: string;
}

export interface MessagePayload<
  Id = string,
  Timestamp = string,
  Member = MessageMember<Id> | null,
> {
  _id: Id;
  content: string;
  plainText?: string;
  created: Timestamp;
  read: boolean;
  userFrom: Member;
  userTo: Member;
  hostingDetails?: HostingDetails;
  hostingDescriptionAcknowledged?: true;
}

/** Inbox message preview omits content and spam metadata. */
export interface MessageThreadSummary<Id = string, Timestamp = string> {
  _id: Id;
  read: boolean;
  updated: Timestamp;
  readOnly?: boolean;
  userFrom: MessageParticipant<Id>;
  userTo: MessageParticipant<Id>;
  message: { excerpt: string };
}

export interface PreviewMessageResponse {
  content: string;
}

export interface UnreadMessageCountResponse {
  unread: number;
}

export type MarkMessagesReadResponse = Record<string, never>;
