import axios, { api } from '@trustroots/core/http-client';
import type {
  MiniProfile,
  OwnProfile,
  PublicProfile,
  UpdateProfileRequest,
} from '../../shared/profile.ts';
import type { ClientOwnProfile } from '../types.ts';

export type UserUpdate = UpdateProfileRequest;

export async function recordSafetyPageVisit(): Promise<void> {
  await axios.put('/api/users/me/safety-visit');
}

export async function nostrChallenge(nostrNpub: string) {
  const { event } = await api.post<{
    event: import('nostr-tools').EventTemplate;
  }>('/api/users/nostr/challenge', { nostrNpub });
  return event;
}

export interface PasswordChangeResult {
  user: ClientOwnProfile;
}

export interface ProfileRemovalResult {
  message?: string;
}

export interface ChangePasswordInput {
  currentPassword: string;
  newPassword: string;
  verifyPassword: string;
}

export async function update(data: UserUpdate): Promise<OwnProfile> {
  return api.put<OwnProfile>('/api/users', data);
}

export async function fetch(
  username: string,
): Promise<PublicProfile | OwnProfile> {
  // 404 is a removed, blocked or unknown member; profiles and threads show that.
  return api.get<PublicProfile | OwnProfile>(`/api/users/${username}`, {
    expectedStatuses: [404],
  });
}

export async function fetchMini(userId: string): Promise<MiniProfile> {
  return api.get<MiniProfile>(`/api/users/mini/${userId}`);
}

export async function uploadAvatar(file: File): Promise<void> {
  const formData = new FormData();
  formData.append('avatar', file);
  await axios.post('/api/users-avatar', formData, {
    timeout: 120000,
  });
}

export async function changePassword({
  currentPassword,
  newPassword,
  verifyPassword,
}: ChangePasswordInput): Promise<PasswordChangeResult> {
  return api.post('/api/users/password', {
    currentPassword,
    newPassword,
    verifyPassword,
  });
}

export async function resendEmailConfirmation(): Promise<void> {
  await axios.post('/api/auth/resend-confirmation');
}

export async function cancelEmailChange(
  newEmail: string,
): Promise<{ currentEmail: string }> {
  return api.post('/api/auth/cancel-email-change', {
    newEmail,
  });
}

export async function removeProfile(): Promise<ProfileRemovalResult> {
  return api.delete('/api/users');
}

export async function removeSocialAccount(
  provider: string,
): Promise<ClientOwnProfile> {
  return api.delete<ClientOwnProfile>(`/api/users/accounts/${provider}`);
}

export interface ProfileRemovalStatus {
  pending: boolean;
}

export async function getProfileRemovalStatus(): Promise<ProfileRemovalStatus> {
  return api.get<ProfileRemovalStatus>('/api/users/removal/pending');
}

export async function cancelProfileRemoval(): Promise<ProfileRemovalStatus> {
  return api.delete<ProfileRemovalStatus>('/api/users/removal/pending');
}
