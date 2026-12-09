import {
  ANDROID_REQUEST,
  clearAndroidRequest,
  isAndroidRequestValid,
  readAndroidRequest,
  saveAndroidRequest,
  updateAndroidRequestDraft,
  type AndroidRequest,
} from '@/modules/users/client/services/nostr-pending-request.client';

const pending: AndroidRequest = {
  operationId: 'operation-a',
  userId: 'member-a',
  expiresAt: 200,
  draft: { nostrNpub: 'npub1draft' },
  purpose: 'import',
};

describe('Android NIP-55 pending request storage', () => {
  beforeEach(() => localStorage.clear());

  it('persists requests in origin storage so a callback opened in another tab can read them', () => {
    saveAndroidRequest(pending);

    expect(localStorage.getItem(ANDROID_REQUEST)).toBe(JSON.stringify(pending));
    expect(readAndroidRequest()).toEqual(pending);
  });

  it('rejects callbacks with a different member, operation or expired request', () => {
    expect(isAndroidRequestValid(pending, 'member-a', 'operation-a', 199)).toBe(
      true,
    );
    expect(isAndroidRequestValid(pending, 'member-b', 'operation-a', 199)).toBe(
      false,
    );
    expect(isAndroidRequestValid(pending, 'member-a', 'operation-b', 199)).toBe(
      false,
    );
    expect(isAndroidRequestValid(pending, 'member-a', 'operation-a', 200)).toBe(
      false,
    );
  });

  it('rejects malformed stored data and can clear a consumed request', () => {
    localStorage.setItem(ANDROID_REQUEST, '{');
    expect(readAndroidRequest()).toBeNull();
    saveAndroidRequest(pending);
    clearAndroidRequest();
    expect(readAndroidRequest()).toBeNull();
  });

  it('updates and clears only the matching operation', () => {
    saveAndroidRequest(pending);
    expect(
      updateAndroidRequestDraft('operation-b', { nostrNpub: 'npub1stale' }),
    ).toBe(false);
    expect(clearAndroidRequest('operation-b')).toBe(false);
    expect(readAndroidRequest()).toEqual(pending);

    const updatedDraft = { nostrNpub: 'npub1newer', extSitesBW: 'updated' };
    expect(updateAndroidRequestDraft('operation-a', updatedDraft)).toBe(true);
    expect(readAndroidRequest()?.draft).toEqual(updatedDraft);
    expect(clearAndroidRequest('operation-a')).toBe(true);
    expect(readAndroidRequest()).toBeNull();
  });
});
