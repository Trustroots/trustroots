import dns from 'node:dns/promises';
import { addAbortListener } from 'node:events';
import https from 'node:https';
import type { IncomingMessage } from 'node:http';
import { isIP } from 'node:net';
import ipaddr from 'ipaddr.js';
import { z } from 'zod';

const verificationTimeoutMs = 4000;
const maxResponseBytes = 64 * 1024;
const maxVerifications = 8;
let pendingVerifications = 0;

const mastodonSoftware = z.object({
  software: z.object({ name: z.literal('mastodon') }),
});
const publicAccount = z.object({
  subject: z.string(),
  links: z.array(z.object({ rel: z.string(), href: z.string().optional() })),
});

function isPublicAddress(address: string) {
  const ip = ipaddr.parse(address);
  return (
    ip.range() === 'unicast' &&
    (ip instanceof ipaddr.IPv4 || ip.match(ipaddr.IPv6.parse('2000::'), 3))
  );
}

async function readJson(
  destination: URL,
  address: string,
  path: string,
  accept: string,
  signal: AbortSignal,
): Promise<unknown> {
  const response = await new Promise<IncomingMessage>((resolve, reject) => {
    https
      .get(
        {
          hostname: address,
          servername: destination.hostname,
          port: 443,
          path,
          headers: { Host: destination.host, Accept: accept },
          agent: false,
          rejectUnauthorized: true,
          signal,
        },
        resolve,
      )
      .on('error', reject);
  });
  try {
    if (response.statusCode !== 200) return undefined;

    const chunks: Buffer[] = [];
    let size = 0;
    for await (const chunk of response) {
      size += chunk.length;
      if (size > maxResponseBytes) return undefined;
      chunks.push(chunk);
    }
    return JSON.parse(Buffer.concat(chunks).toString('utf8')) as unknown;
  } finally {
    response.destroy();
  }
}

export async function verifyMastodonProfile(
  profileUrl: string,
): Promise<boolean> {
  const destination = new URL(profileUrl);
  const { hostname, pathname, origin } = destination;
  if (
    destination.port ||
    isIP(hostname) ||
    !hostname.includes('.') ||
    pendingVerifications >= maxVerifications
  ) {
    return false;
  }

  pendingVerifications++;
  const signal = AbortSignal.timeout(verificationTimeoutMs);
  try {
    const addresses = await Promise.race([
      dns.lookup(hostname, { all: true }),
      new Promise<never>((_resolve, reject) => {
        addAbortListener(signal, () => reject(signal.reason));
      }),
    ]);
    if (
      // Stryker disable next-line ConditionalExpression: an empty result also fails when destructuring the selected address
      addresses.length === 0 ||
      addresses.some(({ address }) => !isPublicAddress(address))
    ) {
      return false;
    }

    // Pin both requests to the checked address while retaining the hostname
    // for the TLS certificate and HTTP Host header. https.get sends one request.
    const { address } = addresses[0]!;
    const nodeInfo = await readJson(
      destination,
      address,
      '/nodeinfo/2.0',
      'application/json',
      signal,
    );
    mastodonSoftware.parse(nodeInfo);

    const username = pathname.endsWith('/')
      ? pathname.slice(2, -1)
      : pathname.slice(2);
    const query = new URLSearchParams({
      resource: 'acct:' + username + '@' + hostname,
    });
    const account = publicAccount.parse(
      await readJson(
        destination,
        address,
        '/.well-known/webfinger?' + query.toString(),
        'application/jrd+json',
        signal,
      ),
    );
    const profile = (origin + '/@' + username).toLowerCase();
    const [subjectName, subjectDomain, extra] = account.subject
      .toLowerCase()
      .split('@');
    return (
      subjectName === 'acct:' + username.toLowerCase() &&
      Boolean(subjectDomain) &&
      extra === undefined &&
      account.links.some(
        ({ rel, href }) =>
          rel === 'http://webfinger.net/rel/profile-page' &&
          href?.toLowerCase() === profile,
      )
    );
  } catch {
    return false;
  } finally {
    pendingVerifications--;
  }
}
