import type { Mock } from 'vitest';
import NostrService from '@/modules/core/client/services/nostr.client.service';
import type { Event } from 'nostr-tools';

interface MockRelaySubscription {
  close: Mock;
}

type MockNostrEvent = Omit<Partial<Event>, 'tags'> & {
  tags?: Array<Array<string | undefined>>;
};
interface MockSubscriptionCallbacks {
  onevent: (event: MockNostrEvent) => void;
  oneose: () => void;
  onclose: (reason: string) => void;
}

interface MockRelayInstance {
  url: string;
  connected?: boolean;
  onclose: () => void;
  connect: Mock<(...args: []) => Promise<void>>;
  close: Mock<(...args: []) => void>;
  subscribe: Mock<
    (
      ...args: [filters: unknown, callbacks: MockSubscriptionCallbacks]
    ) => MockRelaySubscription
  >;
}

interface MockRelayConstructor extends Mock {
  _lastInstance?: MockRelayInstance;
}

// Mock nostr-tools/relay
vi.mock('nostr-tools/relay', () => {
  const MockRelay = vi.fn(function (url: string): MockRelayInstance {
    const instance = {
      url,
      connect: vi.fn().mockResolvedValue(undefined),
      close: vi.fn(),
      subscribe: vi.fn().mockImplementation(() => ({ close: vi.fn() })),
      onclose: vi.fn(),
    };
    // Store last created instance for test access
    (MockRelay as MockRelayConstructor)._lastInstance = instance;
    return instance;
  }) as MockRelayConstructor;
  return { Relay: MockRelay };
});

const { Relay } = (await vi.importMock('nostr-tools/relay')) as {
  Relay: MockRelayConstructor;
};

function lastRelay(): MockRelayInstance {
  if (!Relay._lastInstance) {
    throw new Error('Expected a relay instance to have been created');
  }
  return Relay._lastInstance;
}

describe('NostrService', () => {
  let service: NostrService;
  const RELAY_URL = 'wss://relay.example.com';

  beforeEach(() => {
    vi.clearAllMocks();
    service = new NostrService(RELAY_URL);
  });

  describe('hackerspace place subscriptions', () => {
    it('opens independent publication connections to both fixed relays', async () => {
      const shared = await service.connect();
      const connections = await service.connectHackerPlaceRelays();
      expect(connections.map(connection => connection.url)).toEqual([
        'wss://relay.trustroots.org',
        'wss://relay.nomadwiki.org',
      ]);
      expect(Relay).toHaveBeenCalledTimes(3);
      expect(connections.every(connection => connection.relay !== null)).toBe(
        true,
      );
      expect(service.relay).toBe(shared);
      expect(connections.every(connection => connection.relay !== shared)).toBe(
        true,
      );
      for (const connection of connections) connection.relay?.close();
    });

    it('closes a failed connection and keeps the other available', async () => {
      const close = vi.fn();
      Relay.mockImplementationOnce(function (url: string) {
        return {
          url,
          connect: vi.fn().mockRejectedValue(new Error('offline')),
          close,
          subscribe: vi.fn(),
          onclose: vi.fn(),
        };
      });
      const connections = await service.connectHackerPlaceRelays();
      expect(connections[0]).toEqual({
        url: 'wss://relay.trustroots.org',
        relay: null,
      });
      expect(connections[1].relay).not.toBeNull();
      expect(close).toHaveBeenCalledTimes(1);
      connections[1].relay?.close();
    });

    const placeRelays = () =>
      Relay.mock.results
        .slice(-2)
        .map(result => result.value as MockRelayInstance);
    const place = (
      id: string,
      created_at = 1,
      pubkey = 'author',
      tags = [['d', 'example-place']],
    ) => ({ id, created_at, pubkey, tags, content: id });

    it('merges both relays, ignores duplicates and old versions, and preserves separate authors', async () => {
      const onEvent = vi.fn();
      const onEose = vi.fn();
      const onClose = vi.fn();
      const group = await service.subscribeHackerPlaces(onEvent, {
        onEose,
        onClose,
      });
      const [trustroots, nomadwiki] = placeRelays();
      for (const relay of [trustroots, nomadwiki])
        expect(relay.subscribe).toHaveBeenCalledWith(
          [{ kinds: [33000], '#L': ['physical-location'], limit: 1000 }],
          expect.any(Object),
        );
      const a = trustroots.subscribe.mock.calls[0][1];
      const b = nomadwiki.subscribe.mock.calls[0][1];
      a.onevent(place('first'));
      b.onevent(place('first'));
      b.onevent(place('newest', 3));
      a.onevent(place('older', 2));
      a.onevent(place('zzzz', 3));
      b.onevent(place('aaaa', 3));
      b.onevent(place('other-author', 1, 'other-author'));
      b.onevent(place('no-identifier', 1, 'author', []));
      expect(onEvent.mock.calls.map(call => call[0].id)).toEqual([
        'first',
        'newest',
        'aaaa',
        'other-author',
        'no-identifier',
      ]);
      a.oneose();
      expect(onEose).not.toHaveBeenCalled();
      b.oneose();
      b.oneose();
      expect(onEose).toHaveBeenCalledTimes(1);
      a.onclose('first offline');
      expect(onClose).not.toHaveBeenCalled();
      b.onclose('both offline');
      expect(onClose).toHaveBeenCalledWith('both offline');
      group.close();
      group.close();
      a.onevent(place('after-close', 5));
      a.oneose();
      a.onclose('after close');
      expect(onEvent).toHaveBeenCalledTimes(5);
      service.unsubscribeHackerPlaces();
      for (const relay of [trustroots, nomadwiki])
        expect(relay.close).toHaveBeenCalledTimes(1);
    });

    it('keeps Nomadwiki discovery available when Trustroots cannot connect', async () => {
      Relay.mockImplementationOnce(function (url: string) {
        return {
          url,
          connect: vi.fn().mockRejectedValue(new Error('offline')),
          close: vi.fn(),
        };
      });
      const onEose = vi.fn();
      const onClose = vi.fn();
      await service.subscribeHackerPlaces(vi.fn(), { onEose, onClose });
      const relay = lastRelay();
      const callbacks = relay.subscribe.mock.calls[0][1];
      callbacks.oneose();
      expect(onEose).toHaveBeenCalledTimes(1);
      callbacks.onclose('offline');
      expect(onClose).toHaveBeenCalledWith('offline');
      service.unsubscribeHackerPlaces();
    });

    it('finishes loading when the other relay closes before its end-of-stored-events', async () => {
      const onEose = vi.fn();
      await service.subscribeHackerPlaces(vi.fn(), { onEose });
      const [a, b] = placeRelays().map(
        relay => relay.subscribe.mock.calls[0][1],
      );
      a.oneose();
      b.onclose('closed');
      expect(onEose).toHaveBeenCalledTimes(1);
      a.onclose('closed');
      service.unsubscribeHackerPlaces();
    });

    it('supports default callbacks, replaces only place subscriptions, and cleans up on disconnect', async () => {
      await service.subscribeHackerPlaces(vi.fn());
      const first = placeRelays();
      for (const relay of first) relay.subscribe.mock.calls[0][1].oneose();
      for (const relay of first)
        relay.subscribe.mock.calls[0][1].onclose('closed');
      await service.subscribeHackerPlaces(vi.fn());
      for (const relay of first) expect(relay.close).toHaveBeenCalledTimes(1);
      const next = placeRelays();
      service.disconnect();
      for (const relay of next) expect(relay.close).toHaveBeenCalledTimes(1);
    });

    it('cleans up connections that finish opening after unsubscribe', async () => {
      const opening = service.subscribeHackerPlaces(vi.fn());
      service.unsubscribeHackerPlaces();
      await opening;
      for (const relay of placeRelays())
        expect(relay.close).toHaveBeenCalledTimes(1);
    });

    it('reports complete connection failure for both discovery consumers', async () => {
      vi.spyOn(service, 'connectHackerPlaceRelays').mockResolvedValue([
        { url: 'trustroots', relay: null },
        { url: 'nomadwiki', relay: null },
      ]);
      await expect(service.subscribeHackerPlaces(vi.fn())).rejects.toThrow(
        'No place discovery relays',
      );
      await expect(service.fetchHackerPlaceEvents()).rejects.toThrow(
        'No place discovery relays',
      );
    });

    it.each(['eose', 'close'])(
      'collects newest preview events from both relays until %s',
      async completion => {
        const result = service.fetchHackerPlaceEvents();
        for (let count = 0; count < 8; count++) await Promise.resolve();
        const [a, b] = placeRelays().map(
          relay => relay.subscribe.mock.calls[0][1],
        );
        a.onevent(place('old'));
        b.onevent(place('latest', 2));
        b.onevent(place('unaddressed', 1, 'author', []));
        if (completion === 'eose') {
          a.oneose();
          b.oneose();
        } else {
          a.onclose('closed');
          b.onclose('closed');
        }
        expect(await result).toEqual([
          place('latest', 2),
          place('unaddressed', 1, 'author', []),
        ]);
        for (const relay of placeRelays()) {
          expect(relay.close).toHaveBeenCalledTimes(1);
          expect(
            relay.subscribe.mock.results[0].value.close,
          ).toHaveBeenCalledTimes(1);
        }
      },
    );

    it('cleans up if relays synchronously end a preview subscription', async () => {
      for (let index = 0; index < 2; index++)
        Relay.mockImplementationOnce(function (url: string) {
          return {
            url,
            connect: vi.fn().mockResolvedValue(undefined),
            close: vi.fn(),
            subscribe: vi.fn((_filters, callbacks) => {
              callbacks.oneose();
              return { close: vi.fn() };
            }),
          };
        });
      expect(await service.fetchHackerPlaceEvents()).toEqual([]);
      for (let count = 0; count < 4; count++) await Promise.resolve();
      for (const relay of placeRelays())
        expect(relay.close).toHaveBeenCalledTimes(1);
    });
  });

  describe('constructor', () => {
    it('stores the relay URL', () => {
      expect(service.relayUrl).toBe(RELAY_URL);
    });

    it('initializes with null relay', () => {
      expect(service.relay).toBeNull();
    });
  });

  describe('connect()', () => {
    it('creates a new Relay and connects', async () => {
      const relay = await service.connect();
      expect(Relay).toHaveBeenCalledWith(RELAY_URL);
      expect(relay.connect).toHaveBeenCalled();
      expect(service.relay).toBe(relay);
    });

    it('returns existing relay if already connected', async () => {
      const relay1 = (await service.connect(), lastRelay());
      const relay2 = await service.connect();
      expect(relay1).toBe(relay2);
      expect(Relay).toHaveBeenCalledTimes(1);
    });

    it('creates a new relay if the previous relay has closed', async () => {
      const relay1 = (await service.connect(), lastRelay());
      relay1.connected = false;

      const relay2 = await service.connect();

      expect(relay2).not.toBe(relay1);
      expect(Relay).toHaveBeenCalledTimes(2);
    });

    it('clears the relay and subscriptions when the active relay closes', async () => {
      const relay = (await service.connect(), lastRelay());

      relay.onclose();

      expect(service.relay).toBeNull();
    });

    it('leaves a newer relay in place when an older relay closes', async () => {
      const relay1 = (await service.connect(), lastRelay());
      relay1.connected = false;
      const relay2 = await service.connect();

      relay1.onclose();

      expect(service.relay).toBe(relay2);
    });
  });

  describe('disconnect()', () => {
    it('closes all subscriptions and the relay', async () => {
      await service.connect();

      service.disconnect();

      expect(service.relay).toBeNull();
    });

    it('handles disconnect when not connected', () => {
      expect(() => service.disconnect()).not.toThrow();
    });
  });
});
