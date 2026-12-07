import assert from 'node:assert/strict';
import sinon from 'sinon';
import {
  mastodonProfileResponses,
  stubMastodonRemote,
  type MastodonResponse,
} from '../../fixtures/mastodon-remote.testutil.mts';
import { verifyMastodonProfile } from '../../../server/services/mastodon-profile.server.service.mts';

const url = 'https://social.example.org/@fictional_member';

describe('Mastodon verification', () => {
  let remote: ReturnType<typeof stubMastodonRemote>;

  afterEach(() => {
    remote.restore();
    sinon.restore();
  });

  it('pins both read-only requests to the checked public address with the original TLS name', async () => {
    remote = stubMastodonRemote(...mastodonProfileResponses());
    remote.lookup.resolves([{ address: '2606:4700:4700::1111', family: 6 }]);

    assert.equal(await verifyMastodonProfile(url.toUpperCase() + '/'), true);
    sinon.assert.calledOnceWithExactly(remote.lookup, 'social.example.org', {
      all: true,
    });
    sinon.assert.calledTwice(remote.get);
    for (const [path, accept] of [
      ['/nodeinfo/2.0', 'application/json'],
      [
        '/.well-known/webfinger?resource=acct%3AFICTIONAL_MEMBER%40social.example.org',
        'application/jrd+json',
      ],
    ] as const) {
      sinon.assert.calledWithMatch(remote.get, {
        hostname: '2606:4700:4700::1111',
        servername: 'social.example.org',
        port: 443,
        path,
        headers: { Host: 'social.example.org', Accept: accept },
        agent: false,
        rejectUnauthorized: true,
        signal: sinon.match.instanceOf(AbortSignal),
      });
    }
  });

  it('never sends requests to a literal address, a local hostname or an alternate port', async () => {
    remote = stubMastodonRemote();
    for (const origin of [
      'https://127.0.0.1',
      'https://localhost',
      'https://[::1]',
      'https://social.example.org:8443',
    ]) {
      assert.equal(
        await verifyMastodonProfile(origin + '/@fictional_member'),
        false,
      );
    }
    sinon.assert.notCalled(remote.lookup);
    sinon.assert.notCalled(remote.get);
  });

  it('accepts a JSON response at the byte limit', async () => {
    const [instance, accountResponse] = mastodonProfileResponses();
    remote = stubMastodonRemote(
      {
        status: 200,
        body: (instance as { body: string }).body.padEnd(64 * 1024, ' '),
      },
      accountResponse!,
    );
    assert.equal(await verifyMastodonProfile(url), true);
  });

  it('rejects empty or mixed DNS answers with a non-public address', async () => {
    remote = stubMastodonRemote();
    remote.lookup.resolves([]);
    assert.equal(await verifyMastodonProfile(url), false);
    for (const [address, family] of [
      ['10.0.0.1', 4],
      ['169.254.1.1', 4],
      ['::ffff:127.0.0.1', 6],
      ['fc00::1', 6],
      ['4000::1', 6],
    ] as const) {
      remote.lookup.resolves([
        { address: '1.1.1.1', family: 4 },
        { address, family },
      ]);
      assert.equal(await verifyMastodonProfile(url), false);
    }
    sinon.assert.notCalled(remote.get);
  });

  it('rejects a redirect or oversized response even if its JSON describes Mastodon', async () => {
    const [instance, accountResponse] = mastodonProfileResponses();
    const instanceBody = (instance as { body: string }).body;
    remote = stubMastodonRemote(
      { status: 302, body: instanceBody },
      { status: 200, body: instanceBody.padEnd(64 * 1024 + 1, ' ') },
      accountResponse!,
    );

    assert.equal(await verifyMastodonProfile(url), false);
    assert.equal(await verifyMastodonProfile(url), false);
    sinon.assert.calledTwice(remote.get);
    assert.deepEqual(
      remote.incoming.map(response => response.destroyed),
      [true, true],
    );
  });

  function webfingerResponse(
    subject: string,
    links: object[],
  ): MastodonResponse[] {
    return [
      mastodonProfileResponses()[0]!,
      { status: 200, body: JSON.stringify({ subject, links }) },
    ];
  }

  const account = 'acct:fictional_member@social.example.org';
  const profileLink = {
    rel: 'http://webfinger.net/rel/profile-page',
    href: url,
  };
  it('skips an incomplete WebFinger link before a matching profile link', async () => {
    remote = stubMastodonRemote(
      ...webfingerResponse(account, [{ rel: profileLink.rel }, profileLink]),
    );
    assert.equal(await verifyMastodonProfile(url), true);
  });

  const failureCases: [string, MastodonResponse[]][] = [
    [
      'different instance software',
      [{ status: 200, body: '{"software":{"name":"other"}}' }],
    ],
    ['malformed JSON', [{ status: 200, body: '{' }]],
    ['failed HTTPS request', [new Error('Connection closed')]],
    ['missing account', [mastodonProfileResponses()[0]!, { status: 404 }]],
    [
      'wrong username',
      webfingerResponse('acct:other_member@social.example.org', [profileLink]),
    ],
    [
      'malformed subject',
      webfingerResponse('acct:fictional_member@', [profileLink]),
    ],
    [
      'extra account delimiter',
      webfingerResponse(account + '@other.example.org', [profileLink]),
    ],
    [
      'unexpected profile URL',
      webfingerResponse(account, [
        { ...profileLink, href: 'https://other.example.org/@fictional_member' },
      ]),
    ],
    [
      'missing profile URL',
      webfingerResponse(account, [
        { rel: profileLink.rel },
        { rel: 'self', href: url },
      ]),
    ],
  ];
  for (const [label, responses] of failureCases) {
    it('rejects ' + label, async () => {
      remote = stubMastodonRemote(...responses);
      assert.equal(await verifyMastodonProfile(url), false);
      assert.equal(remote.get.callCount, responses.length);
    });
  }

  it('bounds simultaneous DNS lookups and releases their slots on timeout', async () => {
    remote = stubMastodonRemote();
    remote.lookup.returns(new Promise(() => {}));
    const deadline = new AbortController();
    const timeout = sinon.stub(AbortSignal, 'timeout').returns(deadline.signal);
    const pending = Array.from({ length: 8 }, () => verifyMastodonProfile(url));

    const excess = verifyMastodonProfile(url);
    assert.equal(remote.lookup.callCount, 8);
    assert.equal(await excess, false);
    sinon.assert.alwaysCalledWithExactly(timeout, 4000);
    deadline.abort();
    assert.deepEqual(await Promise.all(pending), Array(8).fill(false));
    sinon.assert.notCalled(remote.get);

    remote.lookup.rejects(new Error('DNS unavailable'));
    assert.equal(await verifyMastodonProfile(url), false);
    assert.equal(remote.lookup.callCount, 9);
  });
});
