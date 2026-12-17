import { generateSecretKey, getPublicKey, verifyEvent } from 'nostr-tools/pure';
import * as nip19 from 'nostr-tools/nip19';
import { expect, vi } from 'vitest';
import * as canonical from '../../../server/services/data-export-canonical.server.service.mts';
import * as service from '../../../server/services/data-export-signing.server.service.mts';

function loadService(nsec: string) {
  vi.stubEnv('TRUSTROOTS_NOSTR_SERVICE_NSEC', nsec);
  return service;
}

describe('Member data export signing', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  const secretKey = generateSecretKey();
  const nsec = nip19.nsecEncode(secretKey);
  const publicKey = getPublicKey(secretKey);
  const payload = canonical.buildSignedPayload({
    profile: { username: 'member' },
    contacts: [{ _id: 'contact-1' }],
    hostingOffers: [],
  });
  const sign = (options?: Parameters<typeof service.signPayload>[1]) =>
    loadService(nsec).signPayload(payload, options)!;
  const tagsOf = (event: { tags: string[][] }) =>
    new Map(event.tags as [string, string][]);

  it('returns no signature when no signing key is configured', () => {
    expect(
      loadService('').signPayload(payload, { username: 'member' }) === null,
    ).toBe(true);
  });

  it('returns no signature when the configured key cannot be decoded', () => {
    expect(
      loadService('not-an-nsec').signPayload(payload, {
        username: 'member',
      }) === null,
    ).toBe(true);
  });

  it('returns no signature when the configured key is not an nsec', () => {
    const npub = nip19.npubEncode(publicKey);

    expect(
      loadService(npub).signPayload(payload, { username: 'member' }) === null,
    ).toBe(true);
  });

  it('returns no signature when the decoded key is not a usable secp256k1 secret', () => {
    expect(
      loadService(nip19.nsecEncode(new Uint8Array(32))).signPayload(payload, {
        username: 'member',
      }) === null,
    ).toBe(true);
  });

  it('signs the payload digests with a valid Nostr event', () => {
    const signature = sign({ username: 'member' });

    expect(signature.alg).toBe(canonical.SIGNATURE_ALGORITHM);
    expect(signature.signed).toEqual([
      'format',
      'version',
      'profile',
      'contacts',
      'hostingOffers',
      'circles',
      'messages',
      'experiences',
    ]);
    expect(signature.sections).toEqual(
      canonical.digestPayload(payload).sections,
    );
    expect(signature.root).toBe(canonical.digestPayload(payload).root);
    expect(signature.event.pubkey).toBe(publicKey);
    expect(signature.event.kind).toBe(30410);
    expect(verifyEvent(signature.event)).toBe(true);
  });

  it('tags the event with the root digest, media type, and member', () => {
    const { event, root } = sign({ username: 'member' });
    const tags = tagsOf(event);

    expect(tags.get('x')!).toBe(root);
    expect(tags.get('m')!).toBe('application/json');
    expect(tags.get('d')!).toBe('member');
    expect(tags.get('alt')!).toBe('Trustroots member data export attestation');
    expect(event.content).toBe('');
  });

  it('uses the same service key precedence as NIP-05', () => {
    const legacy = generateSecretKey();
    vi.stubEnv('TRUSTROOTS_NOSTR_EXPORT_NSEC', nip19.nsecEncode(legacy));
    expect(sign().event.pubkey).toBe(publicKey);
    vi.stubEnv('TRUSTROOTS_NOSTR_SERVICE_NSEC', undefined);
    expect(service.signPayload(payload)!.event.pubkey).toBe(
      getPublicKey(legacy),
    );
    vi.stubEnv('TRUSTROOTS_NOSTR_SERVICE_NSEC', 'invalid');
    expect(service.signPayload(payload) === null).toBe(true);
  });

  it('attests the same root for repeated exports of unchanged data', () => {
    expect(sign({ username: 'member' }).root).toBe(
      sign({ username: 'member' }).root,
    );
  });

  it('signs without options, leaving the member tag empty', () => {
    const { event } = sign();
    const tags = tagsOf(event);

    expect(tags.get('d')!).toBe('');
  });

  it('stamps the signing time in seconds', () => {
    const { event } = sign({
      username: 'member',
      now: new Date('2026-09-05T12:00:00.000Z'),
    });

    expect(event.created_at).toBe(1788609600);
  });
});
