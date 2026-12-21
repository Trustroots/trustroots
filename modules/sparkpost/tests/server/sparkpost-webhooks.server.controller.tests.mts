import { expect, type Mock } from 'vitest';
import {
  stubMethod,
  restoreMocks,
  overrideProperty,
} from '../../../../testutils/server/mocks.mts';
// test whether the daily statistics job reaches influxdb via Stats api

import type { NextFunction, Request, Response } from 'express';

import influx from 'influx';
import config from './../../../../config/config.mts';
import sparkpostWebhooks from './../../server/controllers/sparkpost-webhooks.server.controller.mts';

interface SparkpostEvent {
  msys?: Record<string, Record<string, unknown>>;
}

interface MockResponse {
  statusCode: number;
  headers: Record<string, string>;
  body: Record<string, unknown> | unknown[];
  ended: boolean;
  set(key: string, value: string): MockResponse;
  status(code: number): MockResponse;
  send(body: Record<string, unknown> | unknown[]): MockResponse;
  end(): MockResponse;
}

interface SuccessfulBatchResponse {
  statusCode: number;
  status(code: number): SuccessfulBatchResponse;
  end(): void;
}

function receiveBatch(
  body: unknown,
  response: MockResponse | SuccessfulBatchResponse,
): void {
  sparkpostWebhooks.receiveBatch(
    { body } as unknown as Request,
    response as unknown as Response,
  );
}

function basicAuthenticate(
  headers: Request['headers'],
  response: MockResponse,
  next: NextFunction,
): void {
  sparkpostWebhooks.basicAuthenticate(
    { headers } as Request,
    response as unknown as Response,
    next,
  );
}

describe('Sparkpost Webhooks - Integration Test', function () {
  let writeMeasurementStub: Mock;

  // restoring the stubs
  afterEach(function () {
    // restore the stubbed services
    restoreMocks();
  });

  // stub the influx endpoint
  beforeEach(function () {
    // stub the influx endpoint(s)
    writeMeasurementStub = stubMethod(
      influx.InfluxDB.prototype,
      'writeMeasurement',
    );

    // and writeMeasurement returns a Promise
    writeMeasurementStub.mockReturnValue(
      new Promise<void>((resolve: () => void) =>
        process.nextTick(resolve() as unknown as () => void),
      ),
    );

    // provide config options for influxdb
    overrideProperty(config.influxdb, 'options', {
      host: 'localhost',
      port: 8086,
      protocol: 'http',
      database: 'trustroots-test',
    });
  });

  const testEvent: SparkpostEvent = {
    msys: {
      message_event: {
        type: 'click',
        geo_ip: {
          country: 'abc',
        },
        timestamp: 1234567890,
        campaign_id: 'this is a campaign id',
      },
    },
  };

  function createResponse(): MockResponse {
    return {
      statusCode: 200,
      headers: {},
      body: {},
      ended: false,
      set(key, value) {
        this.headers[key] = value;
        return this;
      },
      status(code) {
        this.statusCode = code;
        return this;
      },
      send(body) {
        this.body = body;
        return this;
      },
      end() {
        this.ended = true;
        return this;
      },
    };
  }

  function basicAuthHeader(username: string, password: string) {
    return `Basic ${Buffer.from(`${username}:${password}`).toString('base64')}`;
  }

  context('influxdb configured', function () {
    beforeEach(function () {
      // stub enable influx in config
      overrideProperty(config.influxdb, 'enabled', true);
    });

    it('receiveBatch rejects non-array payloads', function () {
      const res = createResponse();

      receiveBatch({}, res);
      expect(res.statusCode).toBe(400);
    });

    it('receiveBatch rejects empty batches', function () {
      const res = createResponse();

      receiveBatch([], res);
      expect(res.statusCode).toBe(400);
      expect(res.body).toHaveProperty('message');
    });

    it('processAndSendMetrics skips invalid event categories', function (done) {
      sparkpostWebhooks.processAndSendMetrics(
        { msys: { unknown: { type: 'click' } } },
        function (err: Error | null | undefined) {
          expect(err).not.to.exist;
          expect(writeMeasurementStub).not.toHaveBeenCalled();
          done();
        },
      );
    });

    it('processAndSendMetrics omits invalid optional metadata', function (done) {
      sparkpostWebhooks.processAndSendMetrics(
        {
          msys: {
            track_event: {
              type: 'open',
              campaign_id: 42,
              geo_ip: {
                country: 'earth',
              },
            },
          },
        },
        function (e: Error | null | undefined) {
          if (e) return done(e);

          try {
            expect(writeMeasurementStub).toHaveBeenCalledTimes(1);

            const point = writeMeasurementStub.mock.calls[0][1][0];

            expect(point).toHaveProperty(['fields', 'country'], '');
            expect(point).toHaveProperty(['fields', 'campaignId'], '');
            expect(point).not.toHaveProperty('timestamp');
            expect(point).toHaveProperty(['tags', 'category'], 'track_event');
            expect(point).toHaveProperty(['tags', 'type'], 'open');

            return done();
          } catch (err) {
            return done(err);
          }
        },
      );
    });

    it('basicAuthenticate rejects valid credentials when webhook auth is disabled', function () {
      const originalEnabled = config.sparkpostWebhook.enabled;
      config.sparkpostWebhook.enabled = false;
      const res = createResponse();
      let nextCalled = false;
      const req = {
        headers: {
          authorization: basicAuthHeader(
            config.sparkpostWebhook.username,
            config.sparkpostWebhook.password,
          ),
        },
      };

      basicAuthenticate(req.headers, res, () => {
        nextCalled = true;
      });

      expect(nextCalled).toBe(false);
      expect(res.statusCode).toBe(401);
      expect(res.headers).toHaveProperty(
        'WWW-Authenticate',
        'Basic realm="Knock Knock"',
      );
      config.sparkpostWebhook.enabled = originalEnabled;
    });

    it('basicAuthenticate rejects incorrect passwords', function () {
      const originalEnabled = config.sparkpostWebhook.enabled;
      config.sparkpostWebhook.enabled = true;
      const res = createResponse();
      let nextCalled = false;
      const req = {
        headers: {
          authorization: basicAuthHeader(
            config.sparkpostWebhook.username,
            'incorrect-password',
          ),
        },
      };

      basicAuthenticate(req.headers, res, () => {
        nextCalled = true;
      });

      expect(nextCalled).toBe(false);
      expect(res.statusCode).toBe(401);
      config.sparkpostWebhook.enabled = originalEnabled;
    });

    context('basicAuthenticate header parsing', function () {
      // sparkpost:pa:ss and sparkpost:pa:sss
      const token = 'c3Bhcmtwb3N0OnBhOnNz';
      const paddedToken = 'c3Bhcmtwb3N0OnBhOnNzcw==';

      function authenticates(authorization: string, password = 'pa:ss') {
        overrideProperty(config.sparkpostWebhook, 'enabled', true);
        overrideProperty(config.sparkpostWebhook, 'username', 'sparkpost');
        overrideProperty(config.sparkpostWebhook, 'password', password);
        let nextCalled = false;
        basicAuthenticate({ authorization }, createResponse(), () => {
          nextCalled = true;
        });
        return nextCalled;
      }

      it('accepts a password containing a colon', function () {
        expect(authenticates(`Basic ${token}`)).toBe(true);
      });

      it('accepts a padded token', function () {
        expect(authenticates(`Basic ${paddedToken}`, 'pa:sss')).toBe(true);
      });

      it('accepts an unpadded unaligned token', function () {
        expect(
          authenticates(`Basic ${paddedToken.slice(0, -2)}`, 'pa:sss'),
        ).toBe(true);
      });

      it('accepts a case-insensitive scheme and surrounding spaces', function () {
        expect(authenticates(`  bAsIc   ${token}  `)).toBe(true);
      });

      (
        [
          ['a missing Basic scheme', token],
          ['another scheme', `Bearer ${token}`],
          ['another scheme before Basic', `Bearer Basic ${token}`],
          ['invalid base64 characters', `Basic ${token}!`],
          ['a one-character remainder', `Basic ${token}A`],
          [
            'padding on an unaligned token',
            `Basic ${paddedToken.slice(0, -1)}`,
            'pa:sss',
          ],
          // sparkposts: a colon-less split would give sparkpost and sparkposts
          [
            'credentials without a colon',
            'Basic c3Bhcmtwb3N0cw==',
            'sparkposts',
          ],
        ] as [string, string, string?][]
      ).forEach(([description, authorization, password]) => {
        it(`rejects a header with ${description}`, function () {
          expect(authenticates(authorization, password)).toBe(false);
        });
      });
    });

    it('should reach the influxdb with data in correct format', function (done) {
      sparkpostWebhooks.processAndSendMetrics(
        testEvent,
        function (e: Error | null | undefined) {
          if (e) return done(e);

          try {
            // test influx endpoint
            expect(writeMeasurementStub).toHaveBeenCalledTimes(1);

            const measurement = writeMeasurementStub.mock.calls[0][0];
            const points = writeMeasurementStub.mock.calls[0][1];
            expect(points.length).toEqual(1);
            const point = points[0];

            expect(measurement).toEqual('transactionalEmailEvent');
            expect(point).toHaveProperty(['fields', 'count'], 1);
            expect(point).toHaveProperty(['fields', 'country'], 'ABC');
            expect(point).toHaveProperty(
              ['fields', 'campaignId'],
              'this-is-a-campaign-id',
            );
            expect(point).toHaveProperty(['tags', 'category'], 'message_event');
            expect(point).toHaveProperty(['tags', 'type'], 'click');

            expect(point).toHaveProperty('timestamp', new Date(1234567890000));

            return done();
          } catch (e) {
            return done(e);
          }
        },
      );
    });
  });
});
