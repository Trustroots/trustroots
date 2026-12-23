import {
  annotateFeature,
  captureSection,
  test,
  expect,
  expectPresent,
  useElementScreenshot,
} from '../../support/fixtures.mts';

import {
  SEEDED_EXPERIENCE,
  SEEDED_MEMBERS,
  SEEDED_OFFER,
  SEEDED_PROFILE_DESCRIPTION,
  SEEDED_SHADOW,
  EUROPE_OFFERS_QUERY,
  fetchUserIdByUsername,
  createIsolatedContext,
  createUser,
  registerViaApi,
  signInViaApi,
  waitForTribesList,
} from '../../support/helpers.mts';

import { findOffersByUser, updateUserByUsername } from '../../support/db.mts';
import { prepareRasterMap } from '../../support/maps.mts';

const berlin = SEEDED_MEMBERS[0];
const portland = SEEDED_MEMBERS[1];

test.describe('confirmed member flows', () => {
  test.beforeEach(async ({ page, request }) => {
    await signInViaApi(page, request, berlin);
  });

  test('own profile lists joined circles', async ({ page }, testInfo) => {
    annotateFeature(testInfo, 'profile.view-circles', [
      'Own profile lists joined circles.',
    ]);

    const profileResponse = page.waitForResponse(
      response =>
        response.url().includes(`/api/users/${berlin.username}`) &&
        response.ok(),
    );
    await page.goto(`/profile/${berlin.username}`);
    await profileResponse;

    await expect(
      page.locator('.tribe-badge-link', { hasText: 'Hitchhikers' }),
    ).toBeVisible();
    await expect(
      page.locator('.tribe-badge-link', { hasText: 'Cyclists' }),
    ).toBeVisible();
  });

  test('own contacts page shows the empty state', async ({
    page,
    request,
  }, testInfo) => {
    annotateFeature(testInfo, 'profile.view-contacts', [
      'Own contacts tab can show empty state.',
      'Other member contacts tab can list contacts when present.',
    ]);

    annotateFeature(testInfo, 'contacts.lists-and-common', [
      'Contact list empty state is visible.',
      'Contact list shows confirmed contacts.',
      'Common contacts endpoint filters to shared contacts.',
    ]);

    const berlinId = await fetchUserIdByUsername(request, berlin.username);
    const contacts = await page.request.get(`/api/contacts/${berlinId}`);
    expect(contacts.ok()).toBeTruthy();
    expect(await contacts.json()).toEqual([]);

    await page.goto(`/profile/${berlin.username}/contacts`);

    await expect(page).toHaveURL(
      new RegExp(`/profile/${berlin.username}/contacts`),
    );
    await expect(
      page
        .locator('.profile-tabs a')
        .filter({ hasText: /contacts/i })
        .getByText('0'),
    ).toBeVisible();
  });

  test('contacts can be sorted by date or member name', async ({
    page,
  }, testInfo) => {
    annotateFeature(testInfo, 'contacts.lists-and-common', [
      'Contact list shows confirmed contacts.',
    ]);
    const selfId = berlin.id;
    const contacts = [
      {
        username: 'e2e-sort-alpha',
        displayName: 'Alpha Example',
        created: '2026-01-01T00:00:00.000Z',
      },
      {
        username: 'e2e-sort-bravo',
        displayName: 'Bravo Example',
        created: '2026-03-01T00:00:00.000Z',
      },
      {
        username: 'e2e-sort-charlie',
        displayName: 'Charlie Example',
        created: '2026-02-01T00:00:00.000Z',
      },
    ].map((member, index) => ({
      _id: `66500000000000000000000${index + 1}`,
      confirmed: true,
      created: member.created,
      userFrom: selfId,
      userTo: `66500000000000000000001${index + 1}`,
      user: {
        _id: `66500000000000000000001${index + 1}`,
        username: member.username,
        displayName: member.displayName,
        roles: ['user'],
        public: true,
      },
    }));
    await page.route(`**/api/contacts/${selfId}`, route =>
      route.fulfill({ json: contacts }),
    );
    await page.goto(`/profile/${berlin.username}/contacts`);
    const contactNames = page
      .locator('.contacts-contact')
      .getByRole('link', { name: /Example$/ })
      .getByText(/Example$/);
    await expect(contactNames).toHaveText([
      'Bravo Example',
      'Charlie Example',
      'Alpha Example',
    ]);
    await page.getByLabel('Sort by', { exact: true }).selectOption('name');
    await expect(contactNames).toHaveText([
      'Alpha Example',
      'Bravo Example',
      'Charlie Example',
    ]);
  });

  test('desktop previews twelve contacts and searches the whole list', async ({
    page,
  }, testInfo) => {
    annotateFeature(testInfo, 'contacts.lists-and-common', [
      'Contact list shows confirmed contacts.',
    ]);
    const contacts = Array.from({ length: 13 }, (_, index) => {
      const id = String(index + 1).padStart(24, '0');
      return {
        _id: String(index + 101).padStart(24, '0'),
        confirmed: true,
        created: '2026-01-01T00:00:00.000Z',
        userFrom: berlin.id,
        userTo: id,
        user: {
          _id: id,
          username: `traveller-${index}`,
          displayName: `Traveller ${index}`,
          roles: ['user'],
          public: true,
        },
      };
    });
    await page.route(`**/api/contacts/${berlin.id}`, route =>
      route.fulfill({ json: contacts }),
    );
    await page.goto(`/profile/${berlin.username}/contacts`);
    const cards = page.locator('.contacts-contact');
    const search = page.getByPlaceholder('Search contacts');
    const expand = page.getByRole('button', { name: 'Show all 13 contacts' });
    await expect(cards).toHaveCount(12);
    await expect(expand).toBeVisible();
    await search.fill('Traveller 12');
    await expect(cards).toHaveCount(1);
    await expect(cards).toContainText('Traveller 12');
    await expect(expand).toHaveCount(0);
    await search.clear();
    await expand.click();
    await expect(cards).toHaveCount(13);
    await expect(expand).toHaveCount(0);
    const links = page.locator('.profile-tabs');
    await expect(links).toBeInViewport();
    await links.getByRole('link', { name: /experiences/i }).click();
    await expect(page.locator('#profile-section-experiences')).toBeInViewport();
    await links.getByRole('link', { name: /contacts/i }).click();
    await expect(page).toHaveURL(`/profile/${berlin.username}/contacts`);
    await expect(cards).toHaveCount(13);
    await page.setViewportSize({ width: 767, height: 800 });
    await expect(cards).toHaveCount(13);
  });

  test('mobile Connections combines contacts and experiences on one profile', async ({
    page,
  }, testInfo) => {
    annotateFeature(testInfo, 'contacts.lists-and-common', [
      'Contact list shows confirmed contacts.',
    ]);
    await page.setViewportSize({ width: 390, height: 844 });
    const prefix = `/profile/${portland.username}`;
    const contacts = Array.from({ length: 14 }, (_, i) => {
      const id = i === 0 ? berlin.id : String(i).padStart(24, '0');
      return {
        _id: String(i + 100).padStart(24, '0'),
        userFrom: id,
        userTo: portland.id,
        confirmed: true,
        created: '2026-01-01T00:00:00Z',
        user: {
          _id: id,
          username: i === 0 ? berlin.username : `visitor-${i}`,
          displayName: i === 0 ? 'Berlin Host' : `Visitor ${i}`,
          locationLiving: i === 0 ? 'Exampleville' : 'Hill Town',
        },
      };
    });
    await page.route(`**/api/contacts/${portland.id}`, route =>
      route.fulfill({ json: contacts }),
    );
    await page.goto('/search/members');
    const before = page.url();
    await page.goto(`${prefix}/overview`);
    const overview = page.locator('#profile-section-overview');
    const connections = page.locator('#profile-section-contacts');
    const filters = connections.getByRole('group', { name: 'Connections' });
    const bottom = page.getByRole('tab', { name: 'Connections' });
    const feedback = connections.getByText(SEEDED_EXPERIENCE.feedbackPublic);
    const contact = connections.getByText('Exampleville');
    await overview.getByRole('link', { name: /experiences/i }).click();
    await expect(page).toHaveURL(`${prefix}/experiences`);
    await expect(overview).toHaveCount(1);
    await expect(filters).toBeInViewport();
    await expect(
      filters.getByRole('link', { name: 'Experiences 1' }),
    ).toHaveAttribute('aria-current', 'true');
    await expect(feedback).toBeVisible();
    await expect(contact).toBeVisible();
    await expect(connections.getByText('Visitor 13')).toHaveCount(0);

    await bottom.click();
    await expect(filters.getByRole('link', { name: 'All 14' })).toHaveAttribute(
      'aria-current',
      'true',
    );
    await expect(contact).toHaveCount(1);
    await expect(
      connections.getByText('Berlin Host', { exact: true }),
    ).toHaveCount(1);
    await expect(connections.locator('.contacts-contact')).toHaveCount(13);
    await expect(connections.getByText('Visitor 13')).toBeVisible();
    await expect(bottom).toHaveAttribute('aria-selected', 'true');
    await captureSection(filters, 'mobile-connections-filters');
    await captureSection(
      connections
        .locator('.panel')
        .filter({ hasText: SEEDED_EXPERIENCE.feedbackPublic }),
      'mobile-combined-card',
    );
    await captureSection(
      page.locator('.profile-view-navbar-mobile'),
      'mobile-connections-bar',
    );

    await filters.getByRole('link', { name: 'Contacts 14' }).click();
    await expect(page).toHaveURL(`${prefix}/contacts`);
    await connections.getByPlaceholder('Search contacts').fill('Berlin Host');
    await expect(feedback).toBeVisible();
    await expect(contact).toHaveCount(1);
    await expect(connections.getByText('Visitor 13')).toHaveCount(0);
    await bottom.click();
    await expect(filters).toBeInViewport();
    await expect(connections.getByText('Visitor 13')).toBeVisible();
    await page.setViewportSize({ width: 320, height: 640 });
    await expect(bottom).toBeInViewport();
    await expect(filters).toBeInViewport();
    // Model a translation with a long label on the narrowest layout.
    await filters
      .getByRole('link', { name: 'Experiences 1' })
      .locator('span')
      .first()
      .evaluate(element => {
        element.textContent = 'Expériences partagées';
      });
    expect(
      await filters
        .getByRole('link')
        .evaluateAll(links =>
          links.every(link => link.scrollWidth <= link.clientWidth),
        ),
    ).toBe(true);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBe(320);
    await page.goBack();
    await expect(page).toHaveURL(before);
  });

  test('profile edit networks page is reachable', async ({
    page,
  }, testInfo) => {
    annotateFeature(testInfo, 'profile.edit-networks', [
      'Networks edit form is reachable.',
      'Invalid Nostr secret key is rejected.',
      'Valid npub is saved and shown on profile view.',
    ]);

    await page.goto('/profile/edit/networks');

    await expect(page).toHaveURL(/\/profile\/edit\/networks/);
    await expect(page.locator('#nostrNpub')).toBeVisible();
  });

  test('another host profile shows their about description', async ({
    page,
  }, testInfo) => {
    annotateFeature(testInfo, 'profile.view-about', [
      'Own profile about tab loads.',
      'Other member profile about tab loads.',
      'Profile API returns public profile data.',
    ]);

    await page.goto(`/profile/${portland.username}`);

    await expect(
      page.getByText(SEEDED_PROFILE_DESCRIPTION).first(),
    ).toBeVisible();
  });

  test('mobile members can read About after landing on Overview', async ({
    page,
  }, testInfo) => {
    annotateFeature(testInfo, 'profile.view-about', [
      'Mobile Overview defaults do not prevent selecting and reloading About.',
    ]);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`/profile/${portland.username}`);
    await expect(page).toHaveURL(
      new RegExp(`/profile/${portland.username}/overview$`),
    );
    await page.getByRole('tab', { name: 'About', exact: true }).click();
    await expect(page).toHaveURL(
      new RegExp(`/profile/${portland.username}/about$`),
    );
    await expect(
      page.getByText(SEEDED_PROFILE_DESCRIPTION).first(),
    ).toBeVisible();
    await page.reload();
    await expect(
      page.getByText(SEEDED_PROFILE_DESCRIPTION).first(),
    ).toBeVisible();
  });

  test('third seeded host profile is visible to signed-in members', async ({
    page,
  }, testInfo) => {
    annotateFeature(testInfo, 'profile.view-overview', [
      'Own overview tab loads.',
      'Other member overview tab loads.',
    ]);

    const beijing = SEEDED_MEMBERS[2];

    await page.goto(`/profile/${beijing.username}`);

    await expect(page).toHaveURL(new RegExp(`/profile/${beijing.username}`));
    await expect(
      page
        .locator('.profile-name:visible')
        .filter({ hasText: `${beijing.firstName} ${beijing.lastName}` }),
    ).toBeVisible();
  });

  test('seeded host profile API returns profile data', async ({
    request,
  }, testInfo) => {
    annotateFeature(testInfo, 'profile.view-about', [
      'Own profile about tab loads.',
      'Other member profile about tab loads.',
      'Profile API returns public profile data.',
    ]);

    const host = SEEDED_MEMBERS[1];
    const response = await request.get(`/api/users/${host.username}`);

    expect(response.ok()).toBeTruthy();

    const profile = await response.json();
    expect(profile.username).toBe(host.username);
    expect(profile.displayName).toBe(`${host.firstName} ${host.lastName}`);
    for (const privateField of [
      'email',
      'emailTemporary',
      'newsletter',
      'locale',
      'blocked',
      'lastIpHash',
      'lastIpAddress',
      'pushRegistration',
      'providerData',
      'password',
      'roles',
    ]) {
      expect(profile[privateField]).toBeUndefined();
    }
  });

  test('another host accommodation page shows hosting details', async ({
    page,
  }, testInfo) => {
    useElementScreenshot(testInfo, '.offer-view');
    annotateFeature(testInfo, 'profile.view-accommodation', [
      'Accommodation tab loads for a host.',
      'Hosting details from seeded offer/profile are visible.',
    ]);

    await page.goto(`/profile/${portland.username}/accommodation`);

    await expect(
      page.getByRole('link', { name: 'Hosting', exact: true }),
    ).toHaveAttribute('aria-current', 'location');
    await expect(page).toHaveURL(`/profile/${portland.username}/accommodation`);
    await expect(
      page.locator('.offer-view').getByText(SEEDED_OFFER.hostingStatus),
    ).toBeVisible();
    await expect(page.getByText(SEEDED_OFFER.description)).toBeVisible();
    await expect(page.getByText(SEEDED_OFFER.maxGuestsLabel)).toBeVisible();
    await expect(page.getByText('Approximate hosting location')).toBeVisible();
    const map = page.locator('.offer-view .offer-location');
    await expect(map).toBeVisible();
    const box = await map.boundingBox();
    expectPresent(box);
    expect(box.height).toBe(220);
    await expect(map.locator('.maplibregl-canvas')).toBeVisible();
  });

  test('profile hosting map zooms with WebGL available', async ({
    page,
  }, testInfo) => {
    annotateFeature(testInfo, 'profile.view-accommodation', [
      'The zoom controls remain usable.',
    ]);
    await page.goto(`/profile/${portland.username}/accommodation`);
    const map = page.locator('.offer-view .offer-location');
    await expect(map.locator('.maplibregl-canvas')).toBeVisible();
    await expect(map).toHaveAttribute('data-map-zoom', '11');
    // The decorative map is aria-hidden, so its controls have no accessible role.
    await map.locator('.maplibregl-ctrl-zoom-in').click();
    await expect(map).toHaveAttribute('data-map-zoom', '12');
  });

  test('profile hosting map uses Leaflet with WebGL unavailable', async ({
    page,
  }, testInfo) => {
    annotateFeature(testInfo, 'profile.view-accommodation', [
      'Without WebGL2 a Leaflet map shows the approximate hosting location.',
    ]);
    await prepareRasterMap(page);
    await page.goto(`/profile/${portland.username}/accommodation`);
    const map = page.locator('.offer-view .offer-location');
    await expect(map.locator('.leaflet-container')).toBeVisible();
    await expect(map.locator('.leaflet-overlay-pane path')).toHaveCount(1);
    await expect(page.locator('.maplibregl-canvas')).toHaveCount(0);
    const box = await map.boundingBox();
    expectPresent(box);
    expect(box.height).toBe(220);
  });

  test('profile actions link to messaging and experiences', async ({
    page,
  }, testInfo) => {
    annotateFeature(testInfo, 'messages.new-conversation', [
      'Profile action links to a new message thread.',
      'New thread empty state is visible.',
      'New thread empty state links to safety guidance.',
      'Sending an opening message creates the conversation.',
    ]);

    annotateFeature(testInfo, 'experiences.create', [
      'Experience form opens from profile actions.',
      'Valid public experience can be submitted.',
      'Valid private experience can be submitted when supported.',
      'Validation errors are shown for invalid submissions.',
    ]);

    await page.goto(`/profile/${portland.username}`);

    await expect(
      page.getByRole('link', { name: /send a message/i }).first(),
    ).toHaveAttribute('href', `/messages/${portland.username}`);
    await expect(
      page.getByRole('link', { name: /view your experience/i }).first(),
    ).toHaveAttribute(
      'href',
      new RegExp(`^/profile/${portland.username}/experiences#[a-f0-9]{24}$`),
    );
  });

  test('profile experiences tab is reachable from another member profile', async ({
    page,
  }, testInfo) => {
    annotateFeature(testInfo, 'experiences.profile-list', [
      'Profile experiences tab is reachable.',
    ]);

    const experiencesResponse = page.waitForResponse(
      response => response.url().includes('/api/experiences') && response.ok(),
    );

    await page.goto(`/profile/${portland.username}`);
    await page
      .locator('.profile-tabs')
      .getByRole('link', { name: /experiences/i })
      .click();
    await experiencesResponse;

    await expect(page).toHaveURL(
      new RegExp(`/profile/${portland.username}/experiences`),
    );
    await expect(page.getByText(SEEDED_EXPERIENCE.summary)).toBeVisible();
  });

  test('member can join an additional circle from the circles page', async ({
    page,
  }, testInfo) => {
    annotateFeature(testInfo, 'circles.join-leave', [
      'Member can join an additional circle.',
      'Member can leave a joined circle.',
      'Membership updates are reflected on profile and circle list.',
    ]);

    await page.goto('/circles');
    await waitForTribesList(page);

    const joinResponse = page.waitForResponse(
      response =>
        response.url().match(/\/api\/users\/memberships\//) !== null &&
        response.request().method() === 'POST' &&
        response.ok(),
    );

    const vegansCard = page
      .locator('.tribe')
      .filter({ has: page.getByRole('heading', { name: 'Vegans' }) });
    await expect(vegansCard).toBeVisible();

    const joinButton = vegansCard.locator('button.tribe-join');
    await expect(joinButton).toContainText(/^\s*join\s*$/i);
    await joinButton.click();
    await joinResponse;

    await expect(joinButton).toContainText(/joined/i);
  });

  test('member can join and leave a circle from its detail page', async ({
    page,
    request,
  }, testInfo) => {
    annotateFeature(testInfo, 'circles.join-leave', [
      'Member can join a circle from its detail page.',
      'Member can leave that circle again from the same page.',
    ]);

    const tribesResponse = await request.get('/api/tribes?limit=150');
    expect(tribesResponse.ok()).toBeTruthy();
    const hikers = (
      (await tribesResponse.json()) as Array<{
        _id: string;
        slug: string;
      }>
    ).find(tribe => tribe.slug === 'hikers')!;
    expect(hikers).toBeTruthy();

    const membershipsResponse = await request.get('/api/users/memberships');
    expect(membershipsResponse.ok()).toBeTruthy();
    const memberships = (await membershipsResponse.json()) as Array<{
      tribe: { _id: string };
    }>;
    if (memberships.some(item => item.tribe._id === hikers._id)) {
      const leave = await request.delete(
        `/api/users/memberships/${hikers._id}`,
        { headers: { 'X-Trustroots-Request': '1' } },
      );
      expect(leave.ok()).toBeTruthy();
    }

    await page.goto('/circles/hikers');

    const joinButton = page.locator('button.tribe-join');
    await expect(joinButton).toBeVisible();
    await expect(joinButton).toHaveAttribute('aria-label', /join \(/i);

    await joinButton.click();
    const joinDialog = page.getByRole('dialog', { name: 'Join Hikers' });
    const joinResponse = page.waitForResponse(
      response =>
        response.url().endsWith(`/api/users/memberships/${hikers._id}`) &&
        response.request().method() === 'POST',
    );
    await joinDialog
      .getByRole('button', { name: 'Join circle', exact: true })
      .click();
    const joined = await joinResponse;
    expect(joined.ok()).toBeTruthy();
    expect(joined.request().postDataJSON() ?? {}).not.toHaveProperty(
      'joinReason',
    );
    await expect(joinButton).toContainText("You're a member");
    await expect(joinButton).toHaveClass(/circle-membership-active/);
    await expect(joinButton).not.toHaveCSS(
      'background-color',
      'rgb(255, 255, 255)',
    );
    await expect(joinButton).toHaveAttribute('aria-label', /leave circle/i);

    const leaveResponse = page.waitForResponse(
      response =>
        response.url().match(/\/api\/users\/memberships\//) !== null &&
        response.request().method() === 'DELETE' &&
        response.ok(),
    );
    await joinButton.click();
    const leaveDialog = page.getByRole('dialog', {
      name: 'Leave this circle?',
    });
    await expect(leaveDialog).toBeVisible();
    await leaveDialog
      .getByRole('button', { name: 'Leave circle', exact: true })
      .click();
    await leaveResponse;
    await expect(joinButton).toHaveAttribute('aria-label', /join \(/i);
  });

  test('shadowbanned member profiles are hidden from other members', async ({
    page,
  }, testInfo) => {
    annotateFeature(testInfo, 'profile.visibility-hidden-users', [
      'Missing profile shows user-not-found UI.',
      'Shadowbanned profile is hidden in browser view.',
      'Shadowbanned profile is hidden through profile API.',
    ]);

    annotateFeature(testInfo, 'safety.shadowban-hiding', [
      'Shadowbanned profile is hidden from members.',
      'Shadow-hidden messages are not visible to regular recipients.',
      'Admin tools can still inspect shadow-hidden content.',
    ]);

    await page.goto(`/profile/${SEEDED_SHADOW.username}`);

    await expect(
      page.getByText(/the person you are looking for is not available/i),
    ).toBeVisible();
  });

  test('members cannot load a shadowbanned profile through the API', async ({
    request,
  }, testInfo) => {
    annotateFeature(testInfo, 'profile.visibility-hidden-users', [
      'Missing profile shows user-not-found UI.',
      'Shadowbanned profile is hidden in browser view.',
      'Shadowbanned profile is hidden through profile API.',
    ]);

    const response = await request.get(`/api/users/${SEEDED_SHADOW.username}`);
    expect(response.status()).toBe(404);
  });

  test('map offers API returns seeded hosts in Europe', async ({
    request,
  }, testInfo) => {
    annotateFeature(testInfo, 'search.map', [
      'Search map loads for a signed-in member.',
      'Location bounding-box query returns seeded offers.',
      'Offer deep-link query resolves the selected offer.',
      'Circle filter query resolves the selected circle.',
      'Search map renders with deterministic offline style.',
      'Route fixture offers populate the rendered map source.',
      'Empty map-offers fixture leaves the search map usable.',
      'Rendered map offer deep-link opens deterministic sidebar data.',
    ]);

    const response = await request.get(`/api/offers${EUROPE_OFFERS_QUERY}`);
    expect(response.ok()).toBeTruthy();

    const offers = await response.json();
    expect(Array.isArray(offers.features)).toBeTruthy();
    expect(offers.features.length).toBeGreaterThan(0);
  });

  test('inbox thread opens the conversation view', async ({
    page,
  }, testInfo) => {
    annotateFeature(testInfo, 'messages.thread-open', [
      'Thread view opens from inbox.',
      'Thread view shows seeded replies.',
      'Thread can be opened by username or userId route/query.',
    ]);

    await page.goto('/messages');
    await page.getByRole('link', { name: /portland host/i }).click();

    await expect(page).toHaveURL(`/messages/${portland.username}`);
    await expect(page.getByText(/yes, happy to host you!/i)).toBeVisible();
  });

  test('host offer edit page loads for a confirmed member', async ({
    page,
  }, testInfo) => {
    annotateFeature(testInfo, 'offers.host', [
      'Host offer edit page loads.',
      'Member can create/update a host offer.',
      'Host offer visibility appears in profile/search.',
      'Member can remove or disable a host offer.',
    ]);

    await page.goto('/offer/host');

    await expect(page).toHaveURL(/\/offer\/host/);
    await expect(page).toHaveTitle(/Host travellers - Trustroots/);
    await expect(
      page.getByRole('heading', { name: /can you host\?/i }),
    ).toBeVisible();
  });

  test('meet offers list page shows the empty state', async ({
    page,
    request,
  }, testInfo) => {
    annotateFeature(testInfo, 'offers.meet-list', [
      'Meet offers list page loads.',
      'Empty state is shown when member has no meet offers.',
      'Existing meet offers are listed with edit links.',
    ]);

    // Clear leftover meets from other specs that share the seeded member
    // (e.g. offers-and-circles when the screenshots job runs changed files together).
    const memberId = await fetchUserIdByUsername(request, berlin.username);
    const leftoverMeets = await findOffersByUser(memberId, { type: 'meet' });
    for (const offer of leftoverMeets) {
      const remove = await page.request.delete(`/api/offers/${offer._id}`, {
        headers: { 'X-Trustroots-Request': '1' },
      });
      expect(remove.ok()).toBeTruthy();
    }

    await page.goto('/offer/meet');

    await expect(page).toHaveURL(/\/offer\/meet/);
    await expect(page).toHaveTitle(/Meet - Trustroots/);
    await expect(
      page.getByRole('heading', { name: /your meetups/i }),
    ).toBeVisible();
    await expect(
      page.getByText('No meetups to show.', { exact: true }),
    ).toBeVisible();
  });

  test('profile tribes tab lists joined circles', async ({
    page,
  }, testInfo) => {
    annotateFeature(testInfo, 'profile.view-circles', [
      'Profile circles tab lists joined circles.',
    ]);

    const profileResponse = page.waitForResponse(
      response =>
        response.url().includes(`/api/users/${berlin.username}`) &&
        response.ok(),
    );
    await page.goto(`/profile/${berlin.username}/tribes`);
    await profileResponse;

    await expect(page).toHaveURL(
      new RegExp(`/profile/${berlin.username}/tribes`),
    );
    await expect(
      page.locator('.tribe-link', { hasText: 'Hitchhikers' }).first(),
    ).toBeVisible();
    await expect(
      page.locator('.tribe-link', { hasText: 'Cyclists' }).first(),
    ).toBeVisible();
  });

  test('new message thread shows the empty conversation state', async ({
    browser,
    baseURL,
    page,
  }, testInfo) => {
    annotateFeature(testInfo, 'messages.new-conversation', [
      'Profile action links to a new message thread.',
      'New thread empty state is visible.',
      'Sending an opening message creates the conversation.',
    ]);

    const recipient = createUser();
    const recipientContext = await createIsolatedContext(browser, baseURL);
    try {
      await registerViaApi(recipientContext.request, recipient);
      await updateUserByUsername(recipient.username, {
        $set: { public: true },
      });
    } finally {
      await recipientContext.close();
    }

    await page.goto(`/messages/${recipient.username}`);

    await expect(
      page.getByRole('heading', {
        name: `You haven't been talking with ${recipient.firstName} ${recipient.lastName} yet.`,
      }),
    ).toBeVisible();
    await expect(page.getByTestId('quick-reply')).toHaveCount(0);
    await expect(
      page.getByRole('link', { name: /safety tips/i }),
    ).toHaveAttribute('href', '/safety');
  });

  test('experience form shows duplicate when already shared', async ({
    page,
  }, testInfo) => {
    annotateFeature(testInfo, 'experiences.duplicate-prevention', [
      'Existing experience is detected.',
      'Duplicate create form shows the already-shared state.',
    ]);

    await page.goto(`/profile/${portland.username}/experiences/new`);

    await expect(page).toHaveURL(
      new RegExp(`/profile/${portland.username}/experiences/new`),
    );
    await expect(
      page.getByText(/you already shared your experience with them/i),
    ).toBeVisible();
  });
});
