import {
  finalizeEvent,
  generateSecretKey,
  nip19,
  verifyEvent,
  type Event,
  type EventTemplate,
} from 'nostr-tools';
import {
  FEATURED_ARTICLE_KIND,
  FEATURED_NOTE_RELAYS,
} from '../../../../modules/core/shared/featured-nostr-notes.mts';
import { withE2eDb } from '../../support/db.mts';
import { annotateFeature, expect, test } from '../../support/fixtures.mts';
import {
  SEEDED_ADMIN,
  SEEDED_MEMBERS,
  signInViaApi,
} from '../../support/helpers.mts';

test('administrators can publish the Trustroots service profile', async ({
  page,
  request,
}, testInfo) => {
  annotateFeature(testInfo, 'admin.nostr', [
    'Administrators can publish the Trustroots service profile.',
  ]);
  await signInViaApi(page, request, SEEDED_ADMIN);
  const profilePath = '/api/admin/nostr/service-profile';
  await page.route(profilePath, route =>
    route.fulfill({ json: { id: 'a'.repeat(64) } }),
  );
  await page.goto('/admin/nostr');
  const published = page.waitForRequest(
    req =>
      new URL(req.url()).pathname === profilePath && req.method() === 'POST',
  );
  await page
    .getByRole('button', { name: 'Publish Trustroots profile' })
    .click();
  await published;
  await expect(page.getByText('Trustroots profile published.')).toBeVisible();
});

test('administrators can verify and refresh the Nostr service identity', async ({
  page,
  request,
}, testInfo) => {
  annotateFeature(testInfo, 'admin.nostr', [
    'Administrators can verify and refresh the Nostr service identity.',
  ]);
  await signInViaApi(page, request, SEEDED_ADMIN);
  const publicKey = 'ab'.repeat(32);
  let profile = 'missing';
  await page.route('/api/admin/nostr/service-profile', route => {
    if (route.request().method() === 'GET') {
      return route.fulfill({ json: { publicKey, profile } });
    }
    return route.fulfill({
      status: 502,
      json: { error_name: 'origin_bad_gateway', ray_id: 'sample-ray-id' },
    });
  });
  await page.route('**/.well-known/nostr.json?name=_', route =>
    route.fulfill({ json: { names: { _: publicKey } } }),
  );
  await page.goto('/admin/nostr');
  const service = page.getByRole('region', {
    name: 'Trustroots service identity',
  });
  await expect(service.getByText(publicKey)).toBeVisible();
  await expect(service.getByText('Matches the signing key')).toBeVisible();
  await expect(
    service.getByText('Matching profile missing from relay.trustroots.org'),
  ).toBeVisible();
  await service
    .getByRole('button', { name: 'Publish Trustroots profile' })
    .click();
  await expect(service.getByRole('alert')).toContainText(
    'Publication is unconfirmed',
  );
  await expect(service.getByRole('alert')).toContainText('sample-ray-id');
  profile = 'published';
  await service.getByRole('button', { name: 'Refresh status' }).click();
  await expect(
    service.getByText('Found on relay.trustroots.org'),
  ).toBeVisible();
});

test('administrators can feature and remove a published Nostr note', async ({
  page,
  request,
}, testInfo) => {
  annotateFeature(testInfo, 'admin.nostr', [
    'Administrators can feature and remove a published note on the homepage.',
    'Visitors can read featured notes and regular members cannot change them.',
    'An author-signed Nostr deletion request removes the note and prevents re-featuring.',
    'Administrators can publish a public note with a NIP-07 signer and feature it on the homepage.',
    'Administrators can insert a link and revise a published note at the same Nostr address.',
  ]);

  const author = generateSecretKey();
  const event = finalizeEvent(
    {
      kind: 1,
      created_at: 1780000000,
      content:
        'A fictional Trustroots announcement.\n<br> remains text.\n[Details](https://example.test/details)\n[Unsupported](javascript:ignored)',
      tags: [],
    },
    author,
  );
  const noteCode = nip19.noteEncode(event.id);
  const authorUsername = 'e2efeaturednoteauthor';
  const npub = nip19.npubEncode(event.pubkey);
  const adminUrl = '/api/admin/nostr/featured-notes';
  const heading = page.getByRole('heading', { name: 'Trustroots updates' });
  const article = page
    .getByRole('article')
    .filter({ hasText: 'A fictional Trustroots announcement.' });

  const deletionEvents: Event[] = [];
  const publishedNotes = new Map<string, Event>();
  const publicationRelays: string[] = [];
  await page.exposeFunction(
    'signFixtureNostrEvent',
    (template: EventTemplate) => finalizeEvent(template, author),
  );
  await page.addInitScript(pubkey => {
    const signer = window as typeof window & {
      signFixtureNostrEvent(
        event: EventTemplate,
      ): Promise<ReturnType<typeof finalizeEvent>>;
    };
    window.nostr = {
      getPublicKey: async () => pubkey,
      signEvent: event => signer.signFixtureNostrEvent(event),
    };
  }, event.pubkey);

  await page.routeWebSocket(
    url => FEATURED_NOTE_RELAYS.includes(url.origin),
    relay => {
      const relayOrigin = new URL(relay.url()).origin;
      relay.onMessage(message => {
        const [type, subscription, filter] = JSON.parse(String(message));
        if (type === 'EVENT') {
          const signed = subscription as Event;
          if (signed.kind === FEATURED_ARTICLE_KIND) {
            publicationRelays.push(relayOrigin);
            publishedNotes.set(signed.id, signed);
          }
          if (signed.kind === 5) deletionEvents.push(signed);
          relay.send(JSON.stringify(['OK', signed.id, true, 'accepted']));
          return;
        }
        if (type !== 'REQ') return;
        if (
          relayOrigin === 'wss://relay.nomadwiki.org' &&
          filter.ids?.includes(event.id)
        ) {
          relay.send(JSON.stringify(['EVENT', subscription, event]));
        }
        relay.send(JSON.stringify(['EOSE', subscription]));
      });
    },
  );

  try {
    await withE2eDb(db =>
      db.collection('users').insertOne({
        username: authorUsername,
        email: 'featured-note-author@example.test',
        public: true,
        roles: ['user'],
        nostrNpub: npub,
      }),
    );
    await signInViaApi(page, request, SEEDED_ADMIN);
    await page.goto('/admin/nostr');
    await expect(
      page.getByRole('heading', { name: 'Featured Nostr notes' }),
    ).toBeVisible();
    const input = page.getByLabel('Nostr note link or event ID');
    const feature = page.getByRole('button', {
      name: 'Feature note',
      exact: true,
    });
    for (const reference of [
      `https://njump.me/${noteCode}`,
      `nostr:${nip19.neventEncode({ id: event.id })}`,
    ]) {
      await input.fill(reference);
      await feature.click();
      await expect(page.getByRole('status')).toHaveText(
        'Note featured on the homepage.',
      );
    }
    await expect(article).toHaveCount(1);

    await page.goto('/');
    await expect(heading).toBeVisible();
    await expect(article).toContainText(`${authorUsername} · `);
    await expect(
      article.getByRole('link', { name: authorUsername }),
    ).toHaveCount(0);
    await expect(article).not.toContainText(npub);
    await expect(article).toContainText('<br> remains text.');
    await expect(
      article.getByRole('link', { name: 'Details' }),
    ).toHaveAttribute('href', 'https://example.test/details');
    await expect(article).toContainText('[Unsupported](javascript:ignored)');
    await expect(article.getByRole('link')).toHaveCount(1);

    await page.context().clearCookies();
    await page.reload();
    await expect(heading).toBeVisible();
    await expect(article).toBeVisible();
    await expect(article).toContainText(`${authorUsername} · `);

    await signInViaApi(page, request, SEEDED_MEMBERS[0]);
    const forbidden = await page.request.post(adminUrl, { data: { event } });
    expect(forbidden.status()).toBe(403);

    await signInViaApi(page, request, SEEDED_ADMIN);
    await page.goto('/admin/nostr');
    await article.getByRole('button', { name: 'Remove from homepage' }).click();
    await expect(page.getByRole('status')).toHaveText(
      'Note removed from the homepage.',
    );
    await page.goto('/');
    await expect(article).toHaveCount(0);
    await page.goto('/admin/nostr');
    await input.fill(noteCode);
    await feature.click();
    await article
      .getByRole('button', { name: 'Request Nostr deletion' })
      .click();
    const confirmation = page.getByRole('dialog', {
      name: 'Request Nostr deletion?',
    });
    await expect(confirmation).toContainText(FEATURED_NOTE_RELAYS.join(', '));
    await confirmation
      .getByRole('button', { name: 'Sign and request deletion' })
      .click();
    await expect(page.getByRole('status')).toHaveText(
      'Deletion request published and note removed from the homepage.',
    );
    expect(deletionEvents.length).toBeGreaterThan(0);
    for (const deletion of deletionEvents) {
      expect(verifyEvent(deletion)).toBe(true);
      expect(deletion).toMatchObject({
        kind: 5,
        pubkey: event.pubkey,
        tags: [
          ['e', event.id],
          ['k', '1'],
        ],
      });
    }

    await input.fill(noteCode);
    await feature.click();
    await expect(page.getByRole('alert')).toHaveText(
      'A deletion request was recorded for this note.',
    );
    expect(
      (await (await page.request.get('/api/nostr/featured-notes')).json()).map(
        (note: { id: string }) => note.id,
      ),
    ).not.toContain(event.id);

    const content =
      'A fictional update composed in Trustroots.\n[Get involved](https://example.test/volunteering)';
    await expect(
      page.getByText('Your NIP-07 browser signer', { exact: false }),
    ).toContainText('wss://relay.trustroots.org, wss://relay.nomadwiki.org');
    await page
      .getByLabel('Note text')
      .fill('A fictional update composed in Trustroots.\nGet involved');
    await page
      .getByLabel('Note text')
      .evaluate((element: HTMLTextAreaElement) => {
        element.setSelectionRange(
          element.value.lastIndexOf('Get involved'),
          element.value.length,
        );
      });
    await page.getByRole('button', { name: 'Insert link' }).click();
    const linkDialog = page.getByRole('dialog', { name: 'Insert link' });
    await expect(linkDialog.getByLabel('Link text')).toHaveValue(
      'Get involved',
    );
    await linkDialog
      .getByLabel('Web address')
      .fill('https://example.test/volunteering');
    await linkDialog
      .getByRole('button', { name: 'Insert', exact: true })
      .click();
    await expect(page.getByLabel('Note text')).toHaveValue(content);
    await page
      .getByRole('button', { name: 'Publish and feature note' })
      .click();
    await expect(page.getByRole('status')).toHaveText(
      'Note published to wss://relay.trustroots.org, wss://relay.nomadwiki.org and featured on the homepage.',
    );
    expect(publishedNotes.size).toBe(1);
    expect(publicationRelays.sort()).toEqual([
      'wss://relay.nomadwiki.org',
      'wss://relay.trustroots.org',
    ]);
    const [published] = publishedNotes.values();
    expect(verifyEvent(published)).toBe(true);
    expect(published).toMatchObject({
      kind: FEATURED_ARTICLE_KIND,
      pubkey: event.pubkey,
      content,
    });
    const publishedArticle = page
      .getByRole('article')
      .filter({ hasText: 'A fictional update composed in Trustroots.' });
    await publishedArticle.getByRole('button', { name: 'Edit note' }).click();
    await expect(page.getByLabel('Note text')).toHaveValue(content);
    const revised = content + '\nA fictional correction.';
    await page.getByLabel('Note text').fill(revised);
    await page.getByRole('button', { name: 'Publish revision' }).click();
    await expect(page.getByRole('status')).toContainText(
      'updated on the homepage.',
    );
    expect(publishedNotes.size).toBe(2);
    const [, revision] = publishedNotes.values();
    expect(verifyEvent(revision)).toBe(true);
    expect(revision).toMatchObject({
      kind: published.kind,
      pubkey: published.pubkey,
      tags: published.tags,
      content: revised,
    });
    expect(revision.created_at).toBeGreaterThan(published.created_at);
    await page.context().clearCookies();
    await page.goto('/');
    await expect(publishedArticle).toHaveCount(1);
    await expect(publishedArticle).toContainText('A fictional correction.');
    await expect(
      publishedArticle.getByRole('link', { name: 'Get involved' }),
    ).toHaveAttribute('href', 'https://example.test/volunteering');
  } finally {
    await withE2eDb(async db => {
      await db
        .collection<{ _id: string; revisionId?: string }>('featurednostrnotes')
        .deleteMany({
          $or: [
            { _id: event.id },
            { revisionId: { $in: [...publishedNotes.keys()] } },
          ],
        });
      await db
        .collection('users')
        .deleteOne({ username: authorUsername, nostrNpub: npub });
    });
  }
});

test('administrators can check and refresh circle and volunteer chat activity', async ({
  page,
  request,
}, testInfo) => {
  annotateFeature(testInfo, 'admin.nostr', [
    'Administrators can check activity in circle and volunteer chats.',
  ]);
  await signInViaApi(page, request, SEEDED_ADMIN);
  let count = 0;
  await page.route('/api/admin/nostr/chat-activity', route =>
    route.fulfill({
      json: [
        { room: 'hackers', activity: null },
        {
          room: 'volunteering',
          activity: { count, latest: count ? 1700000000 : null },
        },
      ],
    }),
  );
  await page.goto('/admin/nostr');
  const section = page.getByRole('region', { name: 'Chat activity' });
  await expect(section.getByRole('row', { name: /Hackers/ })).toContainText(
    'Unavailable',
  );
  const volunteers = section.getByRole('row', { name: /Volunteers/ });
  await expect(volunteers).toContainText('No messages');
  count = 1;
  await section.getByRole('button', { name: 'Refresh chat activity' }).click();
  await expect(volunteers.locator('time')).toHaveAttribute(
    'datetime',
    '2023-11-14T22:13:20.000Z',
  );
});
