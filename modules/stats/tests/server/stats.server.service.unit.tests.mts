import { expect, vi } from 'vitest';
import { stubMethod } from '../../../../testutils/server/mocks.mts';
import assert from 'node:assert/strict';
import statsService from './../../server/services/stats.server.service.mts';
import influxService from './../../server/services/influx.server.service.mts';

function loadStatsService() {
  const stat = stubMethod(influxService, 'stat').mockImplementation((...args) =>
    args[1](),
  );
  return { influxService: { stat }, statsService };
}

describe('Stats service unit tests', () => {
  afterEach(() => vi.restoreAllMocks());

  it('acknowledges telemetry when the backend never calls back', () => {
    const backend = stubMethod(influxService, 'stat');
    const accepted = vi.fn();
    statsService.stat({ namespace: 'outage', counts: { count: 1 } }, accepted);
    expect(accepted).toHaveBeenCalledTimes(1);
    backend.mock.calls[0][1](new Error('unavailable'));
    expect(accepted).toHaveBeenCalledTimes(1);
  });

  it('caps outstanding writes and resumes after completion', () => {
    const backend = stubMethod(influxService, 'stat');
    const accepted = vi.fn();
    const point = { namespace: 'outage', counts: { count: 1 } };
    const fill = () => {
      for (let i = 0; i < 33; i += 1) statsService.stat(point, accepted);
    };
    fill();
    expect(backend.mock.calls.length).toBe(32);
    expect(accepted.mock.calls.length).toBe(33);
    backend.mock.calls.map(args => ({ args })).forEach(call => call.args[1]());
    // A backend that calls back twice frees its slot only once
    backend.mock.calls[0][1]();
    fill();
    expect(backend.mock.calls.length).toBe(64);
    backend.mock.calls
      .map(args => ({ args }))
      .slice(32)
      .forEach(call => call.args[1]());
  });

  it('acknowledges telemetry when the backend throws synchronously', () => {
    stubMethod(influxService, 'stat').mockThrow(new Error('unavailable'));
    const accepted = vi.fn();
    statsService.stat({ namespace: 'outage', counts: { count: 1 } }, accepted);
    expect(accepted).toHaveBeenCalledTimes(1);
  });

  it('preserves backend acknowledgement and errors for delivery-aware jobs', () => {
    const backend = stubMethod(influxService, 'stat');
    const callback = vi.fn();
    statsService.deliver({ namespace: 'job', counts: { count: 1 } }, callback);
    expect(callback).not.toHaveBeenCalled();
    const error = new Error('unavailable');
    backend.mock.calls[0][1](error);
    expect(callback).toHaveBeenCalledExactlyOnceWith(error);
    statsService.deliver({} as never, callback);
    expect(callback.mock.calls.length).toBe(2);
  });

  it('records a count stat', done => {
    const { influxService, statsService } = loadStatsService();

    statsService.count('unitCount', done);

    expect(influxService.stat.mock.calls[0][0]).toEqual({
      namespace: 'unitCount',
      counts: {
        count: 1,
      },
    });
  });

  it('records a count stat with an explicit count and time', done => {
    const { influxService, statsService } = loadStatsService();
    const time = new Date('2026-06-06T10:00:00.000Z');

    statsService.count('unitCount', 3, time, done);

    expect(influxService.stat.mock.calls[0][0]).toEqual({
      namespace: 'unitCount',
      counts: {
        count: 3,
      },
      time,
    });
  });

  it('records a count stat when the callback is the third argument', done => {
    const { influxService, statsService } = loadStatsService();

    statsService.count('unitCount', 4, done);

    expect(influxService.stat.mock.calls[0][0]).toEqual({
      namespace: 'unitCount',
      counts: {
        count: 4,
      },
    });
  });

  it('records a count stat when no callback is provided', () => {
    const { influxService, statsService } = loadStatsService();

    statsService.count('unitCount');

    expect(influxService.stat.mock.calls[0][0]).toEqual({
      namespace: 'unitCount',
      counts: {
        count: 1,
      },
    });
  });

  it('records an explicit count when only the count is given', () => {
    const { influxService, statsService } = loadStatsService();

    statsService.count('unitCount', 5);

    expect(influxService.stat.mock.calls[0][0]).toEqual({
      namespace: 'unitCount',
      counts: { count: 5 },
    });
  });

  it('records a count stat with time and no callback', () => {
    const { influxService, statsService } = loadStatsService();
    const time = new Date('2026-06-06T10:00:00.000Z');

    statsService.count('unitCount', 2, time);

    expect(influxService.stat.mock.calls[0][0]).toEqual({
      namespace: 'unitCount',
      counts: { count: 2 },
      time,
    });
  });

  it('records a value stat with time and no callback', () => {
    const { influxService, statsService } = loadStatsService();
    const time = new Date('2026-06-06T10:00:00.000Z');

    statsService.value('unitValue', 12, time);

    expect(influxService.stat.mock.calls[0][0]).toEqual({
      namespace: 'unitValue',
      values: { value: 12 },
      time,
    });
  });

  it('keeps accepting telemetry after the backend throws repeatedly', () => {
    const backend = stubMethod(influxService, 'stat').mockThrow(
      new Error('down'),
    );
    for (let i = 0; i < 40; i += 1) {
      statsService.stat({ namespace: 'outage', counts: { count: 1 } });
    }
    expect(backend.mock.calls.length).toBe(40);
  });

  it('rejects counts and values when only some are numbers', () => {
    const { statsService } = loadStatsService();

    expect(() => {
      statsService._validateStat({
        namespace: 'mixed',
        counts: { a: 1 },
        values: { b: '2' } as never,
      });
    }).toThrow('Each of counts and values should be a number');
  });

  it('does not treat a function as the shorthand callback unless it is the last of two or three arguments', () => {
    const { influxService, statsService } = loadStatsService();
    const fn = vi.fn();
    const cb = vi.fn();

    // function in the count slot with an explicit (undefined) time
    statsService.count('unitCount', fn, undefined);
    // function in the time slot with an explicit callback after it
    statsService.count('unitCount', 2, fn, cb);
    statsService.value('unitValue', 2, fn, cb);

    expect(influxService.stat).not.toHaveBeenCalled();
    expect(cb.mock.calls.length).toBe(2);
    cb.mock.calls.forEach((args: unknown[]) => {
      assert.ok(args[0] instanceof Error);
    });
    expect(fn).not.toHaveBeenCalled();
  });

  it('records a value stat', done => {
    const { influxService, statsService } = loadStatsService();

    statsService.value('unitValue', 12, done);

    expect(influxService.stat.mock.calls[0][0]).toEqual({
      namespace: 'unitValue',
      values: {
        value: 12,
      },
    });
  });

  it('records a value stat with time', done => {
    const { influxService, statsService } = loadStatsService();
    const time = new Date('2026-06-06T10:00:00.000Z');

    statsService.value('unitValue', 12, time, done);

    expect(influxService.stat.mock.calls[0][0]).toEqual({
      namespace: 'unitValue',
      values: {
        value: 12,
      },
      time,
    });
  });

  it('records a value stat when no callback is provided', () => {
    const { influxService, statsService } = loadStatsService();

    statsService.value('unitValue', 12);

    expect(influxService.stat.mock.calls[0][0]).toEqual({
      namespace: 'unitValue',
      values: {
        value: 12,
      },
    });
  });

  it('records a complex stat object', done => {
    const { influxService, statsService } = loadStatsService();
    const stat = {
      namespace: 'messages',
      counts: { sent: 1 },
      values: { length: 180 },
      tags: { type: 'firstMessage' },
      meta: { threadId: 'thread-1' },
      time: new Date('2026-06-06T10:00:00.000Z'),
    };

    statsService.stat(stat, done);

    expect(influxService.stat.mock.calls[0][0]).toEqual(stat);
  });

  it('rejects an invalid stat object', done => {
    const { influxService, statsService } = loadStatsService();

    statsService.stat(
      { values: { count: 1 } } as never,
      (err?: Error | null) => {
        assert.ok(err instanceof Error);
        expect(influxService.stat).not.toHaveBeenCalled();
        done();
      },
    );
  });

  it('rejects stat objects with empty counts and values', function () {
    const { statsService } = loadStatsService();

    expect(() => {
      statsService._validateStat({
        namespace: 'empty',
        counts: {},
        values: {},
      });
    }).toThrow('The stat should contain counts or values');
  });

  it('rejects duplicate keys across counts, values, meta and tags', function () {
    const { statsService } = loadStatsService();

    expect(() => {
      statsService._validateStat({
        namespace: 'duplicate',
        counts: { same: 1 },
        values: { same: 2 },
      });
    }).toThrow(
      'Every key of stat counts, values, meta and tags must be unique',
    );
  });

  it('rejects non-number count and value fields', function () {
    const { statsService } = loadStatsService();

    expect(() => {
      statsService._validateStat({
        namespace: 'invalidValue',
        counts: { count: '1' } as never,
      });
    }).toThrow('Each of counts and values should be a number');

    expect(() => {
      statsService._validateStat({
        namespace: 'invalidValue',
        values: { value: '1' } as never,
      });
    }).toThrow('Each of counts and values should be a number');
  });

  it('rejects non-Date time fields', function () {
    const { statsService } = loadStatsService();

    expect(() => {
      statsService._validateStat({
        namespace: 'invalidTime',
        counts: { count: 1 },
        time: '2026-06-06' as never,
      });
    }).toThrow('Time must be a Date object or not provided');
  });
});
