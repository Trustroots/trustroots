import {
  annotateFeature,
  captureSection,
  test,
  expect,
} from '../../support/fixtures.mts';
import { updateUserByUsername } from '../../support/db.mts';
import {
  createUser,
  registerViaApi,
  SEEDED_MEMBERS,
  signInViaApi,
} from '../../support/helpers.mts';

declare global {
  interface Window {
    fixtureMarkupExecuted?: boolean;
  }
}

for (const viewport of [
  { width: 1280, height: 900 },
  { width: 1024, height: 400 },
  { width: 390, height: 844 },
]) {
  test(`enlarged profile photo fits its modal at ${viewport.width}×${viewport.height}`, async ({
    page,
    request,
  }) => {
    await signInViaApi(page, request, SEEDED_MEMBERS[0]);
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto(`/profile/${SEEDED_MEMBERS[1].username}`);
    if (viewport.width === 1280) {
      await captureSection(
        page
          .locator(".profile-view :is(.row, [class~='tw:grid-row']):visible")
          .filter({ has: page.locator('.profile-name') })
          .last(),
        'member-profile-heading-desktop',
      );
    }
    await page.locator('.profile-overview .avatar').click();

    // The dialog box itself carries the class.
    const modal = page.locator('.modal-avatar');
    const photo = modal.locator('.avatar');
    await expect(photo).toBeVisible();
    // The desktop modal must also fit if the window becomes narrow while open.
    await page.setViewportSize(viewport);
    await expect(async () => {
      const content = await modal.boundingBox();
      const image = await photo.boundingBox();
      expect(content).not.toBeNull();
      expect(image).not.toBeNull();
      expect(image!.x).toBeGreaterThanOrEqual(content!.x);
      expect(image!.y).toBeGreaterThanOrEqual(content!.y);
      expect(image!.x + image!.width).toBeLessThanOrEqual(
        content!.x + content!.width,
      );
      expect(image!.y + image!.height).toBeLessThanOrEqual(
        content!.y + content!.height,
      );
      expect(content!.y).toBeGreaterThanOrEqual(0);
      expect(content!.y + content!.height).toBeLessThanOrEqual(viewport.height);
      expect(
        Math.abs(content!.x + content!.width / 2 - viewport.width / 2),
      ).toBeLessThanOrEqual(1);
      expect(Math.abs(image!.width - image!.height)).toBeLessThanOrEqual(1);
    }).toPass();

    await photo.click();
    await expect(modal).toBeHidden();
  });
}

test('profile shows how long ago the member registered', async ({
  page,
  request,
}, testInfo) => {
  annotateFeature(testInfo, 'profile.view-about', [
    'The profile shows relative membership age and retains the exact date.',
  ]);

  const created = '2023-11-20T12:00:00.000Z';
  await signInViaApi(page, request, SEEDED_MEMBERS[0]);
  await page.clock.setFixedTime(new Date('2026-11-20T12:00:00.000Z'));
  const member = SEEDED_MEMBERS[1];
  await page.route(`**/api/users/${member.username}`, async route => {
    const response = await route.fetch();
    const profile = await response.json();
    await route.fulfill({ response, json: { ...profile, created } });
  });

  await page.goto(`/profile/${member.username}`);
  const membership = page.locator('time', {
    hasText: /^(?:Registered .+ ago|Member since .+)$/,
  });
  await captureSection(membership, 'profile-membership-age-desktop');

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`/profile/${member.username}/overview`);
  await captureSection(membership, 'profile-membership-age-mobile');
  await expect(membership).toHaveText('Registered 3 years ago');
  await expect(membership).toHaveAttribute('datetime', created);
});

test('long profile descriptions retain supported formatting on initial view', async ({
  page,
  request,
}, testInfo) => {
  annotateFeature(testInfo, 'profile.view-about', [
    'Own profile about tab loads.',
  ]);
  const member = SEEDED_MEMBERS[0];
  await signInViaApi(page, request, member);
  const content =
    '<p onclick="window.fixtureMarkupExecuted=true"><b>Fictional formatted description</b><img src="/missing-fixture-image" onerror="window.fixtureMarkupExecuted=true">' +
    ' Fictional filler.'.repeat(130) +
    '</p><p>Another profile paragraph.</p><a href="javascript:window.fixtureMarkupExecuted=true">Link label</a>';
  await page.route(`**/api/users/${member.username}`, async route => {
    const response = await route.fetch();
    await route.fulfill({
      response,
      json: { ...(await response.json()), description: content },
    });
  });
  await page.goto(`/profile/${member.username}`);
  const description = page.locator('#profile-description');
  await expect(
    description.locator('p > b', {
      hasText: 'Fictional formatted description',
    }),
  ).toBeVisible();
  await expect(
    description.locator('p', { hasText: 'Another profile paragraph.' }),
  ).toBeVisible();
  await expect(page.getByRole('button', { name: 'Read more…' })).toHaveCount(0);
  await expect(
    page.locator(
      '#tr-react-root [onclick], #tr-react-root img[src="/missing-fixture-image"], #tr-react-root a[href^="javascript:"]',
    ),
  ).toHaveCount(0);
  expect(await page.evaluate(() => window.fixtureMarkupExecuted === true)).toBe(
    false,
  );
});

for (const status of ['yes', 'no'] as const) {
  test(`long accommodation descriptions are shown in full for hosting status ${status}`, async ({
    page,
    request,
  }) => {
    const member = SEEDED_MEMBERS[1];
    await signInViaApi(page, request, SEEDED_MEMBERS[0]);
    const description =
      `<p>${'Fictional accommodation details. '.repeat(80)}</p>` +
      '<p><strong>Last accommodation paragraph.</strong></p>';
    await page.route('**/api/offers-by/**', route =>
      route.fulfill({
        json: [
          {
            type: 'host',
            status,
            ...(status === 'yes'
              ? { description }
              : { noOfferDescription: description }),
          },
        ],
      }),
    );

    await page.goto(`/profile/${member.username}/accommodation`);
    const accommodation = page.locator('.offer-view');
    await expect(
      accommodation.locator('p', {
        hasText: 'Fictional accommodation details.',
      }),
    ).toBeVisible();
    await expect(
      accommodation.locator('p > strong', {
        hasText: 'Last accommodation paragraph.',
      }),
    ).toBeVisible();
    await expect(
      accommodation.getByRole('button', { name: 'Read more…' }),
    ).toHaveCount(0);
  });
}

test('profile viewing tabs load through the React shell', async ({
  page,
  request,
}, testInfo) => {
  annotateFeature(testInfo, 'profile.view-about', [
    'Own profile about tab loads.',
  ]);
  annotateFeature(testInfo, 'profile.view-contacts', [
    'Own contacts tab can show empty state.',
  ]);

  const member = SEEDED_MEMBERS[0];
  await signInViaApi(page, request, member);

  for (const suffix of ['', '/contacts', '/experiences']) {
    await page.goto(`/profile/${member.username}${suffix}`);
    await expect(page.locator('#tr-react-root')).toBeVisible();
    await expect(page.locator('.profile-view')).toBeVisible();
  }
});

test('switching profile tabs keeps the loaded profile visible', async ({
  page,
  request,
}, testInfo) => {
  annotateFeature(testInfo, 'profile.view-about', [
    'Switching profile tabs keeps the loaded profile visible.',
  ]);
  const member = SEEDED_MEMBERS[0];
  await signInViaApi(page, request, member);
  await page.goto(`/profile/${member.username}`);
  await expect(page.locator('.profile-tabs')).toBeVisible();

  let profileRequests = 0;
  page.on('request', outgoing => {
    if (outgoing.url().includes(`/api/users/${member.username}`)) {
      profileRequests += 1;
    }
  });

  const links = page.locator('.profile-tabs');
  const contacts = links.getByRole('link', { name: /contacts/i });
  await expect(contacts).toBeVisible();
  await contacts.click();
  await expect(page).toHaveURL(`/profile/${member.username}/contacts`);
  await expect(page.locator('.profile-tabs')).toBeVisible();
  const hosting = links.getByRole('link', { name: 'Hosting', exact: true });
  await hosting.click();
  await expect(page).toHaveURL(`/profile/${member.username}/accommodation`);
  await expect(hosting).toHaveAttribute('aria-current', 'location');
  await expect(page.locator('#profile-section-contacts')).toHaveCount(1);
  await expect(page.locator('#profile-section-about')).toHaveCount(1);
  await captureSection(
    page.locator('.profile-tabs'),
    'desktop-profile-hosting-tabs',
  );
  await links.getByRole('link', { name: /about/i }).click();
  await expect(page).toHaveURL(`/profile/${member.username}`);
  await expect(page.locator('.profile-tabs')).toBeVisible();
  expect(profileRequests).toBe(0);
});

for (const width of [768, 1280]) {
  test(`desktop section links follow scrolling at ${width}px`, async ({
    page,
    request,
  }, testInfo) => {
    annotateFeature(testInfo, 'profile.view-about', [
      'Switching profile tabs keeps the loaded profile visible.',
    ]);
    await page.setViewportSize({ width, height: 800 });
    const member = SEEDED_MEMBERS[0];
    await signInViaApi(page, request, member);
    const prefix = `/profile/${member.username}`;
    await page.goto(prefix);
    const links = page.locator('.profile-tabs');
    const about = links.getByRole('link', { name: 'About' });
    const experiences = links.getByRole('link', { name: /experiences/i });
    const last = page.locator('#profile-section-experiences');
    await captureSection(links, `desktop-sections-at-top-${width}`);
    const status = page
      .locator('.profile-view a[href$="/accommodation"]')
      .filter({ hasText: /can host|able to host|cannot host/i });
    await expect(status).toBeVisible();
    const historyLength = await page.evaluate(() => window.history.length);
    await status.click();
    await expect(page).toHaveURL(`${prefix}/accommodation`);
    await expect(page.locator('.offer-view')).toHaveCount(1);
    await experiences.click();
    await expect(page).toHaveURL(`${prefix}/experiences`);
    await expect(experiences).toHaveAttribute('aria-current', 'location');
    await expect(last).toBeInViewport();
    await expect(links).toBeInViewport();
    await expect(async () => {
      const row = await links.boundingBox();
      const section = await last.boundingBox();
      const header = await page.locator('#tr-header').boundingBox();
      expect(row!.y).toBeCloseTo(header!.y + header!.height, 0);
      expect(section!.y).toBeGreaterThanOrEqual(row!.y + row!.height);
    }).toPass();
    await captureSection(links, `desktop-sections-sticky-${width}`);
    await page.mouse.move(20, 200);
    await page.mouse.wheel(0, -10000);
    await expect(about).toHaveAttribute('aria-current', 'location');
    await expect(page).toHaveURL(`${prefix}/experiences`);
    await experiences.press('Enter');
    await expect(last).toBeInViewport();
    const currentLength = await page.evaluate(() => window.history.length);
    expect(currentLength).toBe(historyLength);
    await page.reload();
    await expect(last).toBeInViewport();
    await page.setViewportSize({ width: 767, height: 800 });
    await expect(last).toHaveCount(0);
    await expect(page.locator('.profile-view-navbar-mobile')).toBeVisible();
  });
}

test('mobile profile navigation stays compact and readable', async ({
  page,
  request,
}) => {
  const member = SEEDED_MEMBERS[0];
  await page.setViewportSize({ width: 390, height: 844 });
  await signInViaApi(page, request, member);
  await page.goto(`/profile/${member.username}/overview`);

  await expect(
    page.locator(
      `#profile-section-overview a[href="/profile/${member.username}/experiences"]`,
    ),
  ).toBeVisible();
  const bottomNavigation = page.locator('.profile-view-navbar-mobile');
  await expect(bottomNavigation).toBeVisible();
  const tabs = bottomNavigation.getByRole('tab');
  await expect(tabs).toHaveCount(4);
  const tabBounds = await tabs.evaluateAll(links =>
    links.map(link => {
      const { x, y, width, height, right } = link.getBoundingClientRect();
      return { x, y, width, height, right };
    }),
  );
  expect(Math.max(...tabBounds.map(bounds => bounds.y))).toBeLessThanOrEqual(
    Math.min(...tabBounds.map(bounds => bounds.y)) + 1,
  );
  const bottomBounds = await bottomNavigation.boundingBox();
  expect(bottomBounds!.height).toBeLessThanOrEqual(60);
  for (const tab of await tabs.all()) {
    await expect(tab).toHaveCSS('color', 'rgb(255, 255, 255)');
  }

  const headerLinks = page.locator(
    '#tr-header .nav-header-primary > li:visible > a',
  );
  await expect(headerLinks).toHaveCount(4);
  const headerBounds = await headerLinks.evaluateAll(links =>
    links.map(link => {
      const { x, y, width, height, right } = link.getBoundingClientRect();
      return { x, y, width, height, right };
    }),
  );
  const widths = headerBounds.map(bounds => bounds.width);
  expect(Math.max(...widths) - Math.min(...widths)).toBeLessThan(2);
  expect(headerBounds[0]!.x).toBeLessThan(40);
  expect(headerBounds[3]!.right).toBeGreaterThan(350);
  for (const link of await headerLinks.all()) {
    const linkBounds = await link.boundingBox();
    const iconBounds = await link.locator('.icon').boundingBox();
    expect(
      Math.abs(
        iconBounds!.x +
          iconBounds!.width / 2 -
          (linkBounds!.x + linkBounds!.width / 2),
      ),
    ).toBeLessThan(2);
  }

  const otherMember = SEEDED_MEMBERS[1];
  await page.goto(`/profile/${otherMember.username}/overview`);
  const profileActions = page.locator('.navbar-fixed-top-below');
  const actionLinks = profileActions.getByRole('link');
  await expect(actionLinks).toHaveCount(3);
  const actionBounds = await actionLinks.evaluateAll(links =>
    links.map(link => {
      const { x, y, width, height, right } = link.getBoundingClientRect();
      return { x, y, width, height, right };
    }),
  );
  expect(Math.max(...actionBounds.map(bounds => bounds.y))).toBeLessThanOrEqual(
    Math.min(...actionBounds.map(bounds => bounds.y)) + 1,
  );
  const actionsBar = await profileActions.boundingBox();
  expect(actionsBar!.height).toBeLessThanOrEqual(60);
  await expect(
    page.locator(
      `#profile-section-overview a[href="/profile/${otherMember.username}/experiences"]`,
    ),
  ).toBeVisible();
  await page.setViewportSize({ width: 1024, height: 768 });
  await expect(page).toHaveURL(`/profile/${otherMember.username}`);
  await expect(page.locator('.profile-tabs')).toBeVisible();
});

test('profile descriptions link matching circle hashtags', async ({
  page,
  request,
}) => {
  const member = SEEDED_MEMBERS[0];
  await signInViaApi(page, request, member);
  await page.route(`**/api/users/${member.username}`, async route => {
    const response = await route.fetch();
    await route.fulfill({
      response,
      json: {
        ...(await response.json()),
        description:
          '<p>#cyclists #hitchhikers and <b>#musicians</b> very welcome. #fictional-circle</p>',
      },
    });
  });

  await page.goto(`/profile/${member.username}`);
  const about = page
    .locator('header.panel-heading')
    .filter({ hasText: /^About me$/ })
    .locator('..')
    .locator('.panel-body');
  await expect(about.getByRole('link')).toHaveCount(3);
  for (const slug of ['cyclists', 'hitchhikers', 'musicians']) {
    await expect(about.getByRole('link', { name: `#${slug}` })).toHaveAttribute(
      'href',
      `/circles/${slug}`,
    );
  }
  await expect(about.getByText(/#fictional-circle/)).toBeVisible();
  await about.getByRole('link', { name: '#musicians' }).click();
  await expect(page).toHaveURL(/\/circles\/musicians$/);
  await expect(page.getByRole('heading', { name: 'Musicians' })).toBeVisible();
});

test('profile descriptions disable links while dedicated network exceptions remain clickable', async ({
  page,
  request,
}, testInfo) => {
  annotateFeature(testInfo, 'profile.view-about', [
    'Profile descriptions display link labels without clickable destinations.',
  ]);
  const member = SEEDED_MEMBERS[0];
  await signInViaApi(page, request, member);
  await page.route(`**/api/users/${member.username}`, async route => {
    const response = await route.fetch();
    const profile = await response.json();
    await route.fulfill({
      response,
      json: {
        ...profile,
        description:
          '<p><a href="https://example.org/"><b>Fictional external notes</b></a> <a href="/safety">Fictional internal notes</a></p>',
        extSitesCouchers: 'fictional-member',
        extSitesBW: 'fictional-member',
        extSitesCS: 'fictional-member',
        extSitesWS: '00000000-0000-4000-8000-000000000001',
      },
    });
  });
  await page.goto(`/profile/${member.username}`);
  await expect(
    page.getByText('Fictional external notes', { exact: true }),
  ).toBeVisible();
  await expect(page.getByText('Fictional internal notes')).toBeVisible();
  await expect(
    page.getByRole('link', { name: /Fictional .* notes/ }),
  ).toHaveCount(0);
  for (const [name, href] of [
    [
      'Couchers.org: fictional-member',
      'https://couchers.org/user/fictional-member',
    ],
    [
      'BeWelcome: fictional-member',
      'https://www.bewelcome.org/members/fictional-member',
    ],
    [
      'Warmshowers',
      'https://app.warmshowers.org/profiles/00000000-0000-4000-8000-000000000001',
    ],
  ]) {
    const link = page.getByRole('link', { name, exact: true });
    await expect(link).toHaveAttribute('href', href);
    await expect(link).toHaveAttribute('target', '_blank');
    await expect(link).toHaveAttribute('rel', 'noopener noreferrer');
  }
  await expect(
    page.getByText('Couchsurfing: fictional-member', { exact: true }),
  ).toBeVisible();
  for (const [label, network] of [
    ['Couchsurfing: fictional-member', 'Couchsurfing'],
    ['Couchers.org: fictional-member', 'Couchers.org'],
    ['BeWelcome: fictional-member', 'BeWelcome'],
    ['Warmshowers', 'Warmshowers'],
  ]) {
    await expect(page.getByTitle(network, { exact: true })).toHaveText(label);
  }
  await expect(
    page.getByRole('link', {
      name: 'Couchsurfing: fictional-member',
      exact: true,
    }),
  ).toHaveCount(0);
  await expect(
    page.getByRole('button', {
      name: 'Couchsurfing: fictional-member',
      exact: true,
    }),
  ).toHaveCount(0);
});

test('a saved Couchsurfing handle unlocks profile and editor links with a warning', async ({
  context,
  page,
  request,
}, testInfo) => {
  annotateFeature(testInfo, 'profile.edit-networks', [
    'Networks edit form is reachable.',
  ]);
  const viewer = createUser();
  await registerViaApi(request, viewer);
  await updateUserByUsername(viewer.username, { $set: { public: true } });
  await signInViaApi(page, request, viewer);

  const otherMember = SEEDED_MEMBERS[1];
  const profilePath = `/profile/${otherMember.username}`;
  const viewerHandle = 'fictional-viewer';
  const otherHandle = 'fictional-host';
  const couchsurfingBase = 'https://www.couchsurfing.com/people/';
  await context.route(`${couchsurfingBase}**`, route =>
    route.fulfill({ contentType: 'text/plain', body: 'Test profile' }),
  );
  await page.route(`**/api/users/${otherMember.username}`, async route => {
    const response = await route.fetch();
    const profile = await response.json();
    await route.fulfill({
      response,
      json: { ...profile, extSitesCS: otherHandle },
    });
  });

  const profileAction = page.getByRole('button', {
    name: `Couchsurfing: ${otherHandle}`,
  });
  await page.goto(profilePath);
  await expect(page.getByText(`Couchsurfing: ${otherHandle}`)).toBeVisible();
  await expect(profileAction).toHaveCount(0);

  await page.goto('/profile/edit/networks');
  await page.getByLabel('couchsurfing.com/people/').fill(viewerHandle);
  const testAction = page.getByRole('button', { name: 'Test', exact: true });
  await expect(testAction).toHaveCount(0);
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByRole('status')).toHaveText(
    'Hospitality networks updated.',
  );
  await expect(testAction).toBeVisible();

  for (const { action, expectedHandle, path } of [
    {
      action: testAction,
      expectedHandle: viewerHandle,
      path: '/profile/edit/networks',
    },
    { action: profileAction, expectedHandle: otherHandle, path: profilePath },
  ]) {
    await page.goto(path);
    const originalUrl = page.url();
    const dialog = page.getByRole('dialog', {
      name: 'Continue to Couchsurfing?',
    });
    await action.press('Enter');
    await expect(dialog.getByRole('alert')).toContainText('for-profit company');
    expect(context.pages()).toHaveLength(1);
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await expect(dialog).toBeHidden();
    expect(context.pages()).toHaveLength(1);

    await action.click();
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    expect(context.pages()).toHaveLength(1);

    await action.click();
    const [newTab] = await Promise.all([
      context.waitForEvent('page'),
      dialog
        .getByRole('link', { name: 'Open Couchsurfing in a new tab' })
        .click(),
    ]);
    await expect(newTab).toHaveURL(`${couchsurfingBase}${expectedHandle}`);
    await expect(page).toHaveURL(originalUrl);
    await newTab.close();
  }
});

test('a member can save and clear Hitchwiki and Hitchwiki Maps links independently', async ({
  page,
  request,
}, testInfo) => {
  annotateFeature(testInfo, 'profile.edit-networks', [
    'Networks edit form is reachable.',
  ]);
  const member = createUser();
  await registerViaApi(request, member);
  await signInViaApi(page, request, member);
  const wikiField = page.getByLabel('hitchwiki.org/en/User:', { exact: true });
  const mapsField = page.getByLabel('maps.hitchwiki.org/account/', {
    exact: true,
  });
  const wikiLink = page.getByRole('link', {
    name: 'Hitchwiki: Fictional editor',
  });
  const mapsLink = page.getByRole('link', {
    name: 'Hitchwiki Maps: fictional hiker',
  });
  const profilePath = `/profile/${member.username}`;
  const networksPath = '/profile/edit/networks';
  const saveButton = page.getByRole('button', { name: 'Save', exact: true });
  const saveStatus = page.getByRole('status');

  await page.goto(networksPath);
  await wikiField.fill('Fictional editor');
  await mapsField.fill('fictional hiker');
  await saveButton.click();
  await expect(saveStatus).toHaveText('Hospitality networks updated.');
  await page.goto(profilePath);
  for (const [field, link, destination, remainingLink] of [
    [
      wikiField,
      wikiLink,
      'https://hitchwiki.org/en/User:Fictional%20editor',
      mapsLink,
    ],
    [
      mapsField,
      mapsLink,
      'https://maps.hitchwiki.org/account/fictional%20hiker',
      undefined,
    ],
  ] as const) {
    await expect(link).toHaveAttribute('href', destination);
    await expect(link).toHaveAttribute('target', '_blank');
    await page.goto(networksPath);
    const preview = field
      .locator('..')
      .getByRole('link', { name: 'Test', exact: true });
    await expect(preview).toHaveAttribute('href', destination);
    await expect(preview).toHaveAttribute('target', '_blank');
    await field.fill('');
    await saveButton.click();
    await expect(saveStatus).toHaveText('Hospitality networks updated.');
    await page.goto(profilePath);
    await expect(link).toHaveCount(0);
    if (remainingLink) {
      await expect(remainingLink).toBeVisible();
    }
  }
});

test('member can view and clear a saved Mastodon profile link after a verification failure', async ({
  page,
  request,
}, testInfo) => {
  annotateFeature(testInfo, 'profile.edit-networks', [
    'Networks edit form is reachable.',
  ]);
  const member = createUser();
  await registerViaApi(request, member);
  const url = 'https://social.example.org/@fictional_member';
  await updateUserByUsername(member.username, {
    $set: { mastodonProfileUrl: url },
  });
  await signInViaApi(page, request, member);
  await page.goto('/profile/edit/networks');
  const field = page.getByLabel('Mastodon profile URL');
  const save = page.getByRole('button', { name: 'Save', exact: true });
  const status = page.getByRole('status');
  await expect(field).toHaveValue(url);
  await expect(
    page.getByRole('link', { name: 'Test Mastodon profile' }),
  ).toHaveAttribute('href', url);
  await field.fill('https://127.0.0.1/@fictional_member');
  await save.click();
  await expect(status).toHaveText(
    'We could not verify this Mastodon profile. Check the URL and try again.',
  );
  await page.reload();
  await expect(field).toHaveValue(url);

  const profilePath = '/profile/' + member.username;
  const mastodon = page.getByRole('link', { name: 'Mastodon', exact: true });
  await page.goto(profilePath);
  await expect(mastodon).toHaveAttribute('href', url);

  await page.goto('/profile/edit/networks');
  await field.fill('');
  await save.click();
  await expect(status).toHaveText('Hospitality networks updated.');
  await page.goto(profilePath);
  await expect(mastodon).toHaveCount(0);
});

test('member can save and clear Matrix and Signal contacts independently', async ({
  page,
  request,
}, testInfo) => {
  annotateFeature(testInfo, 'profile.edit-networks', [
    'Networks edit form is reachable.',
  ]);
  const member = createUser();
  await registerViaApi(request, member);
  await signInViaApi(page, request, member);

  const networksPath = '/profile/edit/networks';
  const profilePath = '/profile/' + member.username;
  const socialFields = page.getByRole('region', {
    name: 'Social and messaging',
  });
  const matrix = socialFields.getByLabel('Matrix ID', { exact: true });
  const signal = socialFields.getByLabel('Signal username', { exact: true });
  const socialProfiles = page
    .getByRole('region', { name: 'Elsewhere' })
    .getByRole('list', { name: 'Social and messaging' });
  const matrixLink = socialProfiles.getByRole('link', {
    name: 'Matrix: @alice:example.org',
  });
  const signalText = socialProfiles.getByText('Signal: alice.42', {
    exact: true,
  });
  const save = page.getByRole('button', { name: 'Save', exact: true });
  const status = page.getByRole('status');
  const matrixUrl = 'https://matrix.to/#/%40alice%3Aexample.org';

  await page.goto(networksPath);
  await matrix.fill('@alice:example.org');
  await signal.fill('alice.42');
  const matrixPreview = socialFields.getByRole('link', {
    name: 'Test Matrix profile',
  });
  await expect(matrixPreview).toHaveText('Test');
  await expect(matrixPreview).toHaveAttribute('href', matrixUrl);
  await save.click();
  await expect(status).toHaveText('Hospitality networks updated.');
  await page.reload();
  await expect(matrix).toHaveValue('@alice:example.org');
  await expect(signal).toHaveValue('alice.42');

  await page.goto(profilePath);
  await expect(matrixLink).toHaveAttribute('href', matrixUrl);
  await expect(signalText).toBeVisible();
  await expect(page.getByRole('link', { name: /Signal/ })).toHaveCount(0);

  await page.goto(networksPath);
  await matrix.fill('');
  await save.click();
  await expect(status).toHaveText('Hospitality networks updated.');
  await page.goto(profilePath);
  await expect(matrixLink).toHaveCount(0);
  await expect(signalText).toBeVisible();

  await page.goto(networksPath);
  await signal.fill('');
  await save.click();
  await expect(status).toHaveText('Hospitality networks updated.');
  await page.goto(profilePath);
  await expect(signalText).toHaveCount(0);
});

for (const path of ['household/fictional-host', 'address/fictional-host']) {
  test(`member saves, views and clears a Servas profile link: ${path}`, async ({
    page,
    request,
  }, testInfo) => {
    annotateFeature(testInfo, 'profile.edit-networks', [
      'Networks edit form is reachable.',
    ]);
    const member = SEEDED_MEMBERS[0];
    await signInViaApi(page, request, member);
    await page.goto('/profile/edit/networks');
    await page.getByLabel('servas.org/').fill(path);
    await expect(
      page
        .locator('#extSitesServas')
        .locator('..')
        .getByRole('link', { name: 'Test', exact: true }),
    ).toHaveAttribute('href', `https://servas.org/${path}`);
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.getByRole('status')).toHaveText(
      'Hospitality networks updated.',
    );
    await page.reload();
    await expect(page.getByLabel('servas.org/')).toHaveValue(path);
    await page.goto(`/profile/${member.username}`);
    await expect(
      page.getByRole('link', { name: `Servas: ${path}`, exact: true }),
    ).toHaveAttribute('href', `https://servas.org/${path}`);
    await page.goto('/profile/edit/networks');
    await page.getByLabel('servas.org/').fill('');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.getByRole('status')).toHaveText(
      'Hospitality networks updated.',
    );
    await page.goto(`/profile/${member.username}`);
    await expect(
      page.getByRole('link', { name: `Servas: ${path}`, exact: true }),
    ).toHaveCount(0);
  });
}
for (const width of [390, 480, 481, 600, 767]) {
  test(`Overview and Hosting stay reachable at ${width}px`, async ({
    page,
    request,
  }) => {
    await page.setViewportSize({ width, height: 844 });
    await signInViaApi(page, request, SEEDED_MEMBERS[0]);

    for (const member of SEEDED_MEMBERS.slice(0, 2)) {
      const prefix = `/profile/${member.username}`;
      await page.goto(`${prefix}/about`);
      const navigation = page.locator('.profile-view-navbar-mobile');
      await expect(navigation).toBeVisible();

      await navigation
        .getByRole('tab', { name: 'Overview', exact: true })
        .click();
      await expect(page).toHaveURL(`${prefix}/overview`);
      await expect(
        page.locator('.profile-view .profile-overview'),
      ).toBeVisible();
      if (width === 390 && member === SEEDED_MEMBERS[1]) {
        await expect(
          page.locator('.profile-view .profile-name:visible'),
        ).toHaveCSS('margin-top', '0px');
        await captureSection(
          page.locator('.profile-view .member-identity:visible').filter({
            has: page.locator('.profile-name'),
          }),
          'member-profile-heading-mobile',
        );
      }
      await expect(navigation.locator('li.active')).toHaveText('Overview');
      const overview = page.locator('#profile-section-overview');
      const hosting = page.locator('#profile-section-accommodation');
      await expect(overview).toBeInViewport();
      await expect(hosting).toHaveCount(1);
      const documentStart = await page.evaluate(() => performance.timeOrigin);
      if (width === 390 && member === SEEDED_MEMBERS[1]) {
        await captureSection(
          page.locator('.navbar-fixed-top-below'),
          'profile-actions-mobile',
        );
      }

      await navigation
        .getByRole('tab', { name: 'Hosting', exact: true })
        .click();
      await expect(page).toHaveURL(`${prefix}/accommodation`);
      await expect(navigation.locator('li.active')).toHaveText('Hosting');
      await expect(hosting).toBeInViewport();
      await expect(overview).toHaveCount(1);
      expect(await page.evaluate(() => performance.timeOrigin)).toBe(
        documentStart,
      );
      await page.evaluate(() => window.scrollTo(0, 0));
      await expect(navigation.locator('li.active')).toHaveText('Overview');
      await navigation
        .getByRole('tab', { name: 'Hosting', exact: true })
        .click();
      await expect(hosting).toBeInViewport();
      await expect(page.locator('.profile-view .offer-view')).toBeVisible();

      await page.reload();
      await expect(page).toHaveURL(`${prefix}/accommodation`);
      await expect(page.locator('.profile-view .offer-view')).toBeVisible();
    }
  });
}
