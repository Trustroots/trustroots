import http, { api } from '@trustroots/core/http-client';
import type { SupportStatus } from '../../../support/shared/statuses';

export interface SupportRequest {
  _id: string;
  category: string;
  sent: string;
  username?: string;
  email: string;
  message: string;
  subject?: string;
  lastActivityAt?: string;
  reportMember?: string;
  user?: string;
  reportedUser?: string;
  status?: SupportStatus | 'resolved';
  statusProvenance?: 'explicit' | 'missing';
}
export interface Page<T> {
  items: T[];
  page: number;
  hasMore: boolean;
}
export interface SupportQueueResponse extends Page<SupportRequest> {
  total: number;
  matchingTotal: number;
  statusCounts: Record<SupportStatus, number>;
  unconfirmedCount?: number;
}
export interface SupportAttachment {
  filename?: string;
  contentType?: string;
  size?: number;
}
export interface SupportConversationItem {
  _id: string;
  request: string;
  direction: 'inbound' | 'outbound';
  kind: 'initial' | 'reply' | 'acknowledgement';
  body: string;
  createdAt: string;
  authorId?: string;
  authorName?: string;
  deliveryState:
    | 'received'
    | 'queued'
    | 'sending'
    | 'accepted'
    | 'captured'
    | 'failed'
    | 'uncertain';
  attachments?: SupportAttachment[];
  oversized?: boolean;
  truncated?: boolean;
}
export interface SupportListFilters {
  status: string;
  category?: string;
  page: number;
  q?: string;
}
export interface SupportMember {
  _id: string;
  username: string;
  displayName: string;
  email: string;
  emailTemporary?: string;
  public: boolean;
  roles: string[];
  description?: string;
  tagline?: string;
  locationLiving?: string;
  locationFrom?: string;
  languages?: string[];
  pendingDeletion: boolean;
}
export interface InvestigationItem {
  _id: string;
  created: string;
  userFrom: { username: string; displayName: string } | null;
  userTo: { username: string; displayName: string } | null;
  content?: string;
  feedbackPublic?: string;
  recommend?: string;
  public?: boolean;
  shadowHidden?: boolean;
}
export interface MessageThrottleReview extends Page<{
  _id: string;
  created: string;
  content?: string;
  userTo?: { username: string } | null;
  shadowHidden?: boolean;
}> {
  windowStart: string;
  windowEnd: string;
}
export interface RepeatedMessageReview extends Page<{
  content: string;
  sendCount: number;
  recipientCount: number;
  firstSent: string;
  lastSent: string;
}> {
  windowStart: string;
  windowEnd: string;
}
export async function load<T>(path: string): Promise<T> {
  return api.get<T>(path);
}
export async function resendSignupConfirmation(id: string) {
  await http.post(
    `/api/admin/support-members/${encodeURIComponent(id)}/resend-confirmation`,
  );
}

export function getSupportMember(identifier: string) {
  return load<SupportMember>(
    `/api/admin/support-members/${encodeURIComponent(identifier)}`,
  );
}

export async function listRequests(filters: SupportListFilters) {
  const query = new URLSearchParams({
    status: filters.status,
    page: String(filters.page),
  });
  if (filters.category) query.set('category', filters.category);
  if (filters.q) query.set('q', filters.q);
  return load<SupportQueueResponse>(`/api/admin/support?${query.toString()}`);
}

export async function setStatus(id: string, status: SupportStatus) {
  await http.patch(`/api/admin/support/${encodeURIComponent(id)}`, { status });
}

export async function loadConversation(id: string, page: number) {
  return load<Page<SupportConversationItem>>(
    `/api/admin/support/${encodeURIComponent(id)}/conversation?page=${page}`,
  );
}

export async function sendReply(
  id: string,
  body: string,
  idempotencyKey: string,
) {
  return api.post<SupportConversationItem>(
    `/api/admin/support/${encodeURIComponent(id)}/replies`,
    { body, idempotencyKey },
  );
}

export async function retryReply(
  id: string,
  messageId: string,
  idempotencyKey: string,
  confirmUncertain = false,
) {
  return api.post<SupportConversationItem>(
    `/api/admin/support/${encodeURIComponent(id)}/replies/${encodeURIComponent(messageId)}/retry`,
    { idempotencyKey, ...(confirmUncertain ? { confirmUncertain: true } : {}) },
  );
}

export async function setMemberFlag(
  id: string,
  flagged: boolean,
): Promise<void> {
  await http.patch(
    `/api/admin/support-members/${encodeURIComponent(id)}/flag`,
    { flagged },
  );
}
