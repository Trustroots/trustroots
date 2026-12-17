import { expect } from 'vitest';
import policy, {
  isSupportProfileRead,
} from '../../server/policies/users.server.policy.mts';
import {
  assertGrants,
  policyRequest,
  policyResponse,
} from '../../../../testutils/server/route-grants.server.testutil.mts';

const profilePath = '/api/users/:username';
const avatarPath = '/api/users/:avatarUserId/avatar';
const hidden = '404 Not found.';

function decide({
  roles,
  path = profilePath,
  method = 'GET',
  viewerPublic = false,
  profilePublic = false,
  ownProfile = false,
}: {
  roles?: string[];
  path?: string;
  method?: string;
  viewerPublic?: boolean;
  profilePublic?: boolean;
  ownProfile?: boolean;
}) {
  const req = {
    ...policyRequest('user', path, method),
    profile: { _id: { equals: () => ownProfile }, public: profilePublic },
  };
  req.user!.roles = roles;
  req.user!.public = viewerPublic;
  const res = policyResponse();
  let permitted = false;
  policy.isAllowed(req, res, () => {
    permitted = true;
  });
  return permitted ? 'next' : `${res.statusCode} ${res.body!.message}`;
}

describe('Users policy unit tests', () => {
  it('grants exactly the documented permissions per role', () => {
    assertGrants(policy.isAllowed, [
      'user GET /api/users',
      'user PUT /api/users',
      'user DELETE /api/users',
      'user GET /api/users/me/search-connections',
      'user PUT /api/users/me/safety-visit',
      `user GET ${profilePath}`,
      `admin GET ${profilePath}`,
      `support-team GET ${profilePath}`,
      `user GET ${avatarPath}`,
      `admin GET ${avatarPath}`,
      'user GET /api/users/mini/:userId',
      'user POST /api/users/password',
      'user GET /api/users/mfa',
      'user POST /api/users/mfa/enrol',
      'user POST /api/users/mfa/enrol/verify',
      'user POST /api/users/mfa/recovery-codes',
      'user POST /api/users/mfa/disable',
      'user GET /api/users/passkeys',
      'user POST /api/users/passkeys/register/options',
      'user POST /api/users/passkeys/register/verify',
      'user DELETE /api/users/passkeys/:id',
      'user DELETE /api/users/accounts/:provider',
      'user GET /api/users/memberships',
      'user POST /api/users/memberships/:tribeId',
      'user PATCH /api/users/memberships/:tribeId',
      'user DELETE /api/users/memberships/:tribeId',
      'user GET /api/users/export',
      'user GET /api/users/activity',
      'user GET /api/users/removal/pending',
      'user DELETE /api/users/removal/pending',
      'user POST /api/users/nostr/challenge',
      'user DELETE /api/users/remove/:token',
      'user POST /api/users-avatar',
      'user POST /api/users/push/registrations',
      'user DELETE /api/users/push/registrations/:token',
      'user GET /api/users/unified-push',
      'user POST /api/users/unified-push',
      'user DELETE /api/users/unified-push',
      'user POST /api/users/unified-push/test',
      'user GET /api/blocked-users',
      'user PUT /api/blocked-users/:username',
      'user DELETE /api/blocked-users/:username',
    ]);
  });

  it('recognises only support-team GET requests to the username profile route', () => {
    const user = { roles: ['support-team'] };
    const route = { path: profilePath };
    expect(isSupportProfileRead({ user, route, method: 'GET' })).toBe(true);
    for (const request of [
      { user, method: 'GET' },
      { user, route: { path: avatarPath }, method: 'GET' },
      { user, route, method: 'PUT' },
      { route, method: 'GET' },
      { user: {}, route, method: 'GET' },
      { user: { roles: ['admin'] }, route, method: 'GET' },
    ]) {
      expect(isSupportProfileRead(request)).toBe(false);
    }
  });

  it('hides unpublished profiles from other members with 404', () => {
    expect(decide({ roles: ['user'], viewerPublic: true })).toBe(hidden);
  });

  it('refuses unpublished members browsing other profiles with 403', () => {
    expect(decide({ roles: ['user'], profilePublic: true })).toBe(
      '403 Forbidden.',
    );
  });

  it('lets members past the visibility checks on their own profile', () => {
    expect(decide({ roles: ['user'], ownProfile: true })).toBe('next');
  });

  it('applies the hidden profile exceptions only to the intended staff reads', () => {
    for (const [roles, path, method, status] of [
      [['support-team'], profilePath, 'GET', 'next'],
      [['admin'], profilePath, 'GET', 'next'],
      [['admin'], avatarPath, 'GET', 'next'],
      [['support-team'], avatarPath, 'GET', hidden],
      [['support-team'], profilePath, 'PUT', hidden],
      [['admin'], profilePath, 'PUT', hidden],
      [['admin'], avatarPath, 'POST', hidden],
      [['admin'], '/api/users/mini/:userId', 'GET', hidden],
      [undefined, profilePath, 'GET', hidden],
      [undefined, avatarPath, 'GET', hidden],
    ] as const) {
      expect(decide({ roles: roles && [...roles], path, method })).toBe(status);
    }
  });
});
