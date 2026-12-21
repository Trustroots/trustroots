import { expect, vi } from 'vitest';
import {
  stubMethod,
  restoreMocks,
} from '../../../../../testutils/server/mocks.mts';
import mongoose from 'mongoose';
import mockModule from '../../../../../testutils/server/mock-module.mts';
import { setImmediate as drain } from 'node:timers/promises';
import assert from 'node:assert/strict';

const User = mongoose.model('User');
const servicePath = new URL(
  '../../../server/services/gravatar-cleanup.server.service.mts',
  import.meta.url,
);
type Cleanup =
  typeof import('../../../server/services/gravatar-cleanup.server.service.mts');

function member() {
  return {
    _id: new mongoose.Types.ObjectId(),
    emailHash: 'a'.repeat(32),
    avatarSource: 'gravatar',
  };
}

describe('Background Gravatar cleanup', () => {
  afterEach(() => restoreMocks());

  it('checks only well-formed hashes and spaces requests apart', async () => {
    vi.useFakeTimers({ now: 1_000_000, toFake: ['Date'] });
    const wait = vi.fn().mockResolvedValue(undefined);
    const { checkGravatarPhoto } = await mockModule<Cleanup>(servicePath, {
      'node:timers/promises': { setTimeout: wait },
    });
    const upstream = stubMethod(globalThis, 'fetch').mockResolvedValue(
      new Response(null, { status: 404 }),
    );
    for (const hash of ['x' + 'a'.repeat(32), 'a'.repeat(32) + 'x']) {
      assert.equal(await checkGravatarPhoto(hash), 'inconclusive');
    }
    expect(upstream).not.toHaveBeenCalled();
    assert.equal(await checkGravatarPhoto('a'.repeat(64)), 'unavailable');
    expect(wait).not.toHaveBeenCalled();
    assert.equal(await checkGravatarPhoto('b'.repeat(32)), 'unavailable');
    expect(wait).toHaveBeenCalledExactlyOnceWith(250);
  });

  it('trusts only a 404 or an image from Gravatar', async () => {
    const { checkGravatarPhoto } = await mockModule<Cleanup>(servicePath, {
      'node:timers/promises': {
        setTimeout: vi.fn().mockResolvedValue(undefined),
      },
    });
    const upstream = stubMethod(globalThis, 'fetch');
    const image = { 'content-type': 'image/png' };
    const cases: [() => Promise<Response>, string][] = [
      [async () => new Response(null, { status: 404 }), 'unavailable'],
      [async () => new Response(null, { headers: image }), 'available'],
      [
        async () => new Response(null, { status: 500, headers: image }),
        'inconclusive',
      ],
      [
        async () =>
          new Response(null, { headers: { 'content-type': 'text/html' } }),
        'inconclusive',
      ],
      [async () => new Response(null), 'inconclusive'],
      [() => Promise.reject(new Error('offline')), 'inconclusive'],
    ];
    for (const [respond, expected] of cases) {
      upstream.mockImplementation(respond);
      assert.equal(await checkGravatarPhoto('a'.repeat(32)), expected);
    }
    const [url, options] = upstream.mock.calls[0];
    assert.equal(
      url,
      `https://gravatar.com/avatar/${'a'.repeat(32)}?s=32&d=404`,
    );
    assert.equal(options?.method, 'HEAD');
    assert.equal(options?.redirect, 'error');
    assert.ok(options?.signal instanceof AbortSignal);
    assert.equal(await checkGravatarPhoto(['a'.repeat(32)]), 'inconclusive');
    assert.equal(upstream.mock.calls.length, cases.length);
  });

  it('retires only the unchanged Gravatar it checked', async () => {
    const { clearMissingGravatar } = await mockModule<Cleanup>(servicePath, {});
    const user = await new User({
      firstName: 'Avatar',
      lastName: 'Member',
      displayName: 'Avatar Member',
      email: `avatar-${Date.now()}@example.org`,
      username: `avatar${Date.now()}`,
      password: 'M3@n.jsI$Aw3$0m3',
      provider: 'local',
      avatarSource: 'gravatar',
      avatarVersion: 'v1',
    }).save();
    const snapshot = {
      _id: user._id,
      emailHash: user.emailHash,
      avatarVersion: 'v1',
    };
    assert.equal(
      await clearMissingGravatar({ ...snapshot, avatarVersion: 'v2' }),
      false,
    );
    assert.equal(await clearMissingGravatar(snapshot), true);
    const saved = await User.findById(user._id).lean<{
      avatarSource?: string;
    }>();
    assert.equal(saved?.avatarSource, 'none');
    await User.deleteOne({ _id: user._id });
  });

  it('skips profiles that do not use Gravatar', async () => {
    const { queueProfileGravatarCheck } = await mockModule<Cleanup>(
      servicePath,
      {},
    );
    const upstream = stubMethod(globalThis, 'fetch');
    queueProfileGravatarCheck({ ...member(), avatarSource: 'local' });
    await drain();
    expect(upstream).not.toHaveBeenCalled();
  });

  it('rechecks a profile once its hour-long cooldown ends', async () => {
    const clock = vi.useFakeTimers({ now: 1_000_000, toFake: ['Date'] });
    const { queueProfileGravatarCheck } = await mockModule<Cleanup>(
      servicePath,
      {
        'node:timers/promises': {
          setTimeout: vi.fn().mockResolvedValue(undefined),
        },
      },
    );
    const upstream = stubMethod(globalThis, 'fetch').mockResolvedValue(
      new Response(null, { status: 503 }),
    );
    const profile = member();
    queueProfileGravatarCheck(profile);
    await drain();
    clock.advanceTimersByTime(60 * 60 * 1000 - 1);
    queueProfileGravatarCheck(profile);
    await drain();
    expect(upstream).toHaveBeenCalledTimes(1);
    clock.advanceTimersByTime(1);
    queueProfileGravatarCheck(profile);
    await drain();
    expect(upstream).toHaveBeenCalledTimes(2);
  });

  it('bounds pending work and skips repeat checks during the cooldown', async () => {
    const { queueProfileGravatarCheck } = await mockModule<Cleanup>(
      servicePath,
      {
        'node:timers/promises': {
          setTimeout: vi.fn().mockResolvedValue(undefined),
        },
      },
    );
    const update = vi.spyOn(User, 'updateOne');
    const upstream = stubMethod(globalThis, 'fetch').mockResolvedValue(
      new Response(null, { status: 503 }),
    );
    let finishFirst!: (response: Response) => void;
    upstream.mockReturnValueOnce(
      new Promise<Response>(resolve => {
        finishFirst = resolve;
      }),
    );
    const first = member();
    queueProfileGravatarCheck({ ...member(), avatarSource: 'local' });
    queueProfileGravatarCheck({ ...member(), emailHash: undefined });
    queueProfileGravatarCheck({ ...member(), emailHash: 'invalid' });
    queueProfileGravatarCheck(first);
    queueProfileGravatarCheck(first);
    for (let i = 0; i < 50; i++) queueProfileGravatarCheck(member());
    await drain();
    expect(upstream).toHaveBeenCalledTimes(1);
    finishFirst(new Response(null, { status: 503 }));
    await drain();
    assert.equal(upstream.mock.calls.length, 50);
    queueProfileGravatarCheck(first);
    await drain();
    assert.equal(upstream.mock.calls.length, 50);
    expect(update).not.toHaveBeenCalled();
  });

  it('evicts the least recently checked cooldown entry as the cache fills', async () => {
    const clock = vi.useFakeTimers({ now: 1_000_000, toFake: ['Date'] });
    const { queueProfileGravatarCheck } = await mockModule<Cleanup>(
      servicePath,
      {
        'node:timers/promises': {
          setTimeout: vi.fn().mockResolvedValue(undefined),
        },
      },
    );
    const upstream = stubMethod(globalThis, 'fetch').mockResolvedValue(
      new Response(null, { headers: { 'content-type': 'image/png' } }),
    );
    const members = Array.from({ length: 2049 }, member);
    const queue = async (batch: typeof members) => {
      for (let i = 0; i < batch.length; i += 50) {
        batch.slice(i, i + 50).forEach(queueProfileGravatarCheck);
        await drain();
      }
    };
    await queue(members.slice(0, 1));
    clock.advanceTimersByTime(60 * 60 * 1000);
    await queue([...members.slice(1, 2048), members[0], members[2048]]);
    assert.equal(upstream.mock.calls.length, 2050);
    await queue([members[0], members[2], members[2048]]);
    assert.equal(upstream.mock.calls.length, 2050);
    await queue([members[1]]);
    assert.equal(upstream.mock.calls.length, 2051);
  });

  it('continues after a failed update without logging account details', async () => {
    const log = vi.fn();
    const { queueProfileGravatarCheck } = await mockModule<Cleanup>(
      servicePath,
      {
        '@trustroots/logger': log,
        'node:timers/promises': {
          setTimeout: vi.fn().mockResolvedValue(undefined),
        },
      },
    );
    const upstream = stubMethod(globalThis, 'fetch').mockResolvedValue(
      new Response(null, { status: 404 }),
    );
    const update = stubMethod(User, 'updateOne').mockThrow(
      new Error('write failed'),
    );
    queueProfileGravatarCheck(member());
    queueProfileGravatarCheck(member());
    await drain();
    expect(upstream).toHaveBeenCalledTimes(2);
    expect(update).toHaveBeenCalledTimes(2);
    assert.deepEqual(
      log.mock.calls,
      Array.from({ length: 2 }, () => [
        'error',
        'Could not update a profile with a missing Gravatar image.',
      ]),
    );
  });
});
