import { expect, vi, type Mock } from 'vitest';
import {
  stubMethod,
  restoreMocks,
  overrideProperty,
} from '../../../../../testutils/server/mocks.mts';
import influx from 'influx';
import winston from 'winston';
import influxService from './../../../server/services/influx.server.service.mts';
import config from './../../../../../config/config.mts';
type InfluxService =
  typeof import('../../../server/services/influx.server.service.mts').default;
type InfluxCallback = (error?: Error | null) => void;
type TestInfluxService = Omit<InfluxService, '_writeMeasurement'> & {
  _writeMeasurement(
    measurementName: string | null,
    fields: Record<string, unknown> | null,
    tags: Record<string, unknown> | null,
    callback?: InfluxCallback,
  ): void;
};
type WriteMeasurementArgs = [
  string,
  import('influx').IPoint[],
  import('influx').IWriteOptions?,
];
type WriteMeasurementStub = Mock<
  (...args: WriteMeasurementArgs) => Promise<void>
>;

function writeMeasurementStub(): WriteMeasurementStub {
  return (
    influx.InfluxDB.prototype as unknown as {
      writeMeasurement: WriteMeasurementStub;
    }
  ).writeMeasurement;
}

function stubWriteMeasurement(): WriteMeasurementStub {
  return stubMethod(
    influx.InfluxDB.prototype,
    'writeMeasurement',
  ) as unknown as WriteMeasurementStub;
}

function loadInfluxServiceWithLogger(
  logger: (
    ...args: Parameters<typeof winston.Logger.prototype.log>
  ) => ReturnType<typeof winston.Logger.prototype.log>,
): TestInfluxService {
  stubMethod(winston.Logger.prototype, 'log').mockImplementation(logger);
  return influxService;
}

describe('Service: influx', function () {
  // restore the stubbed services
  afterEach(function () {
    restoreMocks();
  });

  context('InfluxDB disabled', function () {
    beforeEach(function () {
      // disable influx
      overrideProperty(config.influxdb, 'enabled', false);
    });

    it('Getting client returns error if no InfluxDB configured', function (done) {
      influxService._getClient(function (err) {
        try {
          expect(err!.message).toBe('No InfluxDB configured.');
          return done();
        } catch (e) {
          return done(e);
        }
      });
    });

    it('stat() finishes without error when InfluxDB is disabled', function (done) {
      influxService.stat(
        { namespace: 'supportRequest', counts: { count: 1 } },
        function (err) {
          try {
            expect(err).not.to.exist;
            return done();
          } catch (e) {
            return done(e);
          }
        },
      );
    });
  });

  context('InfluxDB enabled', function () {
    beforeEach(function () {
      // stub the config to enable influx
      overrideProperty(config, 'influxdb', {
        enabled: true,
        options: {
          // options are here to pass validation. InfluxDB is stubbed.
          host: 'example.com',
          port: 9876,
          protocol: 'https',
          database: 'example',
        },
      });

      // stub the influx.writeMeasurement method
      stubWriteMeasurement();

      // and it returns a Promise
      writeMeasurementStub().mockReturnValue(
        new Promise<void>(function (resolve) {
          process.nextTick(resolve);
        }),
      );
    });

    for (const option of ['host', 'database'] as const)
      it(`Getting client returns error without a ${option}`, function (done) {
        Reflect.deleteProperty(config.influxdb.options, option);
        influxService._getClient(function (err) {
          expect(err!.message).toBe('No InfluxDB configured.');
          done();
        });
      });

    it('enforces bounded network requests even when configuration asks for retries', function (done) {
      config.influxdb.options.pool = { requestTimeout: 60000, maxRetries: 10 };
      const constructor = stubMethod(influx, 'InfluxDB').mockImplementation(
        function () {},
      );
      influxService._getClient(function (err) {
        expect(err).not.to.exist;
        expect(constructor.mock.calls[0][0].pool).toEqual({
          requestTimeout: 2000,
          maxRetries: 0,
        });
        done();
      });
    });

    context('invalid data', function () {
      it('Writing point returns error with no measurementName', function (done) {
        influxService._writeMeasurement(
          null as never,
          { value: 1 },
          { tag: 'tag' },
          function (err) {
            try {
              expect(err!.message).toBe(
                'InfluxDB Service: no `measurementName` defined. #ghi3kH',
              );
              return done();
            } catch (e) {
              return done(e);
            }
          },
        );
      });

      it('Writing point returns error with no value', function (done) {
        influxService._writeMeasurement(
          'test',
          null as never,
          { tag: 'tag' },
          function (err) {
            try {
              expect(err!.message).toBe(
                'InfluxDB Service: no `fields` defined. #ghugGJ',
              );
              return done();
            } catch (e) {
              return done(e);
            }
          },
        );
      });

      it('Writing point returns error with no tag', function (done) {
        influxService._writeMeasurement(
          'test',
          { value: 1 },
          null as never,
          function (err) {
            try {
              expect(err!.message).toBe(
                'InfluxDB Service: no `tags` defined. #ghj3ig',
              );
              return done();
            } catch (e) {
              return done(e);
            }
          },
        );
      });

      it('Writing point returns error with wrong time format (nanoseconds)', function (done) {
        influxService._writeMeasurement(
          'test',
          { value: 1, time: 1475985480231035600 },
          { tag: 'tag' },
          function (err) {
            try {
              expect(err!.message).toBe(
                'InfluxDB Service: expected `fields.time` to be `Date` object. #f93jkh',
              );
              return done();
            } catch (e) {
              return done(e);
            }
          },
        );
      });

      it('rejects a non-string truthy measurementName', function (done) {
        influxService._writeMeasurement(
          123 as unknown as string,
          { value: 1 },
          { tag: 'tag' },
          function (err) {
            try {
              expect(err!.message).toBe(
                'InfluxDB Service: no `measurementName` defined. #ghi3kH',
              );
              expect(writeMeasurementStub()).not.toHaveBeenCalled();
              return done();
            } catch (e) {
              return done(e);
            }
          },
        );
      });

      it('logs each validation failure as an error with its message', function (done) {
        const originalEnv = process.env.NODE_ENV;
        process.env.NODE_ENV = 'development';
        const logger = vi.fn();
        const service = loadInfluxServiceWithLogger(logger);

        service._writeMeasurement('m', null, {}, function () {
          service._writeMeasurement('m', {}, null, function () {
            service._writeMeasurement('m', { time: 'x' }, {}, function () {
              service._writeMeasurement(null, {}, {}, function () {
                process.env.NODE_ENV = originalEnv;
                try {
                  expect(logger.mock.calls.map(a => [a[0], a[1]])).toEqual([
                    ['error', 'InfluxDB Service: no `fields` defined. #ghugGJ'],
                    ['error', 'InfluxDB Service: no `tags` defined. #ghj3ig'],
                    [
                      'error',
                      'InfluxDB Service: expected `fields.time` to be `Date` object. #f93jkh',
                    ],
                    [
                      'error',
                      'InfluxDB Service: no `measurementName` defined. #ghi3kH',
                    ],
                  ]);
                  return done();
                } catch (e) {
                  return done(e);
                }
              });
            });
          });
        });
      });

      it('logs validation failures outside test mode', function (done) {
        const originalEnv = process.env.NODE_ENV;
        process.env.NODE_ENV = 'development';
        const logger = vi.fn();
        const service = loadInfluxServiceWithLogger(logger);

        service._writeMeasurement(
          null,
          { value: 1 },
          { tag: 'tag' },
          function (measurementErr) {
            service._writeMeasurement(
              'test',
              null,
              { tag: 'tag' },
              function (fieldsErr) {
                service._writeMeasurement(
                  'test',
                  { value: 1 },
                  null,
                  function (tagsErr) {
                    service._writeMeasurement(
                      'test',
                      { value: 1, time: 'bad-time' },
                      { tag: 'tag' },
                      function (timeErr) {
                        process.env.NODE_ENV = originalEnv;

                        try {
                          expect(measurementErr!.message).toContain(
                            'no `measurementName`',
                          );
                          expect(fieldsErr!.message).toContain('no `fields`');
                          expect(tagsErr!.message).toContain('no `tags`');
                          expect(timeErr!.message).toContain(
                            'expected `fields.time`',
                          );
                          expect(logger).toHaveBeenCalledTimes(4);
                          return done();
                        } catch (e) {
                          return done(e);
                        }
                      },
                    );
                  },
                );
              },
            );
          },
        );
      });

      it('logs field and tag validation context outside test mode', function (done) {
        const originalEnv = process.env.NODE_ENV;
        process.env.NODE_ENV = 'development';
        const logger = vi.fn();
        const service = loadInfluxServiceWithLogger(logger);

        service._writeMeasurement(
          'testMeasurement',
          null,
          { tag: 'tag' },
          function (fieldsErr) {
            service._writeMeasurement(
              'testMeasurement',
              { value: 1 },
              null,
              function (tagsErr) {
                process.env.NODE_ENV = originalEnv;

                try {
                  expect(fieldsErr!.message).toContain('no `fields`');
                  expect(tagsErr!.message).toContain('no `tags`');
                  expect(logger).toHaveBeenCalledTimes(2);
                  expect(logger.mock.calls[0][2].measurement).toBe(
                    'testMeasurement',
                  );
                  expect(logger.mock.calls[1][2].measurement).toBe(
                    'testMeasurement',
                  );
                  return done();
                } catch (e) {
                  return done(e);
                }
              },
            );
          },
        );
      });

      it('logs invalid time validation context outside test mode', function (done) {
        const originalEnv = process.env.NODE_ENV;
        process.env.NODE_ENV = 'development';
        const logger = vi.fn();
        const service = loadInfluxServiceWithLogger(logger);

        service._writeMeasurement(
          'testMeasurement',
          { value: 1, time: 'bad-time' },
          { tag: 'tag' },
          function (err) {
            process.env.NODE_ENV = originalEnv;

            try {
              expect(err!.message).toContain('expected `fields.time`');
              expect(logger).toHaveBeenCalledTimes(1);
              expect(logger.mock.calls[0][2].measurement).toBe(
                'testMeasurement',
              );
              expect(logger.mock.calls[0][2].time).toBe('bad-time');
              return done();
            } catch (e) {
              return done(e);
            }
          },
        );
      });

      it('does not log validation failures while running in test mode', function (done) {
        const logger = vi.fn();
        const service = loadInfluxServiceWithLogger(logger);

        service._writeMeasurement(
          null,
          { value: 1 },
          { tag: 'tag' },
          function (err) {
            try {
              expect(err!.message).toContain('no `measurementName`');
              expect(logger).not.toHaveBeenCalled();
              return done();
            } catch (e) {
              return done(e);
            }
          },
        );
      });

      it('does not log invalid field validation while running in test mode', function (done) {
        const logger = vi.fn();
        const service = loadInfluxServiceWithLogger(logger);

        service._writeMeasurement(
          'testMeasurement',
          null,
          { tag: 'tag' },
          function (err) {
            try {
              expect(err!.message).toContain('no `fields`');
              expect(logger).not.toHaveBeenCalled();
              return done();
            } catch (e) {
              return done(e);
            }
          },
        );
      });

      it('does not log invalid tag validation while running in test mode', function (done) {
        const logger = vi.fn();
        const service = loadInfluxServiceWithLogger(logger);

        service._writeMeasurement(
          'testMeasurement',
          { value: 1 },
          null,
          function (err) {
            try {
              expect(err!.message).toContain('no `tags`');
              expect(logger).not.toHaveBeenCalled();
              return done();
            } catch (e) {
              return done(e);
            }
          },
        );
      });

      it('does not log invalid time validation while running in test mode', function (done) {
        const logger = vi.fn();
        const service = loadInfluxServiceWithLogger(logger);

        service._writeMeasurement(
          'testMeasurement',
          { value: 1, time: 'bad-time' },
          { tag: 'tag' },
          function (err) {
            try {
              expect(err!.message).toContain('expected `fields.time`');
              expect(logger).not.toHaveBeenCalled();
              return done();
            } catch (e) {
              return done(e);
            }
          },
        );
      });
    }); // end of context 'invalid data'

    context('valid data', function () {
      it('allows writeMeasurement success without a callback', function () {
        // A hand-rolled thenable lets us see synchronously whether the success
        // handler throws, instead of relying on an unhandled rejection.
        let thrown: unknown;
        writeMeasurementStub().mockReturnValue({
          then(onFulfilled: () => void) {
            try {
              onFulfilled();
            } catch (err) {
              thrown = err;
            }
            return { catch() {} };
          },
        } as unknown as Promise<void>);

        influxService._writeMeasurement(
          'test',
          { value: 1 },
          { tag: 'tag' },
          undefined as never,
        );

        expect(writeMeasurementStub()).toHaveBeenCalledTimes(1);
        expect(thrown).not.to.exist;
      });

      it('calls back once without an error after a successful write', function (done) {
        const callback = vi.fn();

        influxService._writeMeasurement(
          'test',
          { value: 1 },
          { tag: 'tag' },
          callback,
        );

        setImmediate(function () {
          try {
            expect(callback).toHaveBeenCalledTimes(1);
            expect(callback.mock.calls[0]).toEqual([]);
            done();
          } catch (err) {
            done(err);
          }
        });
      });

      it('writes the messages namespace as messageSent and other namespaces unchanged', function (done) {
        influxService.stat(
          { namespace: 'messages', counts: { sent: 1 } },
          function () {
            influxService.stat(
              { namespace: 'other', counts: { sent: 1 } },
              function () {
                try {
                  expect(
                    writeMeasurementStub().mock.calls.map(a => a[0]),
                  ).toEqual(['messageSent', 'other']);
                  done();
                } catch (err) {
                  done(err);
                }
              },
            );
          },
        );
      });

      it('propagates writeMeasurement client errors', function (done) {
        stubMethod(influxService, '_getClient').mockImplementation(cb => {
          cb(new Error('client fail'));
        });

        influxService._writeMeasurement(
          'test',
          { value: 1 },
          { tag: 'tag' },
          function (err) {
            expect(err!.message).toBe('client fail');
            done();
          },
        );
      });

      it('propagates writeMeasurement promise rejections', function (done) {
        writeMeasurementStub().mockReturnValue(
          Promise.reject(new Error('write failed')),
        );

        influxService._writeMeasurement(
          'test',
          { value: 1 },
          { tag: 'tag' },
          function (err) {
            expect(err!.message).toBe('write failed');
            done();
          },
        );
      });

      it('calls back without throwing when no client and no error are returned', function (done) {
        stubMethod(influxService, '_getClient').mockImplementation(cb => {
          cb(null);
        });

        influxService._writeMeasurement(
          'test',
          { value: 1 },
          { tag: 'tag' },
          function (err) {
            try {
              expect(err).not.to.exist;
              expect(writeMeasurementStub()).not.toHaveBeenCalled();
              return done();
            } catch (e) {
              return done(e);
            }
          },
        );
      });

      it('does not log writeMeasurement promise rejections in test mode', function (done) {
        const logger = vi.fn();
        const service = loadInfluxServiceWithLogger(logger);
        writeMeasurementStub().mockReturnValue(
          Promise.reject(new Error('write failed')),
        );

        service._writeMeasurement(
          'test',
          { value: 1 },
          { tag: 'tag' },
          function (err) {
            try {
              expect(err!.message).toBe('write failed');
              expect(logger).not.toHaveBeenCalled();
              return done();
            } catch (e) {
              return done(e);
            }
          },
        );
      });

      it('logs writeMeasurement promise rejections outside test mode', function (done) {
        const originalEnv = process.env.NODE_ENV;
        process.env.NODE_ENV = 'development';
        const logger = vi.fn();
        const service = loadInfluxServiceWithLogger(logger);
        writeMeasurementStub().mockReturnValue(
          Promise.reject(new Error('write failed')),
        );

        service._writeMeasurement(
          'test',
          { value: 1 },
          { tag: 'tag' },
          function (err) {
            process.env.NODE_ENV = originalEnv;

            try {
              expect(err!.message).toBe('write failed');
              expect(logger).toHaveBeenCalledTimes(1);
              expect(logger.mock.calls[0][0]).toBe('error');
              expect(logger.mock.calls[0][1]).toBe(
                'InfluxDB Service: Error while writing to InfluxDB #fj38hh',
              );
              expect(logger.mock.calls[0][2]).toMatchObject({
                measurement: 'test',
                fields: { value: 1 },
                tags: { tag: 'tag' },
              });
              done();
            } catch (e) {
              done(e);
            }
          },
        );
      });
    }); // end of context 'valid data'
  }); // end of context 'InfluxDB enabled'
});
