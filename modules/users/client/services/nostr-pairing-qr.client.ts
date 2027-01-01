/** Render locally because the pairing URI contains the signer's connection secret. */
export async function renderPairingQr(uri: string) {
  const { encodeQR } = await import('qr');
  const svg = encodeQR(uri, 'svg', { border: 4, ecc: 'medium' });
  // Put the opaque background immediately inside the opening SVG tag.
  const contentStart = svg.indexOf('>') + 1;
  const background = '<rect width="100%" height="100%" fill="white"/>';
  const image =
    svg.slice(0, contentStart) + background + svg.slice(contentStart);
  return `data:image/svg+xml;base64,${btoa(image)}`;
}
