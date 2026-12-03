import type { RequestHandler } from 'express';
import { Relay } from 'nostr-tools/relay';
import log from '@trustroots/logger';
import {
  getNostrServiceSigner,
  trustrootsNostrServiceIdentifier,
} from '../../../core/server/services/nostr-service-signer.server.mts';

const relayUrl = 'wss://relay.trustroots.org';
const relayTimeout = 5_000;

async function profileStatus(publicKey: string) {
  const relay = new Relay(relayUrl);
  try {
    await relay.connect({ timeout: relayTimeout });
    return await new Promise<'published' | 'missing' | 'unavailable'>(
      resolve => {
        const timer = setTimeout(() => resolve('unavailable'), relayTimeout);
        const finish = (status: 'published' | 'missing' | 'unavailable') => {
          clearTimeout(timer);
          resolve(status);
        };
        let matchingProfile = false;

        relay.subscribe([{ kinds: [0], authors: [publicKey], limit: 1 }], {
          eoseTimeout: 2 * relayTimeout,
          onevent(event) {
            try {
              // Stryker disable next-line OptionalChaining: without it, null content throws and the catch also records no match
              matchingProfile =
                // Stryker disable next-line OptionalChaining: without it, null content throws and the catch also records no match
                JSON.parse(event.content)?.nip05 ===
                trustrootsNostrServiceIdentifier;
            } catch {
              matchingProfile = false;
            }
          },
          oneose: () => finish(matchingProfile ? 'published' : 'missing'),
          onclose: () => finish('unavailable'),
        });
      },
    );
  } catch {
    return 'unavailable';
  } finally {
    relay.close();
  }
}

export const getServiceProfileStatus: RequestHandler = async (_req, res) => {
  res.set('Cache-Control', 'private, no-store');
  const signer = getNostrServiceSigner();
  res.json(
    signer
      ? {
          publicKey: signer.publicKey,
          profile: await profileStatus(signer.publicKey),
        }
      : { publicKey: null, profile: 'unchecked' },
  );
};

export const publishServiceProfile: RequestHandler = async (req, res) => {
  const signer = getNostrServiceSigner();
  if (!signer) {
    res
      .status(503)
      .json({ message: 'The Nostr service key is missing or invalid.' });
    return;
  }

  const relay = new Relay(relayUrl);
  let message = 'The server could not sign the Nostr service profile.';
  let status = 500;
  try {
    const event = signer.sign({
      kind: 0,
      created_at: Math.floor(Date.now() / 1000),
      tags: [],
      content: JSON.stringify({
        name: 'Trustroots',
        nip05: trustrootsNostrServiceIdentifier,
      }),
    });
    status = 502;
    message = 'The server could not connect to relay.trustroots.org.';
    await relay.connect({ timeout: relayTimeout });
    message =
      'The relay did not confirm publication. Refresh status to check for the profile.';
    await relay.publish(event);
    res.json({ id: event.id });
  } catch (error) {
    log('error', message, { rayId: req.get('cf-ray'), error });
    res.status(status).json({ message });
  } finally {
    relay.close();
  }
};
