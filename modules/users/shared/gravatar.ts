const dnsName = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i;
const reservedSuffix =
  /\.(?:localhost|local|internal|lan|test|invalid|example|arpa|onion)$/i;

// Gravatar fetches the image itself. The operator must verify that a
// configured DNS name serves the public images over HTTPS.
export function publicGravatarHost(host?: string): string {
  if (
    typeof host !== 'string' ||
    host.length > 253 ||
    !dnsName.test(host) ||
    reservedSuffix.test(host)
  ) {
    return 'trustroots.org';
  }
  return host;
}

export function gravatarUrl(
  emailHash: string | undefined,
  size: number,
  imagePath: string,
  fallbackHost?: string,
): string | undefined {
  if (!emailHash) return undefined;
  const image = `https://${publicGravatarHost(fallbackHost)}${imagePath}`;
  const fallback = encodeURIComponent(image);
  return `https://gravatar.com/avatar/${emailHash}?s=${size}&d=${fallback}`;
}
