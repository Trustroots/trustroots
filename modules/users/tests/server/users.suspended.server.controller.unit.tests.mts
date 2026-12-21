import { expect, vi } from 'vitest';
import errorService from './../../../core/server/services/error.server.service.mts';
import suspendedController from './../../server/controllers/users.suspended.server.controller.mts';

describe('Suspended user controller', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  function respond(path: string, type: string) {
    const destroy = vi.fn((callback: () => void) => callback());
    const res = {
      status: vi.fn().mockReturnThis(),
      format: vi.fn((formats: Record<string, () => void>) => formats[type]()),
      redirect: vi.fn(),
      json: vi.fn(),
    };
    const next = vi.fn();
    suspendedController.invalidateSuspendedSessions(
      {
        path,
        user: { roles: ['user', 'suspended'] },
        logout: callback => callback(),
        session: { destroy },
      },
      res,
      next,
    );
    expect(destroy).toHaveBeenCalledTimes(1);
    expect(next).not.toHaveBeenCalled();
    return res;
  }

  it('forwards Passport logout errors without destroying the session', () => {
    const error = new Error('logout failed');
    const destroy = vi.fn();
    const next = vi.fn();
    const req = {
      path: '/',
      user: { roles: ['user', 'suspended'] },
      logout: (callback: (logoutError?: Error) => void) => callback(error),
      session: { destroy },
    };

    suspendedController.invalidateSuspendedSessions(req, {}, next);

    expect(next).toHaveBeenCalledExactlyOnceWith(error);
    expect(destroy).not.toHaveBeenCalled();
  });

  it('sends a suspended member opening a page to the suspended route', () => {
    const res = respond('/profile/api', 'text/html');

    expect(res.redirect).toHaveBeenCalledExactlyOnceWith('/suspended');
    expect(res.status).not.toHaveBeenCalled();
    expect(res.json).not.toHaveBeenCalled();
  });

  for (const path of ['/api', '/api/users/member', '/API/users/member']) {
    it(`answers a suspended member calling ${path} with JSON even if HTML was preferred`, () => {
      const res = respond(path, 'text/html');

      expect(res.status).toHaveBeenCalledExactlyOnceWith(403);
      expect(res.json).toHaveBeenCalledExactlyOnceWith({
        message: errorService.getErrorMessageByKey('suspended'),
      });
      expect(res.format).not.toHaveBeenCalled();
      expect(res.redirect).not.toHaveBeenCalled();
    });
  }

  it('keeps JSON available when a non-API request asks for it', () => {
    const res = respond('/apiary', 'application/json');

    expect(res.format).toHaveBeenCalledTimes(1);
    expect(res.status).toHaveBeenCalledExactlyOnceWith(403);
    expect(res.json).toHaveBeenCalledExactlyOnceWith({
      message: errorService.getErrorMessageByKey('suspended'),
    });
    expect(res.redirect).not.toHaveBeenCalled();
  });

  it('lets anonymous requests continue', () => {
    const next = vi.fn();

    suspendedController.invalidateSuspendedSessions({ path: '/' }, {}, next);

    expect(next).toHaveBeenCalledExactlyOnceWith();
  });

  it('lets members who are not suspended continue', () => {
    const next = vi.fn();
    const logout = vi.fn();

    suspendedController.invalidateSuspendedSessions(
      { path: '/', user: { roles: ['user'] }, logout },
      {},
      next,
    );

    expect(next).toHaveBeenCalledExactlyOnceWith();
    expect(logout).not.toHaveBeenCalled();
  });
});
