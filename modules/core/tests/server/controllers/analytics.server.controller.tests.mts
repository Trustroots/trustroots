import { expect } from 'vitest';
import analytics from './../../../server/controllers/analytics.server.controller.mts';
import winston from 'winston';

describe('Controller: analytics', function () {
  describe('appendUTMParams', function () {
    const utmParams = {
      source: 'transactional_email',
      medium: 'email',
      campaign: 'password_reset_email',
    };

    it('appends optional term and content parameters', function () {
      const result = analytics.appendUTMParams('https://www.trustroots.org/', {
        ...utmParams,
        term: 'running shoes',
        content: 'textlink',
      });
      expect(result).toContain('utm_term=running%20shoes');
      expect(result).toContain('utm_content=textlink');
    });

    it('appends only the required parameters when optional ones are absent', function () {
      expect(
        analytics.appendUTMParams(
          'https://www.trustroots.org/search?q=a#top',
          utmParams,
        ),
      ).toBe(
        'https://www.trustroots.org/search?q=a&utm_source=transactional_email&utm_medium=email&utm_campaign=password_reset_email#top',
      );
    });

    it('keeps relative URLs relative', function () {
      expect(
        analytics.appendUTMParams('/profile/edit?tab=about#photo', utmParams),
      ).toBe(
        '/profile/edit?tab=about&utm_source=transactional_email&utm_medium=email&utm_campaign=password_reset_email#photo',
      );
    });

    it('logs which required UTM params are present when the source is missing', function () {
      const originalLog = winston.log;
      const calls: unknown[][] = [];
      winston.log = function (...args: unknown[]) {
        calls.push(args);
      } as never;
      try {
        expect(
          analytics.appendUTMParams('https://www.trustroots.org/', {
            medium: 'email',
            campaign: 'password_reset_email',
          }),
        ).toBe('https://www.trustroots.org/');
      } finally {
        winston.log = originalLog;
      }
      expect(calls.length).toBe(1);
      expect(calls[0][2] as Record<string, boolean>).toEqual({
        hasTrackUrl: true,
        hasSource: false,
        hasMedium: true,
        hasCampaign: true,
      });
    });

    it('returns the original URL when UTM params are missing', function () {
      const result = analytics.appendUTMParams('https://www.trustroots.org/', {
        source: 'transactional_email',
      });
      expect(result).toBe('https://www.trustroots.org/');
    });

    it('returns the original URL when the UTM params object is missing', function () {
      const result = analytics.appendUTMParams('https://www.trustroots.org/');
      expect(result).toBe('https://www.trustroots.org/');
    });

    it('returns an empty string when no URL is given', function () {
      const result = analytics.appendUTMParams('', {
        source: 'transactional_email',
      });
      expect(result).toBe('');
    });

    it('returns an empty string when neither URL nor UTM params are given', function () {
      const result = analytics.appendUTMParams();
      expect(result).toBe('');
    });

    it('returns the original URL when it cannot be parsed', function () {
      const result = analytics.appendUTMParams('http://', utmParams);
      expect(result).toBe('http://');
    });

    it('logs only UTM presence when validation fails', function () {
      const originalLog = winston.log;
      const calls: [
        level: string,
        message: string,
        details: Record<string, boolean>,
      ][] = [];
      winston.log = function (
        level: string,
        message: string,
        details: Record<string, boolean>,
      ) {
        calls.push([level, message, details]);
      } as never;
      const privateUrl =
        'https://example.test/reset?token=private-token&email=person@example.test';

      try {
        analytics.appendUTMParams(privateUrl, {
          source: 'private-source-value',
        });
      } finally {
        winston.log = originalLog;
      }

      const loggedArguments = calls[0];

      expect(loggedArguments[0]).toBe('error');
      expect(loggedArguments[1]).toBe(
        'utmTrackify() missing one of the required variables.',
      );
      expect(loggedArguments[2]).toEqual({
        hasTrackUrl: true,
        hasSource: true,
        hasMedium: false,
        hasCampaign: false,
      });
      expect(JSON.stringify(loggedArguments)).not.toContain('private-token');
      expect(JSON.stringify(loggedArguments)).not.toContain(
        'private-source-value',
      );
    });
  });
});
