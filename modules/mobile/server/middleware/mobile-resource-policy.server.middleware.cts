import type { Request, RequestHandler } from 'express';
// Evaluate the authoritative website policy against its registered ACL path.
// Use a request-local view: Express shares route objects between requests.
module.exports = function mobileResourcePolicy(
  policy: RequestHandler,
  path: string,
): RequestHandler {
  return function (req, res, next) {
    const policyRequest = Object.create(req) as Request;
    policyRequest.route = { ...req.route, path };
    return policy(policyRequest, res, next);
  };
};
