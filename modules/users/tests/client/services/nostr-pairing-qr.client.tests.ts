import { createNostrConnectURI } from 'nostr-tools/nip46';
import { decodeQR } from 'qr/decode.js';
import sharp from 'sharp';
import { renderPairingQr } from '../../../client/services/nostr-pairing-qr.client';

it('encodes a scannable pairing URI with an opaque quiet zone at display size', async () => {
  const uri = createNostrConnectURI({
    clientPubkey: 'ab'.repeat(32),
    relays: ['wss://relay.example.test'],
    secret: 'cd'.repeat(32),
    perms: ['get_public_key', 'sign_event:27235'],
    name: 'Trustroots profile editor',
    url: 'https://example.test',
  });
  const image = await renderPairingQr(uri);
  const svg = Buffer.from(image.split(',')[1], 'base64');
  const pixels = await sharp(svg)
    .resize(240, 240)
    .ensureAlpha()
    .raw()
    .toBuffer();
  const data = Uint8Array.from(pixels);
  expect(decodeQR({ data, width: 240, height: 240 })).toBe(uri);
  // This payload has 77 modules including the border, so four modules occupy 12 pixels.
  expect(data.subarray(0, 12 * 240 * 4).every(byte => byte === 255)).toBe(true);
});
