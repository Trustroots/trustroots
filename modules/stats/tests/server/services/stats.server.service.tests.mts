import { expect, vi, type Mock } from 'vitest';
import { stubMethod } from '../../../../../testutils/server/mocks.mts';
import type { StatObject } from '../../../server/services/stats.server.service.mts';

import statsService from './../../../server/services/stats.server.service.mts';
import influxService from './../../../server/services/influx.server.service.mts';

describe('General Stats API Service Unit Tests', function () {
  let influxStat: Mock;

  beforeEach(function () {
    // replace the influx service stat() function with fake version
    influxStat = stubMethod(influxService, 'stat');
    influxStat.mockImplementation((...args) => queueMicrotask(() => args[1]()));
  });

  afterEach(function () {
    // restore the stubbed services
    vi.restoreAllMocks();
  });

  describe('The stat(stat) function', function () {
    context('invalid data', function () {
      it('[namespace not string] should throw error: The stat.namespace should be a string', function (done) {
        statsService.stat(
          { namespace: null } as unknown as StatObject,
          function (e: Error | null | undefined) {
            try {
              expect(e?.message).toBe('The stat.namespace should be a string');
              return done();
            } catch (e) {
              return done(e);
            }
          },
        );
      });
    });
  });
});
