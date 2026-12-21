import { expect } from 'vitest';
import userRoles from '../../../server/services/user-roles.server.service.mts';

describe('Service: user-roles', function () {
  describe('hasRole', function () {
    it('returns true when the user has the role', function () {
      expect(userRoles.hasRole({ roles: ['user', 'admin'] }, 'admin')).toBe(
        true,
      );
    });

    it('returns false when the user lacks the role', function () {
      expect(userRoles.hasRole({ roles: ['user'] }, 'admin')).toBe(false);
    });

    it('returns false when the user has no roles defined', function () {
      expect(userRoles.hasRole({}, 'admin')).toBe(false);
    });

    it('returns false when the user is missing', function () {
      expect(userRoles.hasRole(null, 'admin')).toBe(false);
    });
  });

  describe('hasAnyRole', function () {
    it('returns true when the user has at least one of the roles', function () {
      expect(
        userRoles.hasAnyRole({ roles: ['user', 'suspended'] }, [
          'suspended',
          'shadowban',
        ]),
      ).toBe(true);
    });

    it('returns false when the user has none of the roles', function () {
      expect(
        userRoles.hasAnyRole({ roles: ['user'] }, ['suspended', 'shadowban']),
      ).toBe(false);
    });

    it('returns false for a missing user or a user without roles', function () {
      expect(userRoles.hasAnyRole(null, ['admin'])).toBe(false);
      expect(userRoles.hasAnyRole({}, ['admin'])).toBe(false);
    });
  });

  describe('hasRestrictedMessagingRole', function () {
    it('returns true for suspended users', function () {
      expect(
        userRoles.hasRestrictedMessagingRole({ roles: ['user', 'suspended'] }),
      ).toBe(true);
    });

    it('returns true for shadowbanned users', function () {
      expect(
        userRoles.hasRestrictedMessagingRole({ roles: ['user', 'shadowban'] }),
      ).toBe(true);
    });

    it('does not restrict messaging or grant staff permissions for flagged users', () => {
      const user = { roles: ['user', 'flagged'] };
      expect(userRoles.hasRestrictedMessagingRole(user)).toBe(false);
      expect(
        userRoles.hasAnyRole(user, ['admin', 'support-team', 'welcome-team']),
      ).toBe(false);
    });

    it('returns false for regular users', function () {
      expect(userRoles.hasRestrictedMessagingRole({ roles: ['user'] })).toBe(
        false,
      );
    });
  });

  it('exposes the list of restricted messaging roles', function () {
    expect(userRoles.restrictedMessagingRoles).toEqual([
      'suspended',
      'shadowban',
    ]);
  });
});
