import assert from 'node:assert/strict';

import { createMfaSessionMiddleware } from '../../../server/middleware/mfa-session.server.middleware.mts';

type RequestFixture = {
  user?: {
    roles: string[];
    mfaEnabled: boolean;
    $locals?: { mfaVerified?: boolean };
  };
  path: string;
  method?: string;
};

type BlockedBody = { message: string; mfaRequired: boolean };

function invoke(
  middleware: ReturnType<typeof createMfaSessionMiddleware>,
  { user, path, method = 'GET' }: RequestFixture,
) {
  let nextCalled = false;
  const res = {
    statusCode: null as number | null,
    body: null as BlockedBody | null,
    redirectUrl: null as string | null,
    status(code: number) {
      this.statusCode = code;
      return this;
    },
    json(body: BlockedBody) {
      this.body = body;
      return this;
    },
    redirect(url: string) {
      this.redirectUrl = url;
      return this;
    },
  };
  const request = { user, path, method };
  middleware(request, res, () => {
    nextCalled = true;
  });
  return { nextCalled, res };
}

describe('Middleware: MFA account access', function () {
  const middleware = createMfaSessionMiddleware();

  it('allows anonymous and verified sessions to continue', function () {
    assert.equal(
      invoke(middleware, {
        path: '/api/auth/signin',
      }).nextCalled,
      true,
    );
    assert.equal(
      invoke(middleware, {
        path: '/api/admin/dashboard',
        user: {
          roles: ['admin'],
          mfaEnabled: true,
          $locals: { mfaVerified: true },
        },
      }).nextCalled,
      true,
    );
  });

  it('preserves normal access for an administrator who has not opted in', function () {
    assert.equal(
      invoke(middleware, {
        path: '/api/admin/dashboard',
        user: { roles: ['admin', 'user'], mfaEnabled: false },
      }).nextCalled,
      true,
    );
  });

  it('blocks authenticated access for an enrolled but unverified session', function () {
    const user = { roles: ['user'], mfaEnabled: true, $locals: {} };
    assert.equal(
      invoke(middleware, {
        user,
        path: '/api/auth/signin',
        method: 'POST',
      }).nextCalled,
      true,
    );
    const blocked = invoke(middleware, {
      user,
      path: '/api/users/export',
    });
    assert.equal(blocked.res.statusCode, 403);
    assert.equal(blocked.res.body?.mfaRequired, true);
    const redirected = invoke(middleware, { user, path: '/profile/edit' });
    assert.equal(redirected.res.redirectUrl, '/signin');
    assert.equal(
      invoke(middleware, {
        user,
        path: '/api/users/mfa',
      }).nextCalled,
      true,
    );
  });
});
