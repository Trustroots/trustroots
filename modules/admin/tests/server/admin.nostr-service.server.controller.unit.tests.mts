import assert from 'node:assert/strict';
import { finalizeEvent, generateSecretKey, nip19 } from 'nostr-tools';
import { Relay } from 'nostr-tools/relay';
import { vi } from 'vitest';
import mockModule from '../../../../testutils/server/mock-module.mts';
import {
  getServiceProfileStatus,
  publishServiceProfile,
} from '../../server/controllers/admin.nostr-service.server.controller.mts';

type Handler = typeof getServiceProfileStatus;
type Subscription = ReturnType<Relay['subscribe']>;
type SubscribeOptions = Parameters<Relay['subscribe']>[1];

const author = generateSecretKey();
const profileEvent = (content: string) =>
  finalizeEvent({ kind: 0, created_at: 1780000000, tags: [], content }, author);

function call(handler: Handler, req: object = {}) {
  const json = vi.fn();
  const status = vi.fn(() => ({ json }));
  const pending = handler(
    req as Parameters<Handler>[0],
    { set: vi.fn(), json, status } as unknown as Parameters<Handler>[1],
    () => assert.fail('Expected the handler to answer directly'),
  );
  return { json, status, pending };
}

describe('Admin Nostr service controller', () => {
  let relays: Relay[];
  let connect: ReturnType<typeof vi.spyOn>;
  let close: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    vi.stubEnv('TRUSTROOTS_NOSTR_SERVICE_NSEC', nip19.nsecEncode(author));
    relays = [];
    connect = vi
      .spyOn(Relay.prototype, 'connect')
      .mockImplementation(async function (this: Relay) {
        relays.push(this);
      });
    close = vi.spyOn(Relay.prototype, 'close').mockImplementation(() => {});
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  function answerWith(respond: (options: SubscribeOptions) => void) {
    vi.spyOn(Relay.prototype, 'subscribe').mockImplementation(
      (_filters, options) => {
        respond(options);
        return {} as Subscription;
      },
    );
  }

  it('looks up the profile on the Trustroots relay and cleans up', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    answerWith(options => options.oneose?.());
    const { json, pending } = call(getServiceProfileStatus);
    await pending;

    assert.equal(json.mock.calls[0]![0].profile, 'missing');
    assert.equal(relays[0]!.url, 'wss://relay.trustroots.org/');
    assert.equal(relays[0]!.enableReconnect, false);
    assert.deepEqual(connect.mock.calls, [[{ timeout: 5000 }]]);
    assert.equal(close.mock.calls.length, 1);
    assert.equal(vi.getTimerCount(), 0);
  });

  it('lets a later unreadable profile replace an earlier match', async () => {
    answerWith(options => {
      options.onevent?.(profileEvent('{"nip05":"_@trustroots.org"}'));
      options.onevent?.(profileEvent('not json'));
      options.oneose?.();
    });
    const { json, pending } = call(getServiceProfileStatus);
    await pending;
    assert.equal(json.mock.calls[0]![0].profile, 'missing');
  });

  it('answers as soon as the relay closes the query', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    answerWith(options => options.onclose?.('query refused'));
    const { json, pending } = call(getServiceProfileStatus);
    await vi.advanceTimersByTimeAsync(0);
    assert.equal(json.mock.calls[0]?.[0].profile, 'unavailable');
    await pending;
  });

  it('publishes through the Trustroots relay without reconnecting', async () => {
    vi.spyOn(Relay.prototype, 'publish').mockResolvedValue('accepted');
    const { pending } = call(publishServiceProfile);
    await pending;
    assert.equal(relays[0]!.url, 'wss://relay.trustroots.org/');
    assert.equal(relays[0]!.enableReconnect, false);
  });

  it('logs and reports a profile that could not be signed', async () => {
    const logged: unknown[][] = [];
    const { publishServiceProfile: publish } = await mockModule<{
      publishServiceProfile: Handler;
    }>(
      new URL(
        '../../server/controllers/admin.nostr-service.server.controller.mts',
        import.meta.url,
      ),
      { '@trustroots/logger': (...args: unknown[]) => logged.push(args) },
    );
    const error = new Error('content unavailable');
    vi.spyOn(JSON, 'stringify').mockImplementationOnce(() => {
      throw error;
    });
    const message = 'The server could not sign the Nostr service profile.';
    const { json, status, pending } = call(publish, {
      get: (header: string) => (header === 'cf-ray' ? 'ray-1' : undefined),
    });
    await pending;
    assert.deepEqual(status.mock.calls, [[500]]);
    assert.deepEqual(json.mock.calls, [[{ message }]]);
    assert.deepEqual(logged, [['error', message, { rayId: 'ray-1', error }]]);
    assert.equal(connect.mock.calls.length, 0);
  });
});
