import axios, { api } from '@trustroots/core/http-client';
import type {
  ContactConfirmation,
  ContactListEntry,
  ContactRecord,
} from '../types';
import { readApiError } from '@/modules/users/client/utils/api-error';

export interface ContactRequest {
  friendUserId: string;
  message?: string;
}

export async function remove(contactId: string): Promise<void> {
  await axios.delete(`/api/contact/${contactId}`);
}

export async function getContactsCommon(
  id: string,
): Promise<ContactListEntry[]> {
  return api.get(`/api/contacts/${id}/common`);
}

export async function getByUserId(
  userId: string,
): Promise<ContactRecord | null> {
  try {
    // 404 means "not a contact".
    return await api.get(`/api/contact-by/${userId}`, {
      expectedStatuses: [404],
    });
  } catch (error: unknown) {
    if (readApiError(error).status === 404) return null;
    throw error;
  }
}

export async function getByContactId(
  contactId: string,
): Promise<ContactConfirmation> {
  return api.get(`/api/contact/${contactId}`);
}

export async function list(listUserId: string): Promise<ContactListEntry[]> {
  return api.get(`/api/contacts/${listUserId}`);
}

export async function create({
  friendUserId,
  message,
}: ContactRequest): Promise<ContactRecord> {
  // 409 means "already connected or requested"; the caller shows that.
  return api.post(
    '/api/contact',
    { friendUserId, message },
    { expectedStatuses: [409] },
  );
}

export async function confirm(contactId: string): Promise<ContactRecord> {
  return api.put(`/api/contact/${contactId}`, {
    confirm: true,
  });
}
