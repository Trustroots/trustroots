import type { Event, EventTemplate } from 'nostr-tools';
import { getNostrServiceSigner } from '../../../core/server/services/nostr-service-signer.server.mts';
import { withAuthenticatedNostrRelay } from '../../../core/shared/nostr-authenticated-relay.mts';
import {
  CHAT_ATTRIBUTION_TAG,
  CHAT_LIFETIME_SECONDS,
  chatTemplate,
  chatTopics,
  type ChatRoom,
} from '../../shared/circle-chat.ts';

function requireServiceSigner() {
  const signer = getNostrServiceSigner();
  if (!signer) {
    throw new Error('Circle chat signer is unavailable');
  }
  return {
    publicKey: signer.publicKey,
    sign: async (event: EventTemplate) => signer.sign(event),
  };
}

export async function readCircleChat(room: ChatRoom) {
  const { publicKey, sign } = requireServiceSigner();
  const messages = await withAuthenticatedNostrRelay(sign, relay => {
    return new Promise<Event[]>((resolve, reject) => {
      const limit = 200;
      const messages = new Map<string, Event>();
      const since = Math.floor(Date.now() / 1000) - CHAT_LIFETIME_SECONDS + 1;
      relay.subscribe(
        [{ kinds: [1], '#t': [chatTopics[room]], since, limit }],
        {
          onevent(event) {
            const now = Math.floor(Date.now() / 1000);
            if (
              !Number.isSafeInteger(event.created_at) ||
              event.created_at > now + 60
            )
              return;
            if (
              room === 'radio' &&
              event.tags.some(
                ([name, value]) =>
                  name === 't' &&
                  (value === 'nowplaying' || value === 'favorite'),
              )
            )
              return;
            const expiration = event.tags.find(
              ([name]) => name === 'expiration',
            );
            if (expiration && Number(expiration[1]) <= Date.now() / 1000)
              return;
            if (messages.size < limit) messages.set(event.id, event);
          },
          oneose: () => resolve([...messages.values()]),
          onclose: reason => reject(new Error(reason)),
        },
      );
    });
  });
  return { messages, servicePubkey: publicKey };
}

export async function publishCircleChat(
  room: ChatRoom,
  username: string,
  content: string,
  channel?: string,
) {
  const { sign } = requireServiceSigner();
  const template = chatTemplate(room, content, channel);
  template.tags.push([CHAT_ATTRIBUTION_TAG, username]);
  const event = await sign(template);
  await withAuthenticatedNostrRelay(sign, relay => relay.publish(event));
  return event;
}
