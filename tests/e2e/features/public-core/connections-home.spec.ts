import {
  annotateFeature,
  captureSection,
  expect,
  test,
} from '../../support/fixtures.mts';
import {
  SEEDED_RELATIONSHIP_MEMBERS,
  signInViaApi,
} from '../../support/helpers.mts';

test('signed-in homepage lays out recent connections and opens hosting offers', async ({
  page,
  request,
}, testInfo) => {
  annotateFeature(testInfo, 'public.home', [
    'Signed-in members can find recent connections and hosting connections.',
  ]);
  await page.setViewportSize({ width: 1200, height: 900 });
  await signInViaApi(page, request, SEEDED_RELATIONSHIP_MEMBERS.alice);
  await page.route('**/api/tribes/discovery/connections', route =>
    route.fulfill({
      json: {
        recent: Array.from({ length: 9 }, (_, index) => ({
          _id: `recent-member-${index}`,
          username: `recentmember${index}`,
          displayName: `Recent Member ${index + 1}`,
          activity: index === 0 ? 'today' : 'week',
          ...(index === 0 && { tagline: 'Travelling by train and bicycle' }),
        })),
        hosts: [
          {
            _id: 'host-member-1',
            username: 'olderhost',
            displayName: 'Older Host',
            location: [52.52, 13.405],
          },
          {
            _id: 'host-member-2',
            username: 'newhost',
            displayName: 'Recent Host',
            location: [48.8566, 2.3522],
          },
        ],
      },
    }),
  );

  await page.goto('/');

  const recent = page.locator('.home-recent-members');
  const heading = recent.getByRole('heading');
  const cards = recent.getByRole('link');
  await expect(cards).toHaveCount(9);
  await expect(cards.first()).toContainText('Active today');
  await expect(cards.last()).toContainText('Recent Member 9');
  await expect
    .poll(() =>
      heading.evaluate(
        element =>
          element.getBoundingClientRect().top -
          document.getElementById('tr-header')!.getBoundingClientRect().bottom,
      ),
    )
    .toBeGreaterThan(0);
  const cardsPerRow = () =>
    cards.evaluateAll(elements => {
      const rows = new Map<number, number>();
      elements.forEach(element => {
        const top = element.getBoundingClientRect().top;
        rows.set(top, (rows.get(top) ?? 0) + 1);
      });
      return Array.from(rows.values());
    });
  await expect.poll(cardsPerRow).toEqual([3, 3, 3]);
  await cards.first().focus();
  await page.keyboard.press('Tab');
  await expect(cards.nth(1)).toBeFocused();

  const hostingMap = page.locator('.home-hosting-map');
  await expect(hostingMap).toBeVisible();
  const pins = hostingMap.locator('.maplibregl-marker button');
  await expect(pins).toHaveCount(2);
  await pins.first().click();
  const popup = hostingMap.locator('.maplibregl-popup-content');
  await expect(popup.getByText('Older Host', { exact: true })).toBeVisible();
  await captureSection(popup, 'homepage-hosting-member-popup');
  await hostingMap.getByRole('button', { name: 'Close popup' }).press('Enter');

  const firstHostingPin = hostingMap.getByRole('button', {
    name: 'Older Host',
  });
  await firstHostingPin.focus();
  await page.keyboard.press('Enter');
  const hostName = popup.getByText('Older Host', { exact: true });
  const offer = popup.getByRole('link', { name: 'View hosting offer' });
  await expect(hostName).toBeVisible();
  await expect(popup.getByText('@olderhost')).toBeVisible();
  await expect(popup.locator('.member-avatar-fallback')).toHaveText('OH');
  await expect(offer).toBeFocused();
  await expect(offer).toHaveAttribute(
    'href',
    '/profile/olderhost/accommodation',
  );
  const [nameBox, offerBox] = await Promise.all([
    hostName.boundingBox(),
    offer.boundingBox(),
  ]);
  expect(offerBox!.y).toBeGreaterThan(nameBox!.y + nameBox!.height);

  await page.setViewportSize({ width: 390, height: 844 });
  await expect.poll(cardsPerRow).toEqual(Array(9).fill(1));
});

test('signed-in homepage puts updates first and shows connections happy to meet', async ({
  page,
  request,
}, testInfo) => {
  annotateFeature(testInfo, 'public.home', [
    'Signed-in members see updates, the connections map and recent connections in that order.',
    'The connections map shows people who are happy to meet when they are not hosting.',
  ]);
  await signInViaApi(page, request, SEEDED_RELATIONSHIP_MEMBERS.alice);
  await page.route('**/api/nostr/featured-notes', route =>
    route.fulfill({
      json: [
        {
          id: 'cd'.repeat(32),
          npub: 'npub1example',
          content: 'A fictional community update.',
          publishedAt: '2026-11-01T12:00:00.000Z',
        },
      ],
    }),
  );
  await page.route('**/api/tribes/discovery/connections', route =>
    route.fulfill({
      json: {
        recent: [
          {
            _id: 'recent-member-1',
            username: 'recentmember',
            displayName: 'Recent Member',
            activity: 'today',
          },
        ],
        hosts: [],
        meetings: [
          {
            _id: 'meeting-member-1',
            username: 'meetingmember',
            displayName: 'Meeting Member',
            location: [48.8566, 2.3522],
          },
        ],
      },
    }),
  );

  await page.goto('/');
  await expect(
    page.locator('.home-member-feed').getByRole('heading', { level: 2 }),
  ).toHaveText([
    'Trustroots updates',
    'Connections on the map',
    'People you know who were active recently',
  ]);
  const updates = page.getByRole('region', { name: 'Trustroots updates' });
  const heading = updates.getByRole('heading');
  const post = updates.getByRole('article');
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 844 });
    const titleBox = (await heading.boundingBox())!;
    const postBox = (await post.boundingBox())!;
    if (width === 1280) {
      expect(postBox.x).toBeGreaterThanOrEqual(titleBox.x + titleBox.width);
    } else {
      expect(postBox.y).toBeGreaterThanOrEqual(titleBox.y + titleBox.height);
      expect(postBox.x + postBox.width).toBeLessThanOrEqual(width);
    }
  }
  await page.setViewportSize({ width: 1280, height: 844 });
  const map = page.getByRole('region', { name: 'Connections on the map' });
  await expect(map.getByRole('listitem')).toHaveText('Happy to meet');
  await map.getByRole('button', { name: 'Meeting Member' }).click();
  const popup = map.locator('.maplibregl-popup-content');
  await expect(popup.getByText('Happy to meet')).toBeVisible();
  await expect(
    popup.getByRole('link', { name: 'View meeting availability' }),
  ).toHaveAttribute('href', '/profile/meetingmember/accommodation');
});
