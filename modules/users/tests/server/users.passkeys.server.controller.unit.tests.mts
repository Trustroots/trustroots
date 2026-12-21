import { vi } from 'vitest';
import {
  matchesCalls,
  stubMethod,
} from '../../../../testutils/server/mocks.mts';
import assert from 'node:assert/strict';

await import('../../server/models/user.server.model.mts');
const { default: passkeys } =
  await import('../../server/services/passkey.server.service.mts');
const { default: controller } =
  await import('../../server/controllers/users.passkeys.server.controller.mts');
const { default: profileController } =
  await import('../../server/controllers/users.profile.server.controller.mts');
const profile = profileController as unknown as {
  sanitizeOwnProfile(member: { _id: string }): unknown;
};
type PasskeyRequest =
  import('../../server/services/passkey.server.service.mts').PasskeyRequest;
type ControllerRequest = PasskeyRequest & {
  login(user: unknown, callback: (error: Error | null) => void): void;
};

describe('Passkey HTTP responses', function () {
  afterEach(() => vi.restoreAllMocks());
  function response() {
    return {
      statusCode: 200,
      body: undefined as unknown,
      set: vi.fn(),
      vary: vi.fn(),
      status(code: number) {
        this.statusCode = code;
        return this;
      },
      json(body: unknown) {
        this.body = body;
        return this;
      },
    };
  }
  function requestFixture(
    login: ControllerRequest['login'] = (_user, callback) => callback(null),
  ): ControllerRequest {
    return {
      body: {},
      params: {},
      sessionID: 'fictional-session',
      login,
    };
  }
  describe('private responses', () => {
    const responses = {
      list: [],
      registrationOptions: {
        ceremonyId: 'fictional-ceremony',
        options: {} as Awaited<
          ReturnType<typeof passkeys.registrationOptions>
        >['options'],
      },
      register: { registered: true },
      authenticationOptions: {
        ceremonyId: 'fictional-challenge',
        options: {} as Awaited<
          ReturnType<typeof passkeys.authenticationOptions>
        >['options'],
      },
      remove: { removed: true },
    };
    beforeEach(() => {
      stubMethod(passkeys, 'list').mockResolvedValue(responses.list);
      stubMethod(passkeys, 'registrationOptions').mockResolvedValue(
        responses.registrationOptions,
      );
      stubMethod(passkeys, 'register').mockResolvedValue(responses.register);
      stubMethod(passkeys, 'authenticationOptions').mockResolvedValue(
        responses.authenticationOptions,
      );
      stubMethod(passkeys, 'remove').mockResolvedValue(responses.remove);
    });
    for (const operation of [
      'list',
      'registrationOptions',
      'register',
      'authenticationOptions',
      'remove',
    ] as const) {
      it('returns a private ' + operation + ' response', async function () {
        const result = responses[operation];
        const res = response();
        await controller[operation](requestFixture(), res);
        assert.equal(res.body, result);
        assert(
          matchesCalls(res.set, 'calledWith', ['Cache-Control', 'no-store']),
        );
        assert(matchesCalls(res.vary, 'calledWith', ['Cookie']));
      });
    }
  });
  it('establishes a session only after successful verification', async function () {
    const user = {
      _id: 'fictional-member',
      username: 'fictional-member',
      mfaEnabled: true,
      $locals: { mfaVerified: true },
    };
    stubMethod(passkeys, 'authenticate').mockResolvedValue(user);
    stubMethod(profile, 'sanitizeOwnProfile').mockReturnValue({
      _id: user._id,
    });
    type Login = (
      member: typeof user,
      callback: (error: Error | null) => void,
    ) => void;
    const acceptLogin: Login = (_member, callback) => callback(null);
    const login = vi.fn(acceptLogin);
    const req = requestFixture(login);
    const res = response();
    await controller.authenticate(req, res);
    assert(matchesCalls(login, 'calledWith', [user]));
    assert.deepEqual(res.body, { _id: user._id });
    req.login = (_member, callback) => callback(new Error('fictional failure'));
    await controller.authenticate(req, res);
    assert.equal(res.statusCode, 503);
  });
  it('returns actionable validation errors and hides verifier internals', async function () {
    const stub = stubMethod(passkeys, 'register').mockRejectedValue(
      Object.assign(new Error('Try again.'), { status: 403 }),
    );
    const res = response();
    await controller.register(requestFixture(), res);
    assert.equal(res.statusCode, 403);
    assert.deepEqual(res.body, { message: 'Try again.' });
    stub.mockRejectedValue(new Error('private verifier details'));
    await controller.register(requestFixture(), res);
    assert.equal(res.statusCode, 400);
    assert.deepEqual(res.body, {
      message: 'Passkey request was not accepted. Try again.',
    });
  });
});
