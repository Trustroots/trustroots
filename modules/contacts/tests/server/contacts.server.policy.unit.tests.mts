import { expect } from 'vitest';
import policy from '../../server/policies/contacts.server.policy.mts';
import {
  assertGrants,
  policyRequest,
  policyResponse,
} from '../../../../testutils/server/route-grants.server.testutil.mts';

function contactRequest(userFrom: string, userTo: string) {
  const party = (id: string) => ({
    _id: { equals: (other: unknown) => other === id },
  });
  return {
    ...policyRequest('user', '/api/contact/:contactId', 'DELETE'),
    contact: { userFrom: party(userFrom), userTo: party(userTo) },
  };
}

describe('Contacts policy unit tests', () => {
  it('grants exactly the documented permissions per role', () => {
    assertGrants(policy.isAllowed, [
      'user POST /api/contact',
      'user GET /api/contact-by/:contactUserId',
      'admin GET /api/contact-by/:contactUserId',
      'user GET /api/contact/:contactId',
      'user PUT /api/contact/:contactId',
      'admin GET /api/contact/:contactId',
      'user GET /api/contacts/:listUserId',
      'admin GET /api/contacts/:listUserId',
      'user GET /api/contacts/:listUserId/common',
      'admin GET /api/contacts/:listUserId/common',
    ]);
  });

  it('lets either party of a contact delete it', () => {
    for (const req of [
      contactRequest('member-id', 'other-id'),
      contactRequest('other-id', 'member-id'),
    ]) {
      let permitted = false;
      policy.isAllowed(req, policyResponse(), () => {
        permitted = true;
      });
      expect(permitted).toBe(true);
    }
  });

  it('refuses deletion to members outside the contact and to guests', () => {
    const guest = { ...contactRequest('one-id', 'two-id'), user: undefined };
    for (const req of [contactRequest('one-id', 'two-id'), guest]) {
      const res = policyResponse();
      policy.isAllowed(req, res, () => {
        throw new Error('Someone outside the contact deleted it');
      });
      expect(res.statusCode).toBe(403);
    }
  });

  it('returns 403 for unpublished users', () => {
    const req = policyRequest('user', '/api/contacts/:listUserId', 'GET');
    req.user!.public = false;
    const res = policyResponse();

    policy.isAllowed(req, res, () => {
      throw new Error('An unpublished member reached contacts');
    });

    expect(res.statusCode).toBe(403);
    expect(res.body!).toEqual({ message: 'Forbidden.' });
  });
});
