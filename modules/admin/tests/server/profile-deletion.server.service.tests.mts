import { expect } from 'vitest';
import * as profileDeletion from '../../server/services/profile-deletion.server.service.mts';
const { isProfileDeletionPending } = profileDeletion;

describe('Admin profile deletion service', () => {
  const now = Date.UTC(2026, 0, 1);

  it('returns false when the user or token is missing', () => {
    expect(isProfileDeletionPending(null, now)).toBe(false);
    expect(isProfileDeletionPending(undefined, now)).toBe(false);
    expect(isProfileDeletionPending({}, now)).toBe(false);
  });

  it('treats a missing or invalid expiry as pending when a token exists', () => {
    expect(isProfileDeletionPending({ removeProfileToken: 'token' }, now)).toBe(
      true,
    );
    expect(
      isProfileDeletionPending(
        { removeProfileToken: 'token', removeProfileExpires: 0 },
        now,
      ),
    ).toBe(true);
    expect(
      isProfileDeletionPending(
        { removeProfileToken: 'token', removeProfileExpires: '' },
        now,
      ),
    ).toBe(true);
    expect(
      isProfileDeletionPending(
        { removeProfileToken: 'token', removeProfileExpires: 'invalid' },
        now,
      ),
    ).toBe(true);
  });

  it('treats a future expiry as pending', () => {
    expect(
      isProfileDeletionPending(
        {
          removeProfileToken: 'token',
          removeProfileExpires: new Date(now + 1),
        },
        now,
      ),
    ).toBe(true);
  });

  it('treats an expiry equal to or earlier than now as expired', () => {
    expect(
      isProfileDeletionPending(
        { removeProfileToken: 'token', removeProfileExpires: new Date(now) },
        now,
      ),
    ).toBe(false);
    expect(
      isProfileDeletionPending(
        {
          removeProfileToken: 'token',
          removeProfileExpires: new Date(now - 1),
        },
        now,
      ),
    ).toBe(false);
  });
});
