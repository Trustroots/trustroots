import { expect } from 'vitest';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const resourcePolicy = require('../../server/middleware/mobile-resource-policy.server.middleware.cts');

describe('Mobile resource policy adapter', function () {
  it('preserves request context without mutating the shared Express route', function (done) {
    const route = { path: '/api/mobile/v0/messages' };
    const req = { route, method: 'GET', user: { public: true } };
    const res = {};
    resourcePolicy(function (
      policyRequest: typeof req,
      policyResponse: typeof res,
      next: () => void,
    ) {
      expect(policyRequest.route.path).toBe('/api/messages');
      expect(policyRequest.method).toBe('GET');
      expect(policyRequest.user).toBe(req.user);
      expect(policyResponse).toBe(res);
      setImmediate(next);
    }, '/api/messages')(req, res, function (err?: Error) {
      expect(err).not.to.exist;
      expect(req.route).toBe(route);
      expect(route.path).toBe('/api/mobile/v0/messages');
      done();
    });
  });
});
