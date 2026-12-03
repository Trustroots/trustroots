import assert from 'node:assert/strict';
import sinon from 'sinon';
import config from '../../../../config/config.mts';
import {
  isAdminElevated,
  requireAdminElevation,
} from '../../server/services/admin-elevation.server.service.mts';

type ElevationRequest = Parameters<typeof requireAdminElevation>[0];

function check(req: ElevationRequest) {
  let body: unknown;
  const next = sinon.spy();
  const res = {
    set: sinon.spy(),
    vary: sinon.spy(),
    status: () => ({ json: (value: object) => (body = value) }),
    json: (value: object) => (body = value),
  };
  requireAdminElevation(req, res, next);
  return { passed: next.calledOnce, body };
}

describe('Admin elevation service', () => {
  const now = 100000;

  beforeEach(() => {
    sinon.stub(config, 'adminElevation').value({ lifetimeMs: 1200 });
  });
  afterEach(() => sinon.restore());

  it('counts a timestamp of exactly now as inside the window', () => {
    assert.equal(isAdminElevated({ adminElevatedAt: now }, now), true);
  });

  it('ignores browser sign-in unless MFA verification is passed', () => {
    assert.equal(isAdminElevated({ browserSigninAt: now }, now), false);
    assert.equal(isAdminElevated(null, now, true), false);
  });

  it('accepts browser sign-in only for members who verified enabled MFA', () => {
    sinon.useFakeTimers(now);
    const session = { browserSigninAt: now };
    const verified = { mfaEnabled: true, $locals: { mfaVerified: true } };
    assert.equal(check({ session, user: verified }).passed, true);
    for (const user of [
      undefined,
      { mfaEnabled: true },
      { mfaEnabled: true, $locals: { mfaVerified: false } },
      { mfaEnabled: false, $locals: { mfaVerified: true } },
      { $locals: { mfaVerified: true } },
    ]) {
      assert.deepEqual(check({ session, user }), {
        passed: false,
        body: {
          code: 'ADMIN_ELEVATION_REQUIRED',
          message: 'Confirm admin access to continue with admin tools.',
          passkeySupported: false,
        },
      });
    }
  });

  it('offers passkeys only when a relying party and an origin are configured', () => {
    const user = { mfaEnabled: true, $locals: { mfaVerified: true } };
    for (const [rpId, origins, supported] of [
      ['localhost', ['http://localhost:4300'], true],
      ['localhost', [], false],
      ['', ['http://localhost:4300'], false],
    ] as const) {
      sinon.stub(config, 'passkeys').value({ rpId, origins });
      const { body } = check({ session: {}, user });
      assert.equal(
        (body as { passkeySupported: boolean }).passkeySupported,
        supported,
      );
      sinon.restore();
      sinon.stub(config, 'adminElevation').value({ lifetimeMs: 1200 });
    }
  });
});
