import { expect } from 'vitest';
import {
  createRouteAuthorisation,
  isRouteAllowed,
} from '../../server/services/route-authorisation.server.service.mts';

const grants = {
  '/api/examples': { guest: ['get'], member: ['get', 'post'] },
};

function request(roles: string[] | undefined, path: string, method: string) {
  return {
    user: roles && { roles, _id: { valueOf: () => 'member-id' } },
    route: { path },
    method,
  };
}

describe('Route authorisation service', () => {
  it('allows a method when any one of the roles grants it', () => {
    expect(
      isRouteAllowed(
        grants,
        request(['other', 'member'], '/api/examples', 'POST'),
      ),
    ).toBe(true);
    expect(
      isRouteAllowed(grants, request(['other'], '/api/examples', 'GET')),
    ).toBe(false);
  });

  it('treats signed-out requests and members without roles as guests', () => {
    expect(
      isRouteAllowed(grants, request(undefined, '/api/examples', 'GET')),
    ).toBe(true);
    expect(
      isRouteAllowed(grants, request(undefined, '/api/examples', 'POST')),
    ).toBe(false);
    const roleless = {
      ...request([], '/api/examples', 'GET'),
      user: { _id: { valueOf: () => 'member-id' } },
    };
    expect(isRouteAllowed(grants, roleless)).toBe(true);
  });

  it('denies routes, roles and methods without a grant, including prototype names', () => {
    expect(
      isRouteAllowed(grants, request(['member'], '/api/unknown', 'GET')),
    ).toBe(false);
    expect(
      isRouteAllowed(grants, request(['member'], 'constructor', 'GET')),
    ).toBe(false);
    expect(
      isRouteAllowed(
        grants,
        request(['constructor', 'toString'], '/api/examples', 'GET'),
      ),
    ).toBe(false);
    expect(isRouteAllowed(grants, request([], '/api/examples', 'GET'))).toBe(
      false,
    );
  });

  it('answers 403 when no role grants the route', () => {
    let status = 0;
    let body: unknown;
    const res = {
      status(code: number) {
        status = code;
        return res;
      },
      send(message: unknown) {
        body = message;
        return res;
      },
    };

    createRouteAuthorisation(grants)(
      request(['member'], '/api/examples', 'DELETE'),
      res,
      () => {
        throw new Error('An ungranted method was let through');
      },
    );

    expect(status).toBe(403);
    expect(body as object).toEqual({ message: 'Forbidden.' });
  });
});
