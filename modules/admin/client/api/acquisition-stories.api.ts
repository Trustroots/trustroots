import axios, { api } from '@trustroots/core/http-client';

export async function getAcquisitionStories() {
  return api.post('/api/admin/acquisition-stories');
}

export async function flagAcquisitionStoryMember(userId: string) {
  await axios.post(
    `/api/admin/acquisition-stories/${encodeURIComponent(userId)}/flag`,
  );
}

export async function resendAcquisitionStoryConfirmation(
  userId: string,
): Promise<{ message: string }> {
  return api.post<{ message: string }>(
    `/api/admin/acquisition-stories/${userId}/resend-confirmation`,
  );
}
