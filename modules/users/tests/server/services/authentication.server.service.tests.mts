import { expect } from 'vitest';
import {
  restoreMocks,
  overrideProperty,
} from '../../../../../testutils/server/mocks.mts';
import config from './../../../../../config/config.mts';
import authenticationService from './../../../server/services/authentication.server.service.mts';

describe('Service: authentication', function () {
  beforeEach(function () {
    overrideProperty(config, 'illegalStrings', [
      'trustroots',
      'trust',
      'roots',
    ]);
  });
  afterEach(function () {
    restoreMocks();
  });
  describe('generateEmailToken', function () {
    it('generates a hex token from salt and email', function () {
      const salt = Buffer.from('salt:');
      const token = authenticationService.generateEmailToken(
        { email: 'user@example.org' },
        salt,
      );

      expect(token).toBe(Buffer.from('salt:user@example.org').toString('hex'));
    });

    it('prefers the temporary email when present', function () {
      const token = authenticationService.generateEmailToken(
        {
          email: 'old@example.org',
          emailTemporary: 'new@example.org',
        },
        Buffer.from('salt:'),
      );

      expect(token).toBe(Buffer.from('salt:new@example.org').toString('hex'));
    });
  });

  describe('validateUsername', function () {
    it('accepts valid usernames and normalizes uppercase input', function () {
      expect(authenticationService.validateUsername('GoodName1')).toBe(true);
      expect(authenticationService.validateUsername('goodname1')).toBe(true);
    });

    it('rejects usernames that are too short or too long', function () {
      expect(authenticationService.validateUsername('ab')).toBe(false);
      expect(authenticationService.validateUsername('a'.repeat(35))).toBe(
        false,
      );
    });

    it('rejects usernames without an alphanumeric character', function () {
      expect(authenticationService.validateUsername('---')).toBe(false);
      expect(authenticationService.validateUsername('...')).toBe(false);
    });

    it('rejects usernames with unsupported characters', function () {
      expect(authenticationService.validateUsername('bad/name')).toBe(false);
      expect(authenticationService.validateUsername('bad name')).toBe(false);
    });

    it('rejects usernames with invalid dot placement', function () {
      expect(authenticationService.validateUsername('.alice')).toBe(false);
      expect(authenticationService.validateUsername('alice.')).toBe(false);
      expect(authenticationService.validateUsername('al..ice')).toBe(false);
    });

    it('rejects reserved usernames case-insensitively', function () {
      expect(authenticationService.validateUsername('TrustRoots')).toBe(false);
    });
  });

  describe('selection and legacy lookups', function () {
    for (const username of [
      'legacy_name',
      'legacy-name',
      'legacy.name',
      '--a',
      '123456',
      'trustroots',
    ]) {
      it(
        'keeps lookup compatibility without permitting selection: ' + username,
        function () {
          expect(authenticationService.validateUsername(username)).toBe(false);
          expect(
            authenticationService.isLegacyUsernameLookupValid(username),
          ).toBe(true);
        },
      );
    }
    for (const username of [null, false, 0, true, [], {}]) {
      it(
        'rejects non-string selection and lookup: ' + JSON.stringify(username),
        function () {
          expect(authenticationService.validateUsername(username)).toBe(false);
          expect(
            authenticationService.isLegacyUsernameLookupValid(username),
          ).toBe(false);
        },
      );
    }
    it('rejects unsupported lookup characters and empty values', function () {
      expect(
        authenticationService.isLegacyUsernameLookupValid('bad name'),
      ).toBe(false);
      expect(authenticationService.isLegacyUsernameLookupValid('---')).toBe(
        false,
      );
    });
  });

  describe('isUsernameReserved', function () {
    it('detects reserved usernames case-insensitively', function () {
      expect(authenticationService.isUsernameReserved('TRUST')).toBe(true);
    });

    it('returns false for allowed usernames', function () {
      expect(authenticationService.isUsernameReserved('traveller')).toBe(false);
    });
  });
});
