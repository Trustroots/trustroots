import { expect } from 'vitest';
import sinon from 'sinon';
import assert from 'node:assert/strict';
import statsService from './../../server/services/stats.server.service.mts';
import influxService from './../../server/services/influx.server.service.mts';

function loadStatsService() {
  const stat = sinon.stub(influxService, 'stat').callsArg(1);
  return { influxService: { stat }, statsService };
}

describe('Stats service unit tests', () => {
  afterEach(() => sinon.restore());

  it('acknowledges telemetry when the backend never calls back', () => {
    const backend = sinon.stub(influxService, 'stat');
    const accepted = sinon.spy();
    statsService.stat({ namespace: 'outage', counts: { count: 1 } }, accepted);
    expect(accepted.calledOnce).toBe(true);
    backend.firstCall.args[1](new Error('unavailable'));
    expect(accepted.calledOnce).toBe(true);
  });

  it('caps outstanding writes and resumes after completion', () => {
    const backend = sinon.stub(influxService, 'stat');
    const accepted = sinon.spy();
    const point = { namespace: 'outage', counts: { count: 1 } };
    const fill = () => {
      for (let i = 0; i < 33; i += 1) statsService.stat(point, accepted);
    };
    fill();
    expect(backend.callCount).toBe(32);
    expect(accepted.callCount).toBe(33);
    backend
      .getCalls()
      .forEach((call: import('sinon').SinonSpyCall) => call.args[1]());
    // A backend that calls back twice frees its slot only once
    backend.firstCall.args[1]();
    fill();
    expect(backend.callCount).toBe(64);
    backend
      .getCalls()
      .slice(32)
      .forEach((call: import('sinon').SinonSpyCall) => call.args[1]());
  });

  it('acknowledges telemetry when the backend throws synchronously', () => {
    sinon.stub(influxService, 'stat').throws(new Error('unavailable'));
    const accepted = sinon.spy();
    statsService.stat({ namespace: 'outage', counts: { count: 1 } }, accepted);
    expect(accepted.calledOnce).toBe(true);
  });

  it('preserves backend acknowledgement and errors for delivery-aware jobs', () => {
    const backend = sinon.stub(influxService, 'stat');
    const callback = sinon.spy();
    statsService.deliver({ namespace: 'job', counts: { count: 1 } }, callback);
    expect(callback.called).toBe(false);
    const error = new Error('unavailable');
    backend.firstCall.args[1](error);
    expect(callback.calledOnceWithExactly(error)).toBe(true);
    statsService.deliver({} as never, callback);
    expect(callback.callCount).toBe(2);
  });

  it('records a count stat', done => {
    const { influxService, statsService } = loadStatsService();

    statsService.count('unitCount', done);

    expect(influxService.stat.firstCall.args[0]).toEqual({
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

    expect(influxService.stat.firstCall.args[0]).toEqual({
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

    expect(influxService.stat.firstCall.args[0]).toEqual({
      namespace: 'unitCount',
      counts: {
        count: 4,
      },
    });
  });

  it('records a count stat when no callback is provided', () => {
    const { influxService, statsService } = loadStatsService();

    statsService.count('unitCount');

    expect(influxService.stat.firstCall.args[0]).toEqual({
      namespace: 'unitCount',
      counts: {
        count: 1,
      },
    });
  });

  it('records an explicit count when only the count is given', () => {
    const { influxService, statsService } = loadStatsService();

    statsService.count('unitCount', 5);

    expect(influxService.stat.firstCall.args[0]).toEqual({
      namespace: 'unitCount',
      counts: { count: 5 },
    });
  });

  it('records a count stat with time and no callback', () => {
    const { influxService, statsService } = loadStatsService();
    const time = new Date('2026-06-06T10:00:00.000Z');

    statsService.count('unitCount', 2, time);

    expect(influxService.stat.firstCall.args[0]).toEqual({
      namespace: 'unitCount',
      counts: { count: 2 },
      time,
    });
  });

  it('records a value stat with time and no callback', () => {
    const { influxService, statsService } = loadStatsService();
    const time = new Date('2026-06-06T10:00:00.000Z');

    statsService.value('unitValue', 12, time);

    expect(influxService.stat.firstCall.args[0]).toEqual({
      namespace: 'unitValue',
      values: { value: 12 },
      time,
    });
  });

  it('keeps accepting telemetry after the backend throws repeatedly', () => {
    const backend = sinon.stub(influxService, 'stat').throws(new Error('down'));
    for (let i = 0; i < 40; i += 1) {
      statsService.stat({ namespace: 'outage', counts: { count: 1 } });
    }
    expect(backend.callCount).toBe(40);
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
    const fn = sinon.spy();
    const cb = sinon.spy();

    // function in the count slot with an explicit (undefined) time
    statsService.count('unitCount', fn, undefined);
    // function in the time slot with an explicit callback after it
    statsService.count('unitCount', 2, fn, cb);
    statsService.value('unitValue', 2, fn, cb);

    expect(influxService.stat.called).toBe(false);
    expect(cb.callCount).toBe(2);
    cb.args.forEach((args: unknown[]) => {
      assert.ok(args[0] instanceof Error);
    });
    expect(fn.called).toBe(false);
  });

  it('records a value stat', done => {
    const { influxService, statsService } = loadStatsService();

    statsService.value('unitValue', 12, done);

    expect(influxService.stat.firstCall.args[0]).toEqual({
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

    expect(influxService.stat.firstCall.args[0]).toEqual({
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

    expect(influxService.stat.firstCall.args[0]).toEqual({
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

    expect(influxService.stat.firstCall.args[0]).toEqual(stat);
  });

  it('rejects an invalid stat object', done => {
    const { influxService, statsService } = loadStatsService();

    statsService.stat(
      { values: { count: 1 } } as never,
      (err?: Error | null) => {
        assert.ok(err instanceof Error);
        expect(influxService.stat.called).toBe(false);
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
