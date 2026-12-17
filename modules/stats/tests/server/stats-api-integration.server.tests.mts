import { expect, type Mock } from 'vitest';
import {
  stubMethod,
  restoreMocks,
  overrideProperty,
} from '../../../../testutils/server/mocks.mts';
// Testing that when we send general proper data points to stats api,
// the correct data will arrive to the InfluxDB endpoint

import influx from 'influx';
import statsService from './../../server/services/stats.server.service.mts';
import config from './../../../../config/config.mts';

type WriteMeasurementArgs = Parameters<
  typeof influx.InfluxDB.prototype.writeMeasurement
>;
type WriteMeasurementStub = Mock<
  (
    ...args: WriteMeasurementArgs
  ) => ReturnType<typeof influx.InfluxDB.prototype.writeMeasurement>
>;
let writeMeasurement: WriteMeasurementStub;

describe('Stat API integration tests', function () {
  // restoring stubs
  afterEach(function () {
    // restore the stubbed services
    restoreMocks();
  });

  // stub the influx endpoint
  beforeEach(function () {
    // stub the influx endpoint(s)
    writeMeasurement = stubMethod(
      influx.InfluxDB.prototype,
      'writeMeasurement',
    ) as unknown as WriteMeasurementStub;

    // and writeMeasurement returns a Promise
    writeMeasurement.mockReturnValue(
      new Promise<void>(function (resolve) {
        process.nextTick(resolve);
      }),
    );

    // provide config options for influxdb
    overrideProperty(config.influxdb, 'options', {
      host: 'localhost',
      port: 8086,
      protocol: 'http',
      database: 'trustroots-test',
    });
  });

  context('endpoints enabled', function () {
    beforeEach(function () {
      // stub enable influx in config
      overrideProperty(config.influxdb, 'enabled', true);
    });

    context('valid data', function () {
      it('[count with time] correct data arrive to the endpoints', function (done) {
        // call the stat api count(namespace, number, date, callback)
        const testDate = new Date('2016-01-31 5:31:01.221');
        statsService.count('testCountWithTime', 2.6, testDate, function (e) {
          if (e) return done(e);

          try {
            // test influx endpoint
            expect(writeMeasurement).toHaveBeenCalledTimes(1);
            const measurement = writeMeasurement.mock.calls[0][0];
            const points = writeMeasurement.mock.calls[0][1];
            expect(points.length).toEqual(1);
            const point = points[0];

            expect(measurement).toEqual('testCountWithTime');
            expect(point).toHaveProperty(['fields', 'count'], 2.6);
            expect(point).not.toHaveProperty(['fields', 'value']);
            // the timestamp should be also present
            expect(point).toHaveProperty('timestamp', testDate);

            return done();
          } catch (e) {
            return done(e);
          }
        });
      });

      it('[value with time] correct data arrive to the endpoints', function (done) {
        // call the stat api value(namespace, number, date, callback)
        const testDate = new Date('2016-01-30 5:32:01.221');
        statsService.value('testValueWithTime', -3.78, testDate, function (e) {
          if (e) return done(e);

          try {
            // test influx endpoint
            expect(writeMeasurement).toHaveBeenCalledTimes(1);
            const measurement = writeMeasurement.mock.calls[0][0];
            const points = writeMeasurement.mock.calls[0][1];
            expect(points.length).toEqual(1);
            const point = points[0];

            expect(measurement).toEqual('testValueWithTime');
            expect(point).toHaveProperty(['fields', 'value'], -3.78);
            expect(point).not.toHaveProperty(['fields', 'count']);
            // the timestamp should be also present
            expect(point).toHaveProperty('timestamp', testDate);

            return done();
          } catch (e) {
            return done(e);
          }
        });
      });
    });
  });
});
