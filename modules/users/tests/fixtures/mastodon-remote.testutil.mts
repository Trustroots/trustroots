import type { LookupAddress, LookupAllOptions } from 'node:dns';
import dns from 'node:dns/promises';
import { EventEmitter } from 'node:events';
import type { IncomingMessage } from 'node:http';
import https, { type RequestOptions } from 'node:https';
import { Readable } from 'node:stream';
import { vi, type Mock } from 'vitest';

export type MastodonResponse = { status: number; body?: string } | Error;

export function stubMastodonRemote(...responses: MastodonResponse[]) {
  const lookup = vi.spyOn(dns, 'lookup') as unknown as Mock<
    (...args: [string, LookupAllOptions]) => Promise<LookupAddress[]>
  >;
  lookup.mockResolvedValue([{ address: '1.1.1.1', family: 4 }]);
  const get = vi.spyOn(https, 'get') as unknown as Mock<
    (
      ...args: [RequestOptions, (response: IncomingMessage) => void]
    ) => EventEmitter
  >;
  const incoming: IncomingMessage[] = [];
  get.mockImplementation((_options, deliver) => {
    const request = new EventEmitter();
    const response = responses.shift();
    queueMicrotask(() => {
      if (!response || response instanceof Error) {
        request.emit('error', response ?? new Error('Unexpected request'));
        return;
      }

      const message = Object.assign(
        Readable.from([Buffer.from(response.body ?? '')], {
          autoDestroy: false,
        }),
        { statusCode: response.status },
      ) as IncomingMessage;
      incoming.push(message);
      deliver(message);
    });
    return request;
  });
  return {
    lookup,
    get,
    incoming,
    mockRestore() {
      get.mockRestore();
      lookup.mockRestore();
    },
  };
}

export function mastodonProfileResponses(
  origin = 'https://social.example.org',
  username = 'fictional_member',
): MastodonResponse[] {
  return [
    { status: 200, body: JSON.stringify({ software: { name: 'mastodon' } }) },
    {
      status: 200,
      body: JSON.stringify({
        subject: 'acct:' + username + '@' + new URL(origin).hostname,
        links: [
          {
            rel: 'http://ostatus.org/schema/1.0/subscribe',
            template: '/authorize',
          },
          {
            rel: 'http://webfinger.net/rel/profile-page',
            href: origin + '/@' + username,
          },
        ],
      }),
    },
  ];
}
