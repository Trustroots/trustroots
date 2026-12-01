// nostr-tools v2 exposes the relay client through its package export map.
import { Relay } from 'nostr-tools/relay';
import type { Event } from 'nostr-tools';

export const NOSTR_RELAY_URL = 'wss://relay.trustroots.org';
export const HACKER_PLACE_RELAY_URLS = [
  NOSTR_RELAY_URL,
  'wss://relay.nomadwiki.org',
] as const;
export interface HackerPlaceRelayConnection {
  url: string;
  relay: InstanceType<typeof Relay> | null;
}
interface PlaceSubscriptionCallbacks {
  onClose?: (reason: string) => void;
  onEose?: () => void;
}

type RelaySubscription = ReturnType<InstanceType<typeof Relay>['subscribe']>;

/**
 * NostrService — manages WebSocket relay connection and Nostr subscriptions.
 * Framework-agnostic; consumed by React components.
 */
export default class NostrService {
  private hackerPlaceSubscription: { close(): void } | null = null;
  private hackerPlaceGeneration = 0;
  relayUrl: string;
  relay: InstanceType<typeof Relay> | null;
  /**
   * @param {string} relayUrl — WebSocket URL of the Nostr relay
   */
  constructor(relayUrl: string) {
    this.relayUrl = relayUrl;
    this.relay = null;
  }

  /**
   * Lazy-connect to the relay. Returns the existing relay if already connected.
   * @returns {Promise<Relay>}
   */
  async connect() {
    if (this.relay && this.relay.connected !== false) {
      return this.relay;
    }
    const relay = new Relay(this.relayUrl);
    await relay.connect();
    relay.onclose = () => {
      if (this.relay === relay) {
        this.relay = null;
      }
    };
    this.relay = relay;
    return this.relay;
  }

  disconnect() {
    this.unsubscribeHackerPlaces();
    if (this.relay) {
      this.relay.close();
      this.relay = null;
    }
  }

  unsubscribeHackerPlaces() {
    this.hackerPlaceGeneration += 1;
    this.hackerPlaceSubscription?.close();
    this.hackerPlaceSubscription = null;
  }

  async connectHackerPlaceRelays(): Promise<HackerPlaceRelayConnection[]> {
    return Promise.all(
      HACKER_PLACE_RELAY_URLS.map(async url => {
        // Publication connections have their own lifetime; map subscriptions
        // continue using the shared Trustroots connection.
        const relay = new Relay(url);
        try {
          await relay.connect();
          return { url, relay };
        } catch {
          relay.close();
          return { url, relay: null };
        }
      }),
    );
  }

  private async openHackerPlaceSubscriptions(
    onEvent: (event: Event) => void,
    { onClose, onEose }: PlaceSubscriptionCallbacks,
  ) {
    const connections = await this.connectHackerPlaceRelays();
    const available = connections.filter(connection => connection.relay);
    if (!available.length)
      throw new Error('No place discovery relays available');
    const remaining = new Set(available.map(connection => connection.url));
    const pending = new Set(remaining);
    const subscriptions: RelaySubscription[] = [];
    const latest = new Map<string, Event>();
    let closed = false;
    let ended = false;
    const ready = () => {
      if (!ended && !pending.size && remaining.size) {
        ended = true;
        onEose?.();
      }
    };
    for (const { url, relay } of available) {
      subscriptions.push(
        relay!.subscribe(
          [{ kinds: [33000], '#L': ['physical-location'], limit: 1000 }],
          {
            onevent(event) {
              if (closed) return;
              const identifier = event.tags.find(tag => tag[0] === 'd')?.[1];
              const key = `${event.pubkey}:${identifier || event.id}`;
              const previous = latest.get(key);
              // NIP-01 uses the lowest event ID to break timestamp ties.
              if (
                previous &&
                (previous.created_at > event.created_at ||
                  (previous.created_at === event.created_at &&
                    previous.id <= event.id))
              )
                return;
              latest.set(key, event);
              onEvent(event);
            },
            oneose() {
              if (closed) return;
              pending.delete(url);
              ready();
            },
            onclose(reason) {
              if (closed) return;
              remaining.delete(url);
              pending.delete(url);
              if (!remaining.size) onClose?.(reason);
              else ready();
            },
          },
        ),
      );
    }
    return {
      close() {
        if (closed) return;
        closed = true;
        for (const subscription of subscriptions) subscription.close();
        for (const { relay } of available) relay!.close();
      },
    };
  }

  async fetchHackerPlaceEvents(): Promise<Event[]> {
    const events = new Map<string, Event>();
    return new Promise((resolve, reject) => {
      let group: { close(): void } | undefined;
      let finished = false;
      const complete = () => {
        finished = true;
        group?.close();
        resolve([...events.values()]);
      };
      this.openHackerPlaceSubscriptions(
        event => {
          const identifier = event.tags.find(tag => tag[0] === 'd')?.[1];
          events.set(`${event.pubkey}:${identifier || event.id}`, event);
        },
        { onEose: complete, onClose: complete },
      )
        .then(subscription => {
          group = subscription;
          if (finished) group.close();
        })
        .catch(reject);
    });
  }

  async subscribeHackerPlaces(
    onEvent: (event: Event) => void,
    callbacks: PlaceSubscriptionCallbacks = {},
  ) {
    this.unsubscribeHackerPlaces();
    const generation = this.hackerPlaceGeneration;
    const subscription = await this.openHackerPlaceSubscriptions(
      onEvent,
      callbacks,
    );
    if (generation !== this.hackerPlaceGeneration) subscription.close();
    else this.hackerPlaceSubscription = subscription;
    return subscription;
  }
}

export const nostrService = new NostrService(NOSTR_RELAY_URL);
