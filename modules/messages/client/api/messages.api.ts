import axios from '@trustroots/core/http-client';
import { nextPageParams } from './pagination';
import type {
  MarkMessagesReadRequest,
  MarkMessagesReadResponse,
  MessageMember,
  MessagePayload,
  MessageTemplates,
  MessageThreadSummary,
  PreviewMessageRequest,
  PreviewMessageResponse,
  SendMessageRequest,
  UnreadMessageCountResponse,
} from '../../shared/messages';

export type MessageUser = MessageMember;
export type Message = MessagePayload;
export type { MessageThreadSummary };

export type RequestParams = Record<
  string,
  string | string[] | number | boolean | undefined
>;
export type PageParams = Record<string, string | string[] | number | undefined>;

async function fetchWithNextParams<Data = unknown>(
  url: string,
  params: RequestParams,
): Promise<{ data: Data; nextParams?: PageParams }> {
  const { data, headers } = await axios.get<Data>(url, { params });
  const nextParams = nextPageParams(headers.link);
  return { data, nextParams };
}

export async function fetchThreads(
  params: RequestParams = {},
): Promise<{ threads: MessageThreadSummary[]; nextParams?: PageParams }> {
  const { data: threads, nextParams } = await fetchWithNextParams<
    MessageThreadSummary[]
  >('/api/messages', params);
  return { threads, nextParams };
}

export async function fetchMessages(
  userId: string,
  params: RequestParams = {},
): Promise<{ messages: Message[]; nextParams?: PageParams }> {
  const { data: messages, nextParams } = await fetchWithNextParams<Message[]>(
    `/api/messages/${userId}`,
    params,
  );
  return { messages, nextParams };
}

export async function sendMessage(
  userToId: string,
  content: string,
): Promise<import('axios').AxiosResponse<Message>> {
  const payload: SendMessageRequest = {
    userTo: userToId,
    content,
    read: false,
  };
  return await axios.post<Message>('/api/messages', payload);
}

export async function markRead(messageIds: string[]): Promise<void> {
  const payload: MarkMessagesReadRequest = { messageIds };
  await axios.post<MarkMessagesReadResponse>('/api/messages-read', payload);
}

export async function unreadCount(): Promise<number> {
  // The poller asks every 30 seconds; an ended session is not an error here.
  const {
    data: { unread },
  } = await axios.get<UnreadMessageCountResponse>('/api/messages-count', {
    expectedStatuses: [401, 403],
  });
  return unread;
}

export async function previewMessage(content: string): Promise<string> {
  const payload: PreviewMessageRequest = { content };
  const { data } = await axios.post<PreviewMessageResponse>(
    '/api/messages-preview',
    payload,
  );
  return data.content;
}

export async function fetchMessageTemplates(): Promise<MessageTemplates> {
  const { data } = await axios.get<MessageTemplates>('/api/message-templates');
  return data;
}

export async function saveMessageTemplates(
  templates: MessageTemplates,
): Promise<void> {
  await axios.put('/api/message-templates', templates);
}
