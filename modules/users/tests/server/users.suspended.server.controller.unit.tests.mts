import { expect } from 'vitest';
import sinon from 'sinon';
import errorService from './../../../core/server/services/error.server.service.mts';
import suspendedController from './../../server/controllers/users.suspended.server.controller.mts';

describe('Suspended user controller', () => {
  afterEach(() => {
    sinon.restore();
  });

  function respond(path: string, type: string) {
    const destroy = sinon.spy((callback: () => void) => callback());
    const res = {
      status: sinon.stub().returnsThis(),
      format: sinon.spy((formats: Record<string, () => void>) =>
        formats[type](),
      ),
      redirect: sinon.spy(),
      json: sinon.spy(),
    };
    const next = sinon.spy();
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
    expect(destroy.calledOnce).toBe(true);
    expect(next.called).toBe(false);
    return res;
  }

  it('forwards Passport logout errors without destroying the session', () => {
    const error = new Error('logout failed');
    const destroy = sinon.spy();
    const next = sinon.spy();
    const req = {
      path: '/',
      user: { roles: ['user', 'suspended'] },
      logout: (callback: (logoutError?: Error) => void) => callback(error),
      session: { destroy },
    };

    suspendedController.invalidateSuspendedSessions(req, {}, next);

    expect(next.calledOnceWithExactly(error)).toBe(true);
    expect(destroy.called).toBe(false);
  });

  it('sends a suspended member opening a page to the suspended route', () => {
    const res = respond('/profile/api', 'text/html');

    expect(res.redirect.calledOnceWithExactly('/suspended')).toBe(true);
    expect(res.status.called).toBe(false);
    expect(res.json.called).toBe(false);
  });

  for (const path of ['/api', '/api/users/member', '/API/users/member']) {
    it(`answers a suspended member calling ${path} with JSON even if HTML was preferred`, () => {
      const res = respond(path, 'text/html');

      expect(res.status.calledOnceWithExactly(403)).toBe(true);
      expect(
        res.json.calledOnceWithExactly({
          message: errorService.getErrorMessageByKey('suspended'),
        }),
      ).toBe(true);
      expect(res.format.called).toBe(false);
      expect(res.redirect.called).toBe(false);
    });
  }

  it('keeps JSON available when a non-API request asks for it', () => {
    const res = respond('/apiary', 'application/json');

    expect(res.format.calledOnce).toBe(true);
    expect(res.status.calledOnceWithExactly(403)).toBe(true);
    expect(
      res.json.calledOnceWithExactly({
        message: errorService.getErrorMessageByKey('suspended'),
      }),
    ).toBe(true);
    expect(res.redirect.called).toBe(false);
  });

  it('lets anonymous requests continue', () => {
    const next = sinon.spy();

    suspendedController.invalidateSuspendedSessions({ path: '/' }, {}, next);

    expect(next.calledOnceWithExactly()).toBe(true);
  });

  it('lets members who are not suspended continue', () => {
    const next = sinon.spy();
    const logout = sinon.spy();

    suspendedController.invalidateSuspendedSessions(
      { path: '/', user: { roles: ['user'] }, logout },
      {},
      next,
    );

    expect(next.calledOnceWithExactly()).toBe(true);
    expect(logout.called).toBe(false);
  });
});
