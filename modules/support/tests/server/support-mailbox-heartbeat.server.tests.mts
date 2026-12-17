import { vi } from 'vitest';
import { stubMethod } from '../../../../testutils/server/mocks.mts';
import assert from 'node:assert/strict';
import { startSupportMailboxHeartbeat } from '../../server/services/support-mailbox-heartbeat.server.service.mts';

describe('support mailbox Agenda heartbeat', () => {
  afterEach(() => vi.restoreAllMocks());

  it('renews the lock on the minute and stops its timer', async () => {
    let tick!: () => void;
    const unref = vi.fn();
    const handle = { unref } as unknown as NodeJS.Timeout;
    const setInterval = stubMethod(global, 'setInterval').mockImplementation(
      (callback: () => void, delay?: number) => {
        assert.equal(delay, 60_000);
        tick = callback;
        return handle;
      },
    );
    const clearIntervalStub = stubMethod(global, 'clearInterval');
    const job = { touch: vi.fn().mockResolvedValue(undefined) };
    const heartbeat = startSupportMailboxHeartbeat(job as never);

    assert.equal(setInterval.mock.calls.length === 1, true);
    assert.equal(unref.mock.calls.length === 1, true);
    tick();
    await Promise.resolve();
    assert.equal(job.touch.mock.calls.length === 1, true);
    assert.doesNotThrow(() => heartbeat.assertHealthy());
    heartbeat.stop();
    assert.deepEqual(clearIntervalStub.mock.calls[0], [handle]);
  });

  it('reports a rejected lock renewal without throwing from the timer callback', async () => {
    let tick!: () => void;
    stubMethod(global, 'setInterval').mockImplementation(
      (callback: () => void) => {
        tick = callback;
        return { unref() {} } as unknown as NodeJS.Timeout;
      },
    );
    stubMethod(global, 'clearInterval');
    const error = new Error('synthetic lock failure');
    const job = { touch: vi.fn().mockRejectedValue(error) };
    const heartbeat = startSupportMailboxHeartbeat(job as never);

    assert.doesNotThrow(() => tick());
    await new Promise(resolve => setImmediate(resolve));
    assert.throws(() => heartbeat.assertHealthy(), {
      message: 'synthetic lock failure',
    });
    heartbeat.stop();
  });
});
