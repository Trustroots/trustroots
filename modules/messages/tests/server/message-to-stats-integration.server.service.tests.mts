import { expect } from 'vitest';
import {
  stubMethod,
  restoreMocks,
  overrideProperty,
} from '../../../../testutils/server/mocks.mts';
import config from './../../../../config/config.mts';
import EventEmitter from 'events';
import influx from 'influx';
import messageController from './../../server/controllers/messages.server.controller.mts';
import * as utils from '../../../../testutils/server/data.server.testutil.mts';
import type { UserDocument } from '../../../../testutils/server/model-contracts.mts';

describe('Message to Stats API server service Integration Test', function () {
  let reachEventEmitter: import('node:events').EventEmitter;
  before(function () {
    // this emitter will emit event 'reachedInfluxdb' with variables measurement,
    // fields, tags when the influxdb stub is reached
    reachEventEmitter = new EventEmitter();
  });
  beforeEach(function () {
    // it will emit an event 'reachedInfluxdb' which should be caught in the tests
    stubMethod(
      influx.InfluxDB.prototype,
      'writeMeasurement',
    ).mockImplementation(function (measurement, fields, tags) {
      return new Promise<void>(function (resolve) {
        reachEventEmitter.emit('reachedInfluxdb', measurement, fields, tags);
        resolve();
      });
    });
  });
  // back to the original
  afterEach(function () {
    restoreMocks();
  });
  let user1: UserDocument;
  let user2: UserDocument;
  // here we create the users before each test
  beforeEach(function (done) {
    user1 = utils.createTestUser({
      email: 'user1@test.com',
      username: 'username1',
      password: 'password123',
      description: '.'.repeat(config.profileMinimumLength),
    });
    user2 = utils.createTestUser({
      email: 'user2@test.com',
      username: 'username2',
      password: 'password123',
    });
    // save those users to mongoDB
    user1
      .save()
      .then(() => {
        user2
          .save()
          .then(() => {
            done();
          })
          .catch(done);
      })
      .catch(done);
  });
  afterEach(utils.clearDatabase);
  context('when a new message is sent', function () {
    // send the new message, do it synchronously
    // otherwise the event may be too early and miss the tests
    // there should be no asynchronous beforeEach after this
    // the tests themselves will wait for the event of reaching influxdb
    beforeEach(function () {
      // we're stubbing the express.response here
      // (not sure if i use the mocking/stubbing terminology right)
      class Res {
        status(_statusCode: number): this {
          void _statusCode;
          return this;
        }
        send(_response: unknown): void {
          void _response;
        }
        json(response: unknown): void {
          this.send(response);
        }
      }
      const req = {
        user: {
          _id: user1._id,
          roles: ['user'],
        },
        body: {
          userTo: String(user2._id),
          content: '.'.repeat(config.limits.longMessageMinimumLength - 1),
        },
      };
      const res = new Res();
      // sending the message via controller
      messageController.send(req, res);
    });
    context('when influxdb is enabled', function () {
      // stubbing the influxdb config
      beforeEach(function () {
        overrideProperty(config.influxdb, 'enabled', true);
        overrideProperty(config.influxdb, 'options', {
          host: 'localhost',
          port: 4242,
          protocol: 'http',
          database: 'will-never-be-reached',
        });
      });
      it('the data should reach the database', function (done) {
        // we want to call the listener when the influxdb is reached
        // that means the test passed
        reachEventEmitter.once('reachedInfluxdb', function () {
          return done();
        });
        // otherwise the test will fail with timeout
      });
      it('the data should have a proper format', function (done) {
        // we want to call the listener only once
        reachEventEmitter.once(
          'reachedInfluxdb',
          function (
            measurement: string,
            points: Array<{
              fields: Record<string, string | number>;
              tags: Record<string, string | number>;
            }>,
          ) {
            try {
              expect(measurement).toBe('messageSent');
              expect(points.length).toBe(1);
              expect(points[0].fields).to.exist;
              expect(points[0].tags).to.exist;
              expect(points[0].fields).toHaveProperty('messageLength');
              expect(points[0].tags).toHaveProperty('messageLengthType');
              expect(points[0].tags).toHaveProperty('position', 'first');
              return done();
            } catch (e) {
              return done(e);
            }
          },
        );
      });
    });
    // @TODO test "when influxdb is disabled" with a mock: saving data to
    // statistics should be silently ignored. We don't see any way to test this.
  });
});
