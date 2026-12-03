import React, { useEffect, useMemo, useState } from 'react';
import type { Event, Filter } from 'nostr-tools';
import { Button } from '@trustroots/ui/Button';
import { Textarea } from '@trustroots/ui/Textarea';
import {
  Modal,
  ModalBody,
  ModalHeader,
  ModalTitle,
} from '@trustroots/ui/Modal';
import {
  nostrService,
  NOSTR_RELAY_URL,
} from '@/modules/core/client/services/nostr.client.service';
import { useCircleMapEvents } from '../hooks/useCircleMapEvents';
import { useVisibleFoodAuthors } from '../hooks/useVisibleFoodAuthors';
import { publishFoodEvent } from '../services/food-post.client.service';
import CircleChatLog from './CircleChatLog';
import useCircleProfileUsernames from '../hooks/useCircleProfileUsernames';

export type FoodThread =
  | { kind: 'circle' }
  | { kind: 'listing'; id: string; pubkey: string; title: string };
export default function FoodConversation({
  thread,
  onClose,
}: {
  thread: FoodThread;
  onClose: () => void;
}) {
  const filters = useMemo<Filter[]>(
    () =>
      thread.kind === 'listing'
        ? [{ kinds: [1111], '#E': [thread.id], limit: 100 }]
        : [{ kinds: [30397], '#l': ['foodsharing'], limit: 200 }],
    [thread],
  );
  const { events, state } = useCircleMapEvents(nostrService, filters);
  const [sent, setSent] = useState<Event[]>([]);
  const [now, setNow] = useState(() => Date.now() / 1000);
  useEffect(() => {
    const interval = setInterval(() => setNow(Date.now() / 1000), 1000);
    return () => clearInterval(interval);
  }, []);
  const messages = useMemo(
    () =>
      [
        ...events,
        ...sent.filter(note => !events.some(event => event.id === note.id)),
      ]
        .filter(event => {
          const expiry = event.tags.find(tag => tag[0] === 'expiration');
          if (!event.content.trim() || (expiry && !(Number(expiry[1]) > now)))
            return false;
          return thread.kind === 'listing'
            ? event.kind === 1111 &&
                event.tags.some(
                  ([key, val]) => key === 'E' && val === thread.id,
                ) &&
                event.tags.some(([key, val]) => key === 'K' && val === '30397')
            : event.kind === 30397 &&
                event.tags.some(
                  ([key, val, ns]) =>
                    key === 'l' &&
                    val === 'foodsharing' &&
                    ns === 'trustroots-circle',
                ) &&
                !event.tags.some(
                  ([key, val, ns]) =>
                    (key === 'l' && ns === 'open-location-code') ||
                    (key === 'L' && val === 'open-location-code'),
                );
        })
        .sort((a, b) => a.created_at - b.created_at),
    [events, sent, thread, now],
  );
  const visible = useVisibleFoodAuthors(messages);
  const [content, setContent] = useState('');
  const [error, setError] = useState('');
  const [sending, setSending] = useState(false);
  async function send(event: React.FormEvent) {
    event.preventDefault();
    const text = content.trim();
    if (!text || /\bnsec1[0-9a-z]+/i.test(text)) {
      setError('Enter a message without private keys.');
      return;
    }
    setSending(true);
    setError('');
    try {
      const created_at = Math.floor(Date.now() / 1000);
      const tags =
        thread.kind === 'listing'
          ? [
              ['E', thread.id, NOSTR_RELAY_URL, thread.pubkey],
              ['K', '30397'],
              ['e', thread.id, NOSTR_RELAY_URL, thread.pubkey],
              ['k', '30397'],
              ['P', thread.pubkey, NOSTR_RELAY_URL],
              ['p', thread.pubkey, NOSTR_RELAY_URL],
            ]
          : [
              ['L', 'trustroots-circle'],
              ['l', 'foodsharing', 'trustroots-circle'],
              ['t', 'foodsharing'],
            ];
      const signed = await publishFoodEvent({
        kind: thread.kind === 'listing' ? 1111 : 30397,
        content: text,
        created_at,
        tags: [...tags, ['expiration', String(created_at + 30 * 86400)]],
      });
      setSent(current => [...current, signed]);
      setContent('');
    } catch {
      setError(
        'Message could not be published. Connect a Nostr signer and try again.',
      );
    } finally {
      setSending(false);
    }
  }
  const displayed = messages.filter(message =>
    visible?.includes(message.pubkey.toLowerCase()),
  );
  const usernames = useCircleProfileUsernames(
    displayed.map(event => event.pubkey),
  );
  return (
    <Modal open onClose={onClose} scrollable>
      <ModalHeader closeLabel="Close">
        <ModalTitle>
          {thread.kind === 'listing' ? thread.title : 'Foodsharing chat'}
        </ModalTitle>
      </ModalHeader>
      <ModalBody>
        {displayed.length ? (
          <div className="tw:wrap-anywhere">
            <CircleChatLog messages={displayed} usernames={usernames} />
          </div>
        ) : (
          <p>
            {state === 'error'
              ? 'The conversation could not be loaded.'
              : 'No messages yet.'}
          </p>
        )}
        <form className="tw:grid tw:gap-3" onSubmit={send}>
          <label htmlFor="food-public-message">
            Public message
            <Textarea
              id="food-public-message"
              value={content}
              maxLength={1000}
              required
              onChange={event => setContent(event.target.value)}
            />
          </label>
          <p>Messages are public. Use a Nostr browser signer to post.</p>
          {error && <p role="alert">{error}</p>}
          <Button type="submit" intent="primary" disabled={sending}>
            Send message
          </Button>
        </form>
      </ModalBody>
    </Modal>
  );
}
