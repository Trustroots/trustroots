import type { UserUpdate } from '../api/users.api';

export const ANDROID_REQUEST = 'trustroots.nostr.pending';

export type AndroidRequest = {
  operationId: string;
  userId: string;
  expiresAt: number;
  draft: UserUpdate;
  purpose: 'import' | 'sign';
};

export function saveAndroidRequest(request: AndroidRequest) {
  window.localStorage.setItem(ANDROID_REQUEST, JSON.stringify(request));
}

export function readAndroidRequest(): AndroidRequest | null {
  try {
    const value = window.localStorage.getItem(ANDROID_REQUEST);
    return value ? (JSON.parse(value) as AndroidRequest) : null;
  } catch {
    return null;
  }
}

export function updateAndroidRequestDraft(
  operationId: string,
  draft: UserUpdate,
) {
  const pending = readAndroidRequest();
  if (!pending || pending.operationId !== operationId) return false;
  saveAndroidRequest({ ...pending, draft });
  return true;
}

export function clearAndroidRequest(operationId?: string) {
  if (operationId) {
    const pending = readAndroidRequest();
    if (!pending || pending.operationId !== operationId) return false;
  }
  window.localStorage.removeItem(ANDROID_REQUEST);
  return true;
}

export function isAndroidRequestValid(
  request: AndroidRequest | null,
  userId: string,
  operationId: string,
  now = Date.now(),
): request is AndroidRequest {
  return Boolean(
    request &&
    request.operationId === operationId &&
    request.userId === userId &&
    request.expiresAt > now,
  );
}
