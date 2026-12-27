import path from 'node:path';
import {
  expectPresent,
  annotateFeature,
  captureSection,
  expect,
  test,
} from '../../support/fixtures.mts';

/* global window */

import {
  EUROPE_OFFERS_QUERY,
  SEEDED_MEMBERS,
  SEEDED_RELATIONSHIP_MEMBERS,
  createIsolatedContext,
  createUser,
  fetchUserIdByUsername,
  registerViaApi,
  signInViaApi,
} from '../../support/helpers.mts';
import {
  findOffersByUser,
  updateUserByUsername,
  removeUserByUsername,
  findUserByUsername,
  insertContact,
  objectId,
  withE2eDb,
} from '../../support/db.mts';
import {
  prepareRasterMap,
  routeOfflineMapStyle,
  seedMapState,
} from '../../support/maps.mts';
import type { Dialog, Locator, Page, Request } from '@playwright/test';

const berlin = SEEDED_MEMBERS[0];
const alice = SEEDED_RELATIONSHIP_MEMBERS.alice;

declare global {
  interface Window {
    __deviceLocationRequests?: number;
  }
}

async function mockDeviceLocation(
  page: Page,
  latitude: number,
  longitude: number,
): Promise<void> {
  await page.addInitScript(
    ({ latitude: deviceLatitude, longitude: deviceLongitude }) => {
      window.__deviceLocationRequests = 0;
      Object.defineProperty(navigator, 'geolocation', {
        configurable: true,
        value: {
          getCurrentPosition(success: PositionCallback) {
            window.__deviceLocationRequests! += 1;
            queueMicrotask(() =>
              success({
                coords: {
                  latitude: deviceLatitude,
                  longitude: deviceLongitude,
                  accuracy: 10,
                  altitude: null,
                  altitudeAccuracy: null,
                  heading: null,
                  speed: null,
                },
                timestamp: Date.now(),
              } as GeolocationPosition),
            );
          },
        },
      });
    },
    { latitude, longitude },
  );
}

async function swipeUpFrom(page: Page, element: Locator): Promise<void> {
  const box = await element.boundingBox();
  expect(box).toBeTruthy();
  expectPresent(box);

  const x = Math.round(box.x + box.width / 2);
  const startY = Math.round(Math.min(box.y + box.height / 2, 450));
  const endY = Math.max(80, startY - 250);
  const session = await page.context().newCDPSession(page);

  try {
    await session.send('Input.dispatchTouchEvent', {
      type: 'touchStart',
      touchPoints: [{ x, y: startY }],
    });
    for (let step = 1; step <= 5; step += 1) {
      await session.send('Input.dispatchTouchEvent', {
        type: 'touchMove',
        touchPoints: [
          {
            x,
            y: Math.round(startY + ((endY - startY) * step) / 5),
          },
        ],
      });
      await page.waitForTimeout(16);
    }
    await session.send('Input.dispatchTouchEvent', {
      type: 'touchEnd',
      touchPoints: [],
    });
  } finally {
    await session.detach();
  }
}

test.describe('meetup setup', () => {
  test('Meet people guides a new member through location setup and profile reminders', async ({
    baseURL,
    browser,
  }, testInfo) => {
    annotateFeature(testInfo, 'offers.host');
    const member = createUser();
    const context = await createIsolatedContext(browser, baseURL);
    const page = await context.newPage();
    const profile = `/profile/${member.username}/accommodation`;

    try {
      await registerViaApi(context.request, member);
      await updateUserByUsername(member.username, { $set: { public: true } });
      await signInViaApi(page, context.request, member);
      await mockDeviceLocation(page, 46, 6);
      await page.goto(profile);

      const description = page.getByRole('link', {
        name: 'Add an About me description',
      });
      const photo = page.getByRole('link', { name: 'Add a profile photo' });
      await expect(description).toHaveAttribute('href', '/profile/edit');
      await expect(photo).toHaveAttribute('href', '/profile/edit/photo');
      await page.getByRole('link', { name: 'Meet people' }).click();
      await expect(page).toHaveURL(/\/offer\/host\?from=meet#location$/);
      await expect(
        page.getByText(/Choose a location on the map to continue to meetups/),
      ).toBeVisible();
      await expect(description).toBeVisible();
      await expect(photo).toBeVisible();

      await page
        .getByRole('button', { name: 'Use my location', exact: true })
        .click();
      await page.getByRole('link', { name: 'Continue to meetups' }).click();
      await expect(page).toHaveURL(/\/offer\/meet$/);
      const memberId = await fetchUserIdByUsername(
        context.request,
        member.username,
      );
      const offers = await findOffersByUser(memberId);
      expect(offers).toHaveLength(1);
      expect(offers[0]).toMatchObject({
        type: 'host',
        status: 'no',
        location: [46, 6],
      });

      await page.setViewportSize({ width: 390, height: 844 });
      await page.goto(profile);
      await description.click();
      await page.locator('#description').fill('I like travelling by train.');
      await page
        .getByRole('button', { name: 'Save', exact: true })
        .first()
        .click();
      await expect(page.getByText('Profile updated.')).toBeVisible();

      await page.goto(profile);
      await expect(description).toHaveCount(0);
      await photo.click();
      await page
        .locator('input[type="file"]')
        .setInputFiles(
          path.join(
            import.meta.dirname,
            '../../../../modules/users/tests/server/img/avatar.png',
          ),
        );
      await expect(page.getByText('Profile photo updated.')).toBeVisible();

      await page.goto(profile);
      await expect(photo).toHaveCount(0);
      await expect(
        page.getByRole('link', { name: 'Meet people' }),
      ).toHaveAttribute('href', '/offer/meet');
      await page.goto('/offer/host');
      await expect(
        page.getByRole('heading', { name: 'Hosting offer' }),
      ).toBeVisible();
      await expect(description).toHaveCount(0);
      await expect(photo).toHaveCount(0);
    } finally {
      await context.close();
    }
  });
});

test.describe.serial('search offers and circles feature coverage', () => {
  test.beforeEach(async ({ page, request }) => {
    await signInViaApi(page, request, berlin);
  });

  test('a non-host can update location and opt into ongoing meeting discovery', async ({
    page,
  }) => {
    const memberId = await fetchUserIdByUsername(page.request, berlin.username);
    const [original] = await findOffersByUser(memberId, { type: 'host' });
    expectPresent(original);
    try {
      const prepare = await page.request.put(`/api/offers/${original._id}`, {
        data: {
          status: 'no',
          meetingStatus: 'not-set',
          location: original.location,
          description: 'I can host',
          noOfferDescription: 'I am away from home.',
        },
      });
      expect(prepare.ok()).toBeTruthy();
      await page.goto('/offer/host');
      const hosting = page.getByRole('radiogroup', { name: 'Can you host?' });
      const cannotHost = hosting.getByRole('radio', { name: 'No' });
      const mightHost = hosting.getByRole('radio', { name: 'Maybe' });
      await expect(cannotHost).toBeChecked();
      await cannotHost.press('ArrowLeft');
      await expect(mightHost).toBeChecked();
      await expect(mightHost).toBeFocused();
      await expect(mightHost).toHaveCSS('clip', 'rect(0px, 0px, 0px, 0px)');
      await expect
        .poll(() =>
          mightHost.evaluate(
            input =>
              getComputedStyle(input.closest('label')!, '::before').visibility,
          ),
        )
        .toBe('visible');
      await mightHost.press('ArrowRight');
      await expect(cannotHost).toBeChecked();

      const meetingAvailability = page.getByRole('radiogroup', {
        name: 'Are you open to meeting people?',
      });
      await expect(
        meetingAvailability.getByRole('radio', { checked: true }),
      ).toHaveCount(0);
      const choiceBoxes = () =>
        meetingAvailability.locator('label').evaluateAll(labels =>
          labels.map(label => {
            const { x, width } = label.getBoundingClientRect();
            return { x, width };
          }),
        );
      const originalChoiceBoxes = await choiceBoxes();
      await meetingAvailability.getByText('Yes', { exact: true }).click();
      expect(await choiceBoxes()).toEqual(originalChoiceBoxes);
      await expect(
        page.getByText(/for meetings, but not as a host/),
      ).toBeVisible();
      await page.evaluate(() => {
        Reflect.set(Reflect.get(window, 'settings'), 'mapbox', {
          publicKey: 'test-geocoding-token',
        });
      });
      await page.route('https://api.mapbox.com/geocoding/**', route =>
        route.fulfill({
          contentType: 'application/json',
          body: JSON.stringify({
            features: [
              {
                id: 'place.fictional',
                text: 'Example meeting town',
                center: [12, 51],
              },
            ],
          }),
        }),
      );
      await page
        .getByLabel('Search places', { exact: true })
        .fill('Example meeting town');
      const saved = page.waitForResponse(
        response =>
          response.url().endsWith(`/api/offers/${original._id}`) &&
          response.request().method() === 'PUT',
      );
      await page.getByRole('button', { name: 'Example meeting town' }).click();
      expect((await saved).ok()).toBeTruthy();
      await expect(page.getByText('All changes saved')).toBeVisible();
      await page.goto(`/profile/${berlin.username}/accommodation`);
      await expect(page.getByRole('radio', { name: /Yes/ })).toBeChecked();
      await expect(
        page.locator('.offer-view').getByText('Cannot host currently'),
      ).toBeVisible();
      await expect(
        page.getByText('Approximate meeting location', { exact: true }),
      ).toBeVisible();
      await expect(
        page.locator('.offer-location-section .offer-location'),
      ).toBeVisible();
      await expect(
        page.getByText('I am away from home.', { exact: true }),
      ).toBeVisible();
      await expect(page.getByText('I can host', { exact: true })).toHaveCount(
        0,
      );
      const own = await page.request.get(`/api/offers/${original._id}`);
      const ownOffer = await own.json();
      expect(ownOffer.location[0]).toBeCloseTo(51, 2);
      expect(ownOffer.location[1]).toBeCloseTo(12, 2);
      expect(ownOffer.status).toBe('no');
      const discover = async (types: string[]) => {
        const result = await page.request.get(
          `/api/offers${EUROPE_OFFERS_QUERY}`,
          { params: { filters: JSON.stringify({ types }) } },
        );
        expect(result.ok()).toBeTruthy();
        return (await result.json()).features.find(
          (feature: { properties: { id: string } }) =>
            feature.properties.id === original._id.toString(),
        );
      };
      const meeting = await discover(['meet']);
      expect(meeting.properties).toMatchObject({
        type: 'meet',
        status: 'yes',
        offer: 'meet-yes',
      });
      expect(meeting.geometry.coordinates).not.toEqual([
        ownOffer.location[1],
        ownOffer.location[0],
      ]);
      expect(await discover(['host'])).toBeUndefined();
      for (const [label, status] of [
        ['Maybe', 'maybe'],
        ['No', 'no'],
        ['Yes', 'yes'],
      ] as const) {
        const savedFromProfile = page.waitForResponse(
          response =>
            response.url().endsWith(`/api/offers/${original._id}`) &&
            response.request().method() === 'PUT',
        );
        await page
          .getByRole('radiogroup', { name: 'Are you open to meeting people?' })
          .getByText(label, { exact: true })
          .click();
        expect((await savedFromProfile).ok()).toBeTruthy();
        await page.reload();
        await expect(
          page.getByRole('radio', { name: new RegExp(`^(?:✓ )?${label}$`) }),
        ).toBeChecked();
        if (status !== 'no') expect(await discover(['meet'])).toBeDefined();
        else expect(await discover(['meet'])).toBeUndefined();
        await expect(
          page.locator('.offer-view').getByText('Cannot host currently'),
        ).toBeVisible();
      }
      await page.goto('/offer/host');
      await expect(
        meetingAvailability.getByRole('radio', { name: 'Yes', exact: true }),
      ).toBeChecked();
    } finally {
      // The browser request context may have timed out before cleanup runs.
      const restored = await withE2eDb(db =>
        db.collection('offers').replaceOne({ _id: original._id }, original),
      );
      expect(restored.matchedCount).toBe(1);
    }
  });

  test('hosting sections share one page and location links preserve edits', async ({
    page,
  }) => {
    await page.route('**/api/offers-by/**', route =>
      route.fulfill({ json: [] }),
    );
    await page.goto('/offer/host#location');
    const availability = page.getByRole('region', { name: 'Availability' });
    const descriptionRegion = page.getByRole('region', { name: 'Description' });
    const location = page.getByRole('region', { name: 'Location' });
    await expect(availability).toBeVisible();
    await expect(descriptionRegion).toBeVisible();
    await expect(location).toBeVisible();
    await expect(page.getByRole('tab')).toHaveCount(0);
    await expect(location).toBeInViewport();
    await expect(
      page.getByLabel('Search places', { exact: true }),
    ).toBeVisible();

    await page.goto('/offer/host#availability');
    await expect(availability).toBeInViewport();
    await expect(
      page.getByRole('link', { name: 'Choose a location', exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole('button', { name: 'Save and Exit' }),
    ).toHaveCount(0);
    const description = page.getByLabel(
      'Tell about your home and hosting possibilities',
      { exact: false },
    );
    await description.fill('An unsaved spare room description.');
    let fragmentNavigationPrompted = false;
    const dismissFragmentDialog = async (dialog: Dialog) => {
      fragmentNavigationPrompted = true;
      await dialog.dismiss();
    };
    page.on('dialog', dismissFragmentDialog);
    await page
      .getByRole('link', { name: 'Choose a location', exact: true })
      .click();
    page.off('dialog', dismissFragmentDialog);
    expect(fragmentNavigationPrompted).toBe(false);
    await expect(page).toHaveURL(/\/offer\/host#location$/);
    await expect(location).toBeInViewport();
    await page.goBack();
    await expect(page).toHaveURL(/\/offer\/host#availability$/);
    await expect(description).toHaveValue('An unsaved spare room description.');

    const dialogPromise = page.waitForEvent('dialog');
    const leaveAttempt = page.evaluate(() =>
      window.location.assign('/offer/meet'),
    );
    const leaveDialog = await dialogPromise;
    expect(['beforeunload', 'confirm']).toContain(leaveDialog.type());
    await leaveDialog.dismiss();
    await leaveAttempt.catch(() => {});
    await expect(page).toHaveURL(/\/offer\/host#availability$/);
    await expect(description).toHaveValue('An unsaved spare room description.');
  });

  test('mobile hosting map keeps search and save status accessible', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`/profile/${berlin.username}/accommodation`);
    await page
      .getByRole('link', { name: 'Edit location', exact: true })
      .click();
    await expect(page).toHaveURL(/\/offer\/host#location$/);
    await expect(
      page.getByRole('heading', { name: 'Hosting offer' }),
    ).toBeVisible();
    const search = page.getByLabel('Search places', { exact: true });
    await expect(search).toBeVisible();
    const map = page.locator('.offer-map .offer-location');
    await expect(map).toBeVisible();
    const mapBox = await map.boundingBox();
    const frameBox = await page.locator('.offer-map').boundingBox();
    const searchBox = await search.boundingBox();
    expectPresent(mapBox);
    expectPresent(frameBox);
    expectPresent(searchBox);
    expect(mapBox.height).toBe(frameBox.height);
    expect(frameBox.x).toBeLessThanOrEqual(1);
    expect(frameBox.width).toBeGreaterThanOrEqual(389);
    expect(searchBox.y + searchBox.height).toBeLessThanOrEqual(frameBox.y + 1);
    await expect(page.locator('#offerLocation')).toBeVisible();
    const guidanceFollowsMap = await page.evaluate(() => {
      const map = document.querySelector('#location .offer-map');
      const guidance = document.querySelector('#offerLocation');
      return Boolean(
        map &&
        guidance &&
        map.compareDocumentPosition(guidance) &
          Node.DOCUMENT_POSITION_FOLLOWING,
      );
    });
    expect(guidanceFollowsMap).toBe(true);
    const saveStatus = page.getByText('All changes saved');
    await saveStatus.scrollIntoViewIfNeeded();
    await expect(saveStatus).toBeInViewport();
  });

  test('mobile offer editors persist changes', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/offer/host');
    const description = page.getByLabel(
      'Tell about your home and hosting possibilities',
      { exact: false },
    );
    await expect(description).toBeVisible();
    const originalDescription = await description.inputValue();
    const nextDescription = 'A spare room for visiting members.';
    const savedHost = page.waitForResponse(
      response =>
        response.url().includes('/api/offers/') &&
        response.request().method() === 'PUT',
    );
    await description.fill(nextDescription);
    const hostResponse = await savedHost;
    expect(hostResponse.ok()).toBeTruthy();
    expect(hostResponse.request().postDataJSON().description).toBe(
      nextDescription,
    );
    await expect(page).toHaveURL(/\/offer\/host$/);
    await expect(page.getByText('All changes saved')).toBeVisible();
    await description.fill(originalDescription);
    await expect(page.getByText('All changes saved')).toBeVisible();

    await page.goto('/offer/meet/add');
    const expiry = page.getByLabel('How long should this be visible?');
    const newExpiry = new Date(Date.now() + 14 * 86400000)
      .toISOString()
      .slice(0, 10);
    await captureSection(expiry.locator('../..'), 'meetup-expiry');
    await page.getByRole('button', { name: 'Choose expiry date' }).click();
    await page.getByRole('button', { name: 'Clear date' }).click();
    await expect(page.getByRole('alert')).toHaveText(
      'Please choose a valid expiry date.',
    );
    await expiry.fill(newExpiry);
    await expect(page.getByRole('alert')).toHaveCount(0);
    await page
      .getByPlaceholder('Write here...')
      .fill('A walk with fellow members.');
    await page.getByRole('button', { name: 'Next section' }).click();
    await page.evaluate(() => {
      Reflect.set(Reflect.get(window, 'settings'), 'mapbox', {
        publicKey: 'test-geocoding-token',
      });
    });
    await page.route('https://api.mapbox.com/geocoding/**', route =>
      route.fulfill({
        contentType: 'application/json',
        body: JSON.stringify({
          features: [
            { id: 'place.example', text: 'Example town', center: [-7, 35] },
          ],
        }),
      }),
    );
    await page
      .getByLabel('Search places', { exact: true })
      .fill('Example town');
    await page.getByRole('button', { name: 'Example town' }).click();
    const savedMeet = page.waitForResponse(
      response =>
        response.url().endsWith('/api/offers') &&
        response.request().method() === 'POST',
    );
    await page.getByRole('button', { name: 'Finish editing and save' }).click();
    const meetResponse = await savedMeet;
    expect(meetResponse.ok()).toBeTruthy();
    expect(meetResponse.request().postDataJSON().validUntil).toBe(
      `${newExpiry}T23:59:59.999Z`,
    );
    const memberId = await fetchUserIdByUsername(page.request, berlin.username);
    const [meeting] = await findOffersByUser(memberId, {
      type: 'meet',
      description: 'A walk with fellow members.',
    });
    await page.request.delete(`/api/offers/${meeting._id}`, {
      headers: { 'X-Trustroots-Request': '1' },
    });
  });

  test('new meeting offer requires a chosen location', async ({ page }) => {
    await page.goto('/offer/meet/add');
    await page.getByPlaceholder('Write here...').fill('A meeting in the park.');
    await page.getByRole('button', { name: 'Next section' }).click();

    const finish = page.getByRole('button', {
      name: 'Finish editing and save',
    });
    await expect(finish).toBeDisabled();
    await expect(
      page
        .getByRole('status')
        .filter({ hasText: 'Search for a place or move the map' }),
    ).toContainText('Search for a place or move the map');
    await page.getByRole('button', { name: 'Zoom in' }).click();
    await expect(finish).toBeDisabled();

    await page.evaluate(() => {
      Reflect.set(Reflect.get(window, 'settings'), 'mapbox', {
        publicKey: 'test-geocoding-token',
      });
    });
    await page.route('https://api.mapbox.com/geocoding/**', route =>
      route.fulfill({
        contentType: 'application/json',
        body: JSON.stringify({
          features: [
            { id: 'place.example', text: 'Example town', center: [-7, 35] },
          ],
        }),
      }),
    );
    await page
      .getByLabel('Search places', { exact: true })
      .fill('Example town');
    await page.getByRole('button', { name: 'Example town' }).click();
    await expect(finish).toBeEnabled();

    const saved = page.waitForResponse(
      response =>
        response.url().endsWith('/api/offers') &&
        response.request().method() === 'POST',
    );
    await finish.click();
    const response = await saved;
    expect(response.ok()).toBeTruthy();
    const [latitude, longitude] = response.request().postDataJSON().location;
    expect(latitude).toBeCloseTo(35, 1);
    expect(longitude).toBeCloseTo(-7, 1);

    const memberId = await fetchUserIdByUsername(page.request, berlin.username);
    const [meeting] = await findOffersByUser(memberId, {
      type: 'meet',
      description: 'A meeting in the park.',
    });
    const remove = await page.request.delete(`/api/offers/${meeting._id}`, {
      headers: { 'X-Trustroots-Request': '1' },
    });
    expect(remove.ok()).toBeTruthy();
  });

  test('meeting device location stays a draft until the member saves', async ({
    page,
  }, testInfo) => {
    annotateFeature(testInfo, 'offers.meet-create-edit-delete', [
      'Meeting device location updates the draft coordinates.',
      'The meeting is persisted only after Save and Exit.',
    ]);
    await mockDeviceLocation(page, -23.55, -46.63);
    await page.goto('/offer/meet/add');
    await page
      .getByPlaceholder('Write here...')
      .fill('A fictional meeting near the harbour.');
    await page.getByRole('button', { name: 'Next section' }).click();

    const map = page.locator('.offer-map .offer-location');
    await expect(map).toBeVisible();
    const locate = page.getByRole('button', {
      name: 'Use my location',
      exact: true,
    });
    await expect(locate).toBeVisible();
    await expect
      .poll(() => page.evaluate(() => window.__deviceLocationRequests))
      .toBe(0);
    let saves = 0;
    const countSave = (request: Request) => {
      if (
        request.url().endsWith('/api/offers') &&
        request.method() === 'POST'
      ) {
        saves += 1;
      }
    };
    page.on('request', countSave);

    await locate.click();
    await expect(map).toHaveAttribute('data-map-latitude', '-23.55');
    await expect(map).toHaveAttribute('data-map-longitude', '-46.63');
    const finish = page.getByRole('button', {
      name: 'Finish editing and save',
    });
    await expect(finish).toBeEnabled();
    expect(saves).toBe(0);

    const saved = page.waitForResponse(
      response =>
        response.url().endsWith('/api/offers') &&
        response.request().method() === 'POST',
    );
    await finish.click();
    const response = await saved;
    page.off('request', countSave);
    expect(response.ok()).toBeTruthy();
    expect(response.request().postDataJSON().location).toEqual([
      -23.55, -46.63,
    ]);

    const memberId = await fetchUserIdByUsername(page.request, berlin.username);
    const [meeting] = await findOffersByUser(memberId, {
      type: 'meet',
      description: 'A fictional meeting near the harbour.',
    });
    expect(meeting.location).toEqual([-23.55, -46.63]);
    const remove = await page.request.delete(`/api/offers/${meeting._id}`, {
      headers: { 'X-Trustroots-Request': '1' },
    });
    expect(remove.ok()).toBeTruthy();
  });

  test('hosting device location saves automatically', async ({
    page,
  }, testInfo) => {
    annotateFeature(testInfo, 'offers.host', [
      'Hosting device location updates the editable coordinates.',
      'The hosting offer persists a selected location automatically.',
    ]);
    const memberId = await fetchUserIdByUsername(page.request, berlin.username);
    const [originalOffer] = await findOffersByUser(memberId, { type: 'host' });
    await mockDeviceLocation(page, 0, 0);
    await page.goto('/offer/host#location');
    await expect(
      page.getByRole('region', { name: 'Location' }),
    ).toBeInViewport();
    await expect(page.getByRole('tab')).toHaveCount(0);

    const map = page.locator('.offer-map .offer-location');
    const locate = page.getByRole('button', {
      name: 'Use my location',
      exact: true,
    });
    await expect(locate).toBeVisible();
    await expect
      .poll(() => page.evaluate(() => window.__deviceLocationRequests))
      .toBe(0);
    const saved = page.waitForResponse(
      response =>
        response.url().includes('/api/offers/') &&
        response.request().method() === 'PUT',
    );
    await locate.click();
    await expect(map).toHaveAttribute('data-map-latitude', '0');
    await expect(map).toHaveAttribute('data-map-longitude', '0');
    const response = await saved;
    await expect(page.getByText('All changes saved')).toBeVisible();
    await page.screenshot({
      path: testInfo.outputPath('device-location-host-desktop.png'),
    });
    expect(response.ok()).toBeTruthy();
    expect(response.request().postDataJSON().location).toEqual([0, 0]);
    const [savedOffer] = await findOffersByUser(memberId, { type: 'host' });
    expect(savedOffer.location).toEqual([0, 0]);

    const restore = await page.request.put(`/api/offers/${originalOffer._id}`, {
      data: { location: originalOffer.location },
    });
    expect(restore.ok()).toBeTruthy();
  });

  test('mobile hosting editor exposes the device location action', async ({
    page,
  }, testInfo) => {
    annotateFeature(testInfo, 'offers.host', [
      'The hosting location editor keeps device location reachable on mobile.',
    ]);
    const memberId = await fetchUserIdByUsername(page.request, berlin.username);
    const [originalOffer] = await findOffersByUser(memberId, { type: 'host' });
    await page.setViewportSize({ width: 390, height: 844 });
    await mockDeviceLocation(page, 0, 0);
    await page.goto('/offer/host#location');
    await expect(
      page.getByRole('region', { name: 'Location' }),
    ).toBeInViewport();
    const locate = page.getByRole('button', {
      name: 'Use my location',
      exact: true,
    });
    await expect(locate).toBeVisible();
    await expect(locate).toBeInViewport();
    await locate.click();
    await expect(page.locator('.offer-map .offer-location')).toHaveAttribute(
      'data-map-latitude',
      '0',
    );
    await expect(page.getByText('All changes saved')).toBeVisible();
    const restore = await page.request.put(`/api/offers/${originalOffer._id}`, {
      data: { location: originalOffer.location },
    });
    expect(restore.ok()).toBeTruthy();
    await page.screenshot({
      path: testInfo.outputPath('device-location-host-mobile.png'),
    });
  });

  test('hosting location follows place searches and map dragging', async ({
    page,
  }) => {
    const memberId = await fetchUserIdByUsername(page.request, berlin.username);
    const [originalOffer] = await findOffersByUser(memberId, { type: 'host' });
    await page.goto('/offer/host#location');
    await expect(page.getByRole('tab')).toHaveCount(0);
    const availability = page.getByRole('region', { name: 'Availability' });
    const descriptionSection = page.getByRole('region', {
      name: 'Description',
    });
    await expect(availability).toBeVisible();
    await expect(descriptionSection).toBeVisible();
    await expect(
      descriptionSection.getByRole('checkbox', { name: /my circles/ }),
    ).toBeVisible();
    await expect(descriptionSection.getByRole('spinbutton')).toBeVisible();
    await expect(
      page.getByRole('region', { name: 'Location' }),
    ).toBeInViewport();
    await page
      .getByRole('radiogroup', { name: 'Can you host?' })
      .getByText('Maybe', { exact: true })
      .click();
    await page
      .getByRole('radiogroup', { name: 'Are you open to meeting people?' })
      .getByText('Yes', { exact: true })
      .click();
    const description = page.getByLabel(
      'Tell about your home and hosting possibilities',
      { exact: false },
    );
    const nextDescription = 'A fictional room saved with availability.';
    await description.fill(nextDescription);
    await page.evaluate(() => {
      Reflect.set(Reflect.get(window, 'settings'), 'mapbox', {
        publicKey: 'test-geocoding-token',
      });
    });
    await page.route('https://api.mapbox.com/geocoding/**', route =>
      route.fulfill({
        contentType: 'application/json',
        body: JSON.stringify({
          features: [
            { id: 'place.example', text: 'Example town', center: [-7, 35] },
          ],
        }),
      }),
    );
    await page
      .getByLabel('Search places', { exact: true })
      .fill('Example town');
    await page.getByRole('button', { name: 'Example town' }).click();
    await expect(page.getByText('All changes saved')).toBeVisible();
    const map = page.locator('.offer-map .offer-location');
    await expect(map).toBeVisible();
    await map.scrollIntoViewIfNeeded();
    const box = await map.boundingBox();
    expectPresent(box);
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    const saved = page.waitForResponse(
      response =>
        response.url().includes('/api/offers/') &&
        response.request().method() === 'PUT',
    );
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2 + 100, box.y + box.height / 2, {
      steps: 10,
    });
    await page.mouse.up();
    await expect
      .poll(async () => Number(await map.getAttribute('data-map-longitude')))
      .toBeLessThan(-7.001);
    const response = await saved;
    await page.request.put(response.url(), {
      data: {
        status: originalOffer.status,
        meetingStatus: originalOffer.meetingStatus ?? 'not-set',
        description: originalOffer.description,
        location: originalOffer.location,
      },
    });
    expect(response.ok()).toBeTruthy();
    expect(response.request().postDataJSON()).toMatchObject({
      status: 'maybe',
      meetingStatus: 'yes',
      description: nextDescription,
    });
    const [latitude, longitude] = response.request().postDataJSON().location;
    expect(latitude).toBeCloseTo(35, 1);
    expect(longitude).toBeCloseTo(-7, 1);
    expect(Math.abs(longitude + 7)).toBeGreaterThan(0.001);
  });

  for (const viewport of [
    { name: 'desktop', width: 1280, height: 900 },
    { name: 'mobile', width: 390, height: 844 },
  ]) {
    test(`hosting map stays aligned after resizing on ${viewport.name}`, async ({
      page,
    }, testInfo) => {
      annotateFeature(testInfo, 'profile.edit-locations', [
        'Hosting map renders on the offer page.',
        'The map canvas stays aligned after resizing.',
      ]);
      await page.setViewportSize(viewport);
      await page.goto('/offer/host#location');
      const map = page.locator('.offer-map .offer-location');
      const overlay = page.locator('.offer-location-overlay');

      async function expectAlignedMap() {
        await expect(map).toBeVisible();
        await expect(map.locator('.maplibregl-canvas')).toBeVisible();
        await expect
          .poll(async () => {
            const mapBox = await map.boundingBox();
            const overlayBox = await overlay.boundingBox();
            const canvasBox = await map
              .locator('.maplibregl-canvas')
              .boundingBox();
            if (!mapBox || !overlayBox || !canvasBox) return false;
            return (
              Math.abs(mapBox.height - overlayBox.height) < 1 &&
              Math.abs(mapBox.y - overlayBox.y) < 1 &&
              (['x', 'y', 'width', 'height'] as const).every(
                key => Math.abs(canvasBox[key] - mapBox[key]) < 1,
              )
            );
          })
          .toBe(true);
      }

      await expectAlignedMap();
      await page.setViewportSize({
        width: viewport.width - 30,
        height: viewport.height - 60,
      });
      await expectAlignedMap();
    });
  }

  test('hosting location can be chosen on the Leaflet map without WebGL2', async ({
    page,
  }, testInfo) => {
    annotateFeature(testInfo, 'offers.host', [
      'A browser without WebGL2 chooses the hosting location on a Leaflet map.',
    ]);
    await prepareRasterMap(page, true);
    await page.goto('/offer/host#location');
    const surface = page.locator('.offer-map .leaflet-container');
    await expect(surface).toBeVisible();
    await expect(page.locator('.offer-map .maplibregl-canvas')).toHaveCount(0);
    await surface.click({ position: { x: 40, y: 40 } });
    await expect(
      page.locator('.offer-map .leaflet-overlay-pane path'),
    ).toHaveCount(1);
    await expect(
      page.getByRole('button', { name: 'Use my location', exact: true }),
    ).toBeVisible();
  });

  test('map search resolves bounding boxes, offers, and circle filters', async ({
    page,
    request,
  }, testInfo) => {
    annotateFeature(testInfo, 'search.map', [
      'Search map loads for a signed-in member.',
      'Location bounding-box query returns seeded offers.',
      'Offer deep-link query resolves the selected offer.',
      'Circle filter query resolves the selected circle.',
      'The circle filters list only the signed-in member’s circles.',
      'A shared circle filter is shown and can be removed even when the member has not joined the circle.',
    ]);

    await page.goto('/search');
    await expect(page).toHaveURL(/\/search/);
    await page.getByRole('tab', { name: 'Filters' }).click();

    const circleFilters = page.getByRole('group', {
      name: 'Filter by circles',
    });
    const circleSwitches = circleFilters.locator('label');
    const hitchhikers = circleSwitches.filter({ hasText: /^Hitchhikers$/ });
    const cyclists = circleSwitches.filter({ hasText: /^Cyclists$/ });
    const myCircles = circleSwitches.filter({
      hasText: 'Show only members from my circles',
    });
    await expect(hitchhikers).toBeVisible();
    await expect(cyclists).toBeVisible();
    await expect(circleSwitches).toHaveCount(3);
    await expect(myCircles.locator('input')).not.toBeChecked();
    await myCircles.click();
    await expect(hitchhikers.locator('input')).toBeChecked();
    await expect(cyclists.locator('input')).toBeChecked();

    const offers = await request.get(`/api/offers${EUROPE_OFFERS_QUERY}`);
    expect(offers.ok()).toBeTruthy();
    expect((await offers.json()).features.length).toBeGreaterThan(0);

    const berlinId = await fetchUserIdByUsername(request, berlin.username);
    const [hostOffer] = await findOffersByUser(berlinId, { type: 'host' });
    const offer = await request.get(`/api/offers/${hostOffer._id}`);
    expect(offer.ok()).toBeTruthy();
    expect((await offer.json()).type).toBe('host');

    const tribe = await request.get('/api/tribes/hitchhikers');
    expect(tribe.ok()).toBeTruthy();
    expect((await tribe.json()).label).toBe('Hitchhikers');

    await page.goto('/search?tribe=naturists');
    await page.getByRole('tab', { name: 'Filters' }).click();
    const removeNaturists = circleFilters.getByRole('button', {
      name: 'Remove circle filter for Naturists',
    });
    await expect(removeNaturists).toBeVisible();
    await expect(
      circleFilters.getByRole('checkbox', { name: 'Naturists' }),
    ).toHaveCount(0);
    await removeNaturists.click();
    await expect(removeNaturists).toHaveCount(0);
    await expect(page).toHaveURL(url => !url.searchParams.has('tribe'));
  });

  test('signed-in members can open the Naturists circle', async ({
    page,
    request,
  }, testInfo) => {
    annotateFeature(testInfo, 'circles.member-only', [
      'Signed-in member can discover and open the Naturists circle.',
    ]);

    const catalogueResponse = await request.get('/api/tribes', {
      params: { limit: 150 },
    });
    expect(catalogueResponse.ok()).toBeTruthy();
    expect(
      (await catalogueResponse.json()).some(
        (circle: { slug: string }) => circle.slug === 'naturists',
      ),
    ).toBe(true);

    const detailResponse = await request.get('/api/tribes/naturists');
    expect(detailResponse.ok()).toBeTruthy();
    expect((await detailResponse.json()).label).toBe('Naturists');

    await page.goto('/circles/naturists');
    await expect(
      page.locator('h2.tribe-title', { hasText: 'Naturists' }).first(),
    ).toBeVisible();
  });

  test('map search remembers the filter for hosts who can accommodate multiple guests', async ({
    page,
    request,
  }, testInfo) => {
    annotateFeature(testInfo, 'search.map', [
      'The guest capacity filter finds hosts for two or more guests and is restored from saved and shared searches.',
    ]);
    const soloHost = createUser({ firstName: 'Avery', lastName: 'Birch' });
    const { _id: soloHostId } = await registerViaApi(request, soloHost);

    try {
      await updateUserByUsername(soloHost.username, {
        $set: { public: true, seen: new Date() },
      });
      const soloOffer = await withE2eDb(db =>
        db.collection('offers').insertOne({
          user: objectId(soloHostId),
          type: 'host',
          status: 'yes',
          maxGuests: 1,
          description: 'A spare bed for one guest.',
          showOnlyInMyCircles: false,
          location: [52.53, 13.41],
          locationFuzzy: [52.53, 13.41],
        }),
      );
      const [groupOffer] = await findOffersByUser(berlin.id, { type: 'host' });
      expectPresent(groupOffer);
      const searchResults = async (enabled: boolean) => {
        const response = await page.waitForResponse(candidate => {
          const url = new URL(candidate.url());
          const filters = JSON.parse(url.searchParams.get('filters') || '{}');
          return (
            url.pathname === '/api/offers' &&
            url.searchParams.get('view') === 'map' &&
            (filters.multipleGuests === true) === enabled
          );
        });
        expect(response.ok()).toBeTruthy();
        return (await response.json()).features.map(
          (feature: { properties: { id: string } }) => feature.properties.id,
        );
      };

      await routeOfflineMapStyle(page);
      await seedMapState(page);
      const initialResults = searchResults(false);
      await page.goto('/search');
      const filter = page.getByRole('checkbox', {
        name: 'Hosts who can accommodate 2+ guests',
      });
      await expect(filter).not.toBeChecked();
      expect(await initialResults).toContain(soloOffer.insertedId.toString());

      const filteredResults = searchResults(true);
      await filter.check();
      const ids = await filteredResults;
      expect(ids).toContain(groupOffer._id.toString());
      expect(ids).not.toContain(soloOffer.insertedId.toString());
      const sharedSearch = page.url();

      await page.goto('/search');
      await expect(filter).toBeChecked();
      const clearedResults = searchResults(false);
      await filter.uncheck();
      expect(await clearedResults).toContain(soloOffer.insertedId.toString());

      await page.goto(sharedSearch);
      await expect(filter).toBeChecked();
    } finally {
      await withE2eDb(async db => {
        await db
          .collection('offers')
          .deleteMany({ user: objectId(soloHostId) });
        await db.collection('users').deleteOne({ _id: objectId(soloHostId) });
      });
    }
  });

  test('hosts can offer volunteering and members can find them with a saved filter', async ({
    baseURL,
    browser,
    page,
  }, testInfo) => {
    annotateFeature(testInfo, 'offers.host', [
      'A host can save and remove the volunteering option without changing their description.',
    ]);
    annotateFeature(testInfo, 'search.map', [
      'Hosts, meetings and volunteering can be combined, and volunteering-only search persists.',
    ]);
    const host = createUser({ firstName: 'Rowan', lastName: 'Meadow' });
    const hostContext = await createIsolatedContext(browser, baseURL);
    const { _id: hostId } = await registerViaApi(hostContext.request, host);
    const description =
      'Short visits are welcome. For longer stays, we can arrange help in the garden.';

    try {
      await updateUserByUsername(host.username, {
        $set: { public: true, seen: new Date() },
      });
      const hostPage = await hostContext.newPage();
      await routeOfflineMapStyle(hostContext);
      await signInViaApi(hostPage, hostContext.request, host);
      const created = await hostContext.request.post('/api/offers', {
        data: {
          type: 'host',
          status: 'yes',
          description,
          location: [52.52, 13.405],
        },
      });
      expect(created.ok()).toBeTruthy();
      const [offer] = await findOffersByUser(hostId, { type: 'host' });
      expectPresent(offer);
      const volunteering = hostPage.getByRole('checkbox', {
        name: 'Volunteering: can your guests help you with something?',
      });
      const saveOffer = async () => {
        await expect(hostPage.getByText('All changes saved')).toBeVisible();
        await expect(hostPage).toHaveURL(/\/offer\/host$/);
      };

      await hostPage.goto('/offer/host');
      await expect(volunteering).not.toBeChecked();
      await volunteering.check();
      await saveOffer();
      await hostPage.goto(`/profile/${host.username}/accommodation`);
      await expect(
        hostPage.getByText('Offers volunteering', { exact: true }),
      ).toBeVisible();
      await expect(
        hostPage.getByText(description, { exact: true }),
      ).toBeVisible();
      await hostPage.goto('/offer/host');
      await expect(volunteering).toBeChecked();

      await seedMapState(page);
      await page.goto('/search');
      const filter = page.getByRole('checkbox', {
        name: 'Offers volunteering',
      });
      const volunteeringSearch = () =>
        page.waitForResponse(response => {
          const url = new URL(response.url());
          return (
            url.pathname === '/api/offers' &&
            JSON.parse(url.searchParams.get('filters') || '{}').volunteering ===
              true
          );
        });
      const volunteerId = offer._id.toString();
      const meetingId = await withE2eDb(async db => {
        await db
          .collection('offers')
          .updateOne({ _id: offer._id }, { $set: { meetingStatus: 'yes' } });
        const result = await db.collection('offers').insertOne({
          user: objectId(hostId),
          type: 'meet',
          status: 'yes',
          location: [52.53, 13.41],
          locationFuzzy: [52.53, 13.41],
          showOnlyInMyCircles: false,
        });
        return result.insertedId.toString();
      });
      const combined = volunteeringSearch();
      await filter.check();
      const combinedResponse = await combined;
      expect(combinedResponse.ok()).toBeTruthy();
      const combinedIds = (await combinedResponse.json()).features.map(
        (feature: { properties: { id: string } }) => feature.properties.id,
      );
      const [ordinaryHostOffer] = await findOffersByUser(berlin.id, {
        type: 'host',
      });
      expectPresent(ordinaryHostOffer);
      const ordinaryHostId = ordinaryHostOffer._id.toString();
      expect(combinedIds).toContain(ordinaryHostId);
      expect(combinedIds).toContain(meetingId);
      expect(
        combinedIds.filter((id: string) => id === volunteerId),
      ).toHaveLength(1);
      await expect(filter).toHaveAccessibleDescription('Map results 1');

      const hosts = page.getByRole('checkbox', { name: 'Hosts', exact: true });
      const meetings = page.getByRole('checkbox', {
        name: 'Meetings',
        exact: true,
      });
      const countId = await meetings.getAttribute('aria-describedby');
      expectPresent(countId);
      const count = await page.locator(`[id="${countId}"]`).innerText();
      expect(count).toMatch(/^Map results [1-9]/);
      await page.getByRole('tab', { name: 'Results' }).click();
      await page.getByRole('checkbox', { name: 'Can host only' }).check();
      await page.getByRole('tab', { name: 'Filters' }).click();
      await expect(meetings).not.toBeChecked();
      await expect(meetings).toHaveAccessibleDescription('');
      await captureSection(
        page.getByRole('group', { name: 'Map content' }),
        'map-can-host-only',
      );
      await meetings.check();
      await expect(meetings).toHaveAccessibleDescription(count);
      await hosts.uncheck();
      await expect(filter).toBeChecked();
      await expect(meetings).toBeChecked();
      await expect(meetings).toHaveAccessibleDescription(count);
      const volunteeringOnly = page.waitForResponse(response => {
        const url = new URL(response.url());
        const filters = JSON.parse(url.searchParams.get('filters') || '{}');
        return (
          url.pathname === '/api/offers' &&
          filters.volunteering === true &&
          filters.types?.length === 0
        );
      });
      await meetings.uncheck();
      const filteredResponse = await volunteeringOnly;
      expect(filteredResponse.ok()).toBeTruthy();
      const filteredIds = (await filteredResponse.json()).features.map(
        (feature: { properties: { id: string } }) => feature.properties.id,
      );
      expect(filteredIds).toContain(volunteerId);
      expect(filteredIds).not.toContain(ordinaryHostId);
      expect(filteredIds).not.toContain(meetingId);
      await expect(filter).toBeDisabled();
      await page.getByRole('tab', { name: 'Results' }).click();
      const hostResult = page
        .getByRole('list', { name: 'Visible search results' })
        .getByRole('button', { name: /Rowan Meadow/ });
      await expect(hostResult).toBeVisible();
      await hostResult.click();
      await expect(
        page.locator('.search-result').getByText('Offers volunteering', {
          exact: true,
        }),
      ).toBeVisible();

      await page.goto('/search');
      await expect(filter).toBeChecked();
      await expect(hosts).not.toBeChecked();
      await expect(meetings).not.toBeChecked();
      await volunteering.uncheck();
      await saveOffer();
      const afterRemoval = volunteeringSearch();
      await page.reload();
      const afterRemovalResponse = await afterRemoval;
      expect(afterRemovalResponse.ok()).toBeTruthy();
      expect(
        (await afterRemovalResponse.json()).features.map(
          (feature: { properties: { id: string } }) => feature.properties.id,
        ),
      ).not.toContain(offer._id.toString());

      await hosts.check();
      await filter.uncheck();
      await page.getByRole('tab', { name: 'Results' }).click();
      await expect(hostResult).toBeVisible();
    } finally {
      await hostContext.close();
      await withE2eDb(async db => {
        await db.collection('offers').deleteMany({ user: objectId(hostId) });
        await db.collection('users').deleteOne({ _id: objectId(hostId) });
      });
    }
  });

  test('host offers can be created, updated, listed, and removed', async ({
    page,
    request,
  }, testInfo) => {
    annotateFeature(testInfo, 'offers.host', [
      'Member can create/update a host offer.',
      'Host offer visibility appears in profile/search.',
      'Member can remove or disable a host offer.',
    ]);

    const berlinId = await fetchUserIdByUsername(request, berlin.username);
    const createdAfter = new Date();
    const create = await page.request.post('/api/offers', {
      data: {
        type: 'host',
        status: 'maybe',
        description: 'E2E host offer created from feature coverage.',
        maxGuests: 1,
        location: [52.52, 13.405],
      },
    });
    expect(create.ok()).toBeTruthy();

    const [createdOffer] = await findOffersByUser(berlinId, {
      type: 'host',
      createdAt: { $gte: createdAfter },
    });
    expect(createdOffer).toBeTruthy();
    expectPresent(createdOffer);

    const listed = await page.request.get(`/api/offers-by/${berlinId}`, {
      params: { types: 'host' },
    });
    expect(listed.ok()).toBeTruthy();
    expect(
      (await listed.json()).some(
        (offer: { type: string }) => offer.type === 'host',
      ),
    ).toBe(true);

    const update = await page.request.put(`/api/offers/${createdOffer._id}`, {
      data: {
        status: 'yes',
        description: 'E2E host offer updated from feature coverage.',
        maxGuests: 2,
        location: [52.52, 13.405],
      },
    });
    expect(update.ok()).toBeTruthy();

    const remove = await page.request.delete(
      `/api/offers/${createdOffer._id}`,
      { headers: { 'X-Trustroots-Request': '1' } },
    );
    expect(remove.ok()).toBeTruthy();
  });

  test('hosts can limit search visibility to members in their circles', async ({
    baseURL,
    browser,
    page,
    request,
  }, testInfo) => {
    annotateFeature(testInfo, 'offers.host', [
      'Host can limit search visibility to members sharing a circle.',
    ]);

    const aliceId = await fetchUserIdByUsername(request, alice.username);
    const [aliceOffer] = await findOffersByUser(aliceId, { type: 'host' });
    expect(aliceOffer).toBeTruthy();
    expectPresent(aliceOffer);

    const circles = await request.get('/api/tribes', {
      params: { limit: 150 },
    });
    expect(circles.ok()).toBeTruthy();
    const families = (await circles.json()).find(
      (circle: { label: string }) => circle.label === 'Families',
    );
    expect(families).toBeTruthy();
    expectPresent(families);

    const hostContext = await browser.newContext({ baseURL });
    const hostPage = await hostContext.newPage();
    let joinedFamilies = false;

    try {
      await signInViaApi(hostPage, hostContext.request, alice);
      await hostPage.goto('/offer/host');

      const circleOnly = hostPage.getByLabel(
        'People that are not in any of my circles should not find me.',
      );
      await expect(circleOnly).toBeVisible();
      const saved = hostPage.waitForResponse(
        response =>
          response.url().endsWith(`/api/offers/${aliceOffer._id}`) &&
          response.request().method() === 'PUT',
      );
      await circleOnly.check();
      expect((await saved).ok()).toBeTruthy();

      const withoutSharedCircle = await request.get(
        `/api/offers${EUROPE_OFFERS_QUERY}`,
      );
      expect(withoutSharedCircle.ok()).toBeTruthy();
      expect(
        (await withoutSharedCircle.json()).features.map(
          (feature: { properties: { id: string } }) => feature.properties.id,
        ),
      ).not.toContain(aliceOffer._id.toString());

      const join = await page.request.post(
        `/api/users/memberships/${families._id}`,
        { headers: { 'X-Trustroots-Request': '1' } },
      );
      expect(join.ok()).toBeTruthy();
      joinedFamilies = true;

      const withSharedCircle = await request.get(
        `/api/offers${EUROPE_OFFERS_QUERY}`,
      );
      expect(withSharedCircle.ok()).toBeTruthy();
      expect(
        (await withSharedCircle.json()).features.map(
          (feature: { properties: { id: string } }) => feature.properties.id,
        ),
      ).toContain(aliceOffer._id.toString());
    } finally {
      if (joinedFamilies) {
        await page.request.delete(`/api/users/memberships/${families._id}`, {
          headers: { 'X-Trustroots-Request': '1' },
        });
      }

      await hostContext.request.put(`/api/offers/${aliceOffer._id}`, {
        data: {
          status: aliceOffer.status,
          description: aliceOffer.description,
          noOfferDescription: aliceOffer.noOfferDescription,
          maxGuests: aliceOffer.maxGuests,
          location: aliceOffer.location,
          showOnlyInMyCircles: aliceOffer.showOnlyInMyCircles,
        },
      });
      await hostContext.close();
    }
  });

  test('meet offers can be listed, created, edited, expired, and deleted', async ({
    page,
    request,
  }, testInfo) => {
    annotateFeature(testInfo, 'offers.meet-list', [
      'Existing meet offers are listed with edit links.',
    ]);
    annotateFeature(testInfo, 'offers.meet-create-edit-delete', [
      'Meet offer add form loads.',
      'Valid meet offer can be created.',
      'Existing meet offer can be edited.',
      'Expired meet offer behavior is visible.',
      'Meet offer can be deleted.',
    ]);

    await page.goto('/offer/meet/add');
    await expect(page).toHaveURL(/\/offer\/meet\/add/);
    await expect(
      page.getByRole('heading', { name: /what is this about/i }),
    ).toBeVisible();

    const aliceId = await fetchUserIdByUsername(request, alice.username);
    const aliceMeetOffers = await page.request.get(
      `/api/offers-by/${aliceId}`,
      {
        params: { types: 'meet' },
      },
    );
    expect(aliceMeetOffers.ok()).toBeTruthy();
    expect((await aliceMeetOffers.json()).length).toBeGreaterThan(0);

    const validUntil = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
    const create = await page.request.post('/api/offers', {
      data: {
        type: 'meet',
        description: 'E2E meet offer created from feature coverage.',
        location: [51.5, -0.1],
        validUntil,
      },
    });
    expect(create.ok()).toBeTruthy();

    const berlinId = await fetchUserIdByUsername(request, berlin.username);
    const [createdOffer] = await findOffersByUser(berlinId, {
      type: 'meet',
      description: /E2E meet offer created/,
    });
    expect(createdOffer).toBeTruthy();
    expectPresent(createdOffer);

    const read = await page.request.get(`/api/offers/${createdOffer._id}`);
    expect(read.ok()).toBeTruthy();

    const update = await page.request.put(`/api/offers/${createdOffer._id}`, {
      data: {
        description: 'E2E meet offer updated from feature coverage.',
        location: [51.51, -0.11],
        validUntil,
      },
    });
    expect(update.ok()).toBeTruthy();

    const expiredBobOffers = await findOffersByUser(
      SEEDED_RELATIONSHIP_MEMBERS.bob.id,
      { type: 'meet' },
    );
    expect(
      expiredBobOffers.some(
        offer =>
          offer.validUntil !== undefined && offer.validUntil < new Date(),
      ),
    ).toBe(true);

    const remove = await page.request.delete(
      `/api/offers/${createdOffer._id}`,
      { headers: { 'X-Trustroots-Request': '1' } },
    );
    expect(remove.ok()).toBeTruthy();
  });

  test('offer parent redirects and circle membership can be changed', async ({
    browser,
    baseURL,
    page,
    request,
  }, testInfo) => {
    annotateFeature(testInfo, 'offers.legacy-parent-redirect', [
      '/offer redirects to /offer/host.',
    ]);
    annotateFeature(testInfo, 'circles.join-leave', [
      'Circle overview remains vertically scrollable on a mobile viewport.',
      'Member can join a circle from its overview page.',
      'Member can leave a joined circle.',
      'Membership updates are reflected on profile and circle list.',
    ]);

    await page.goto('/offer');
    await expect(page).toHaveURL(/\/offer\/host/);

    const tribes = await request.get('/api/tribes', {
      params: { limit: 150 },
    });
    expect(tribes.ok()).toBeTruthy();
    const hitchhikers = (await tribes.json()).find(
      (tribe: { label: string }) => tribe.label === 'Hitchhikers',
    );
    expect(hitchhikers).toBeTruthy();
    expectPresent(hitchhikers);

    const throwaway = createUser();
    const context = await createIsolatedContext(browser, baseURL, {
      hasTouch: true,
      isMobile: true,
      viewport: { width: 375, height: 500 },
    });
    const memberPage = await context.newPage();

    try {
      await registerViaApi(context.request, throwaway);
      await signInViaApi(memberPage, context.request, throwaway);

      await memberPage.goto('/circles');
      const circleGrid = memberPage.locator('.tribes-grid').filter({
        has: memberPage.getByRole('link', { name: /^Hitchhikers/ }),
      });
      const hitchhikersCard = circleGrid
        .locator('.tribe')
        .filter({ hasText: 'Hitchhikers' });
      const hitchhikersLink = hitchhikersCard.getByRole('link', {
        name: /Hitchhikers/,
      });

      await expect(hitchhikersLink).toBeVisible();
      await expect(circleGrid).toHaveCSS('overflow', 'visible');
      await expect(hitchhikersLink).toHaveCSS('touch-action', 'pan-y');

      const scrollBeforeSwipe = await memberPage.evaluate(() => window.scrollY);
      await swipeUpFrom(memberPage, hitchhikersLink);
      await expect
        .poll(() => memberPage.evaluate(() => window.scrollY))
        .toBeGreaterThan(scrollBeforeSwipe);

      await memberPage.goto('/circles/hitchhikers');
      const scrollingOverview = memberPage.locator('.tribe-header-info');
      await expect(scrollingOverview).toBeVisible();
      await expect(scrollingOverview).toHaveCSS('overflow-y', 'auto');
      await expect(scrollingOverview).toHaveCSS('touch-action', 'pan-y');
      const documentScrollBeforeJoin = await memberPage.evaluate(
        () => window.scrollY,
      );
      await swipeUpFrom(memberPage, scrollingOverview);
      await expect
        .poll(() => memberPage.evaluate(() => window.scrollY))
        .toBeGreaterThan(documentScrollBeforeJoin);

      const scrollingOverviewJoinButton =
        memberPage.locator('button.tribe-join');
      await expect(scrollingOverviewJoinButton).toHaveAttribute(
        'aria-label',
        /Join \(/i,
      );
      await scrollingOverviewJoinButton.click();
      const joinResponse = memberPage.waitForResponse(
        response =>
          response
            .url()
            .includes(`/api/users/memberships/${hitchhikers._id}`) &&
          response.request().method() === 'POST',
      );
      await memberPage
        .getByRole('dialog', { name: 'Join Hitchhikers' })
        .getByRole('button', { name: 'Join circle', exact: true })
        .click();
      expect((await joinResponse).ok()).toBeTruthy();
      await expect(scrollingOverviewJoinButton).toHaveClass(
        /tribe-join-active/,
      );
      await expect(scrollingOverviewJoinButton).toHaveAttribute(
        'aria-label',
        /Leave circle/i,
      );
      await expect(scrollingOverviewJoinButton).toContainText(
        "You're a member",
      );
      await expect(scrollingOverviewJoinButton).toHaveClass(
        /circle-membership-active/,
      );
      await expect(scrollingOverviewJoinButton).not.toHaveCSS(
        'background-color',
        'rgb(255, 255, 255)',
      );
      await memberPage.goto('/circles/hitchhikers');

      await expect(scrollingOverview).toBeVisible();
      await expect(scrollingOverview).toHaveCSS('overflow-y', 'auto');
      await expect(scrollingOverview).toHaveCSS('touch-action', 'pan-y');
      const documentScrollAfterJoin = await memberPage.evaluate(
        () => window.scrollY,
      );
      await swipeUpFrom(memberPage, scrollingOverview);
      await expect
        .poll(() => memberPage.evaluate(() => window.scrollY))
        .toBeGreaterThan(documentScrollAfterJoin);

      await expect(
        memberPage.getByRole('button', {
          name: 'Leave circle',
        }),
      ).toContainText("You're a member");

      const leave = await memberPage.request.delete(
        `/api/users/memberships/${hitchhikers._id}`,
        { headers: { 'X-Trustroots-Request': '1' } },
      );
      expect(leave.ok()).toBeTruthy();

      const memberships = await memberPage.request.get(
        '/api/users/memberships',
      );
      expect(memberships.ok()).toBeTruthy();
      expect(
        (await memberships.json()).map(
          (item: { tribe: { _id: string } }) => item.tribe._id,
        ),
      ).not.toContain(hitchhikers._id);
    } finally {
      await context.close();
    }
  });
});

test('map search filters by the languages on my profile', async ({
  page,
  request,
}, testInfo) => {
  annotateFeature(testInfo, 'search.map', [
    'Members can select their profile languages and refine the selection.',
  ]);
  const original = await findUserByUsername(berlin.username);
  expectPresent(original);
  await updateUserByUsername(berlin.username, {
    $set: { languages: ['eng', 'ita'] },
  });
  try {
    await signInViaApi(page, request, berlin);
    await page.goto('/search');
    await page.getByRole('tab', { name: 'Filters' }).click();
    const group = page.getByRole('group', { name: 'Spoken languages' });
    const toggle = group.getByRole('checkbox');
    await toggle.check();
    const english = group.getByRole('button', { name: 'Remove English' });
    const italian = group.getByRole('button', { name: 'Remove Italian' });
    await expect(english).toBeVisible();
    await expect(italian).toBeVisible();
    await captureSection(group, 'map-profile-languages');
    await italian.click();
    await expect(toggle).not.toBeChecked();
    await expect(english).toBeVisible();
    await toggle.check();
    await toggle.uncheck();
    await expect(english).toHaveCount(0);
    await expect(italian).toHaveCount(0);
  } finally {
    await updateUserByUsername(
      berlin.username,
      original.languages === undefined
        ? { $unset: { languages: '' } }
        : { $set: { languages: original.languages } },
    );
  }
});

test('member search matches any of my profile languages', async ({
  page,
  request,
}, testInfo) => {
  annotateFeature(testInfo, 'search.members', [
    'Member search returns anyone who shares a profile language.',
  ]);
  const viewer = createUser();
  const place = `Exampleville${viewer.username}`;
  const english = createUser();
  const italian = createUser();
  const french = createUser();
  const profiles = [
    { member: viewer, languages: ['eng', 'ita'] },
    { member: english, languages: ['eng'], locationLiving: place },
    { member: italian, languages: ['ita'], locationLiving: place },
    { member: french, languages: ['fra'], locationLiving: place },
  ];

  try {
    for (const { member, ...profile } of profiles) {
      await registerViaApi(request, member);
      await updateUserByUsername(member.username, {
        $set: { public: true, ...profile },
      });
    }
    await signInViaApi(page, request, viewer);
    await page.goto(`/search/members?search=${place}`);
    const cards = page.locator('.member-search-card');
    const card = (name: string) => cards.filter({ hasText: '@' + name });
    await expect(cards).toHaveCount(3);

    await page.getByText('Circles and languages').click();
    const toggle = page.getByRole('checkbox', {
      name: 'Show only members who speak one of my languages',
    });
    await toggle.check();
    await expect(cards).toHaveCount(2);
    await expect(card(english.username)).toBeVisible();
    await expect(card(italian.username)).toBeVisible();
    await expect(card(french.username)).toHaveCount(0);

    await toggle.uncheck();
    await expect(cards).toHaveCount(3);
    await expect(card(french.username)).toBeVisible();
  } finally {
    await Promise.all(
      profiles.map(({ member }) => removeUserByUsername(member.username)),
    );
  }
});

test('member search is reachable by keyboard and explains location matches', async ({
  page,
  request,
}, testInfo) => {
  annotateFeature(testInfo, 'search.members', [
    'Map search links to a keyboard-accessible member search.',
    'Search matches public home locations and shows their context.',
  ]);
  const original = await findUserByUsername(berlin.username);
  expectPresent(original);
  await updateUserByUsername(berlin.username, {
    $set: { locationLiving: 'Exampleville' },
  });
  try {
    await signInViaApi(page, request, berlin);
    await page.goto('/search');
    await page
      .getByRole('link', { name: 'Find members by name or location' })
      .click();
    const input = page.getByRole('textbox', { name: 'Search members' });
    await expect(input).not.toBeFocused();
    await page.getByRole('link', { name: 'Skip to main content' }).focus();
    await page.keyboard.press('Enter');
    await page.keyboard.press('Tab');
    await expect(page.getByRole('link', { name: 'Back to map' })).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(input).toBeFocused();
    await input.fill('Exampleville');
    await page
      .getByRole('button', { name: 'Search members', exact: true })
      .click();
    const card = page
      .locator('.member-search-card')
      .filter({ hasText: '@' + berlin.username });
    await expect(card).toContainText('Lives in: Exampleville');
    await expect(card.locator('strong')).toHaveText('Exampleville');
    await expect(card).not.toContainText('Matches:');
    await expect(
      page.getByRole('link', { name: 'Search this place on the map' }),
    ).toHaveAttribute('href', '/search?location=Exampleville');
    await page.screenshot({
      path: '.artifacts/member-search-desktop.png',
      fullPage: true,
    });
    const desktopResults = page.url();
    await card.click();
    await expect(page).toHaveURL(`/profile/${berlin.username}`);
    await page.goBack();
    await expect(page).toHaveURL(desktopResults);
    await expect(input).toHaveValue('Exampleville');
    await expect(card).toBeVisible();
    await page.getByRole('link', { name: 'Back to map' }).click();
    await page
      .getByPlaceholder('Search Places')
      .filter({ visible: true })
      .fill('Exampleville');
    const shortcut = page.getByRole('link', {
      name: 'Find members matching “Exampleville”',
    });
    await captureSection(shortcut, 'desktop-map-member-search');
    await shortcut.click();
    await expect(input).toHaveValue('Exampleville');
    await expect(card).toBeVisible();
    await page.setViewportSize({ width: 390, height: 844 });
    await page.screenshot({
      path: '.artifacts/member-search-mobile.png',
      fullPage: true,
    });
    const resultsUrl = page.url();
    const documentStart = await page.evaluate(() => performance.timeOrigin);
    await card.click();
    await expect(page).toHaveURL(
      new RegExp(`/profile/${berlin.username}/overview$`),
    );
    expect(await page.evaluate(() => performance.timeOrigin)).toBe(
      documentStart,
    );
    await page.goBack();
    await expect(page).toHaveURL(resultsUrl);
    await expect(card).toBeVisible();
    await page.goto('/search');
    await page.getByRole('link', { name: 'Members', exact: true }).click();
    await expect(page).toHaveURL(/\/search\/members$/);
    await expect(input).toBeVisible();
    await page.getByRole('link', { name: 'Skip to main content' }).focus();
    await page.keyboard.press('Enter');
    await page.keyboard.press('Tab');
    const back = page.getByRole('link', { name: 'Back to map' });
    await expect(back).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(input).toBeFocused();
    await back.click();
    await expect(page).toHaveURL(/\/search$/);
  } finally {
    await updateUserByUsername(
      berlin.username,
      original.locationLiving === undefined
        ? { $unset: { locationLiving: '' } }
        : { $set: { locationLiving: original.locationLiving } },
    );
  }
});

test('connections search includes positive Experiences and respects negative ones', async ({
  browser,
  baseURL,
  request,
}, testInfo) => {
  annotateFeature(testInfo, 'search.map', [
    'Map search can show only eligible connections with visible offers.',
    'A shared map URL restores filters and shows the resulting marker counts.',
  ]);
  annotateFeature(testInfo, 'search.members', [
    'Member search can find eligible connections without offers.',
    'A shared member search URL restores the query and availability filters.',
  ]);
  const viewer = createUser();
  const meetingMember = createUser({ firstName: 'Rowan', lastName: 'Reed' });
  const contactWithoutOffer = createUser({
    firstName: 'Robin',
    lastName: 'Pine',
  });
  const excludedMember = createUser({ firstName: 'Casey', lastName: 'Birch' });
  const [
    { _id: viewerId },
    { _id: meetingId },
    { _id: noOfferId },
    { _id: excludedId },
  ] = await Promise.all(
    [viewer, meetingMember, contactWithoutOffer, excludedMember].map(member =>
      registerViaApi(request, member),
    ),
  );
  const place = `Exampleville${viewer.username}`;
  const memberIds = [viewerId, meetingId, noOfferId, excludedId].map(objectId);
  await withE2eDb(async db => {
    await db
      .collection('users')
      .updateMany(
        { _id: { $in: memberIds } },
        { $set: { public: true, locationLiving: place, seen: new Date() } },
      );
    const created = new Date();
    await db.collection('experiences').insertMany([
      {
        userFrom: objectId(meetingId),
        userTo: objectId(viewerId),
        recommend: 'yes',
        public: true,
        created,
      },
      {
        userFrom: objectId(viewerId),
        userTo: objectId(excludedId),
        recommend: 'yes',
        public: true,
        created,
      },
      {
        userFrom: objectId(excludedId),
        userTo: objectId(viewerId),
        recommend: 'no',
        public: true,
        created,
      },
    ]);
    await db.collection('offers').insertMany([
      {
        user: objectId(meetingId),
        type: 'host',
        status: 'no',
        meetingStatus: 'yes',
        location: [52.53, 13.35],
        locationFuzzy: [52.53, 13.35],
        showOnlyInMyCircles: false,
      },
      {
        user: objectId(excludedId),
        type: 'host',
        status: 'yes',
        location: [52.55, 13.55],
        locationFuzzy: [52.55, 13.55],
        showOnlyInMyCircles: false,
      },
    ]);
  });
  await Promise.all([
    insertContact(viewerId, noOfferId, true),
    insertContact(viewerId, excludedId, true),
  ]);

  const context = await createIsolatedContext(browser, baseURL);
  try {
    const page = await context.newPage();
    await routeOfflineMapStyle(context);
    await seedMapState(page);
    await signInViaApi(page, request, viewer);
    await page.goto('/search');
    const connections = page.getByRole('radio', {
      name: 'Connections',
      exact: true,
    });
    await connections.press('Space');
    await expect(page).toHaveURL(url => url.searchParams.has('filters'));
    await page.evaluate(
      key => window.localStorage.removeItem(key),
      `search.filters.${viewerId}`,
    );
    await page.reload();
    await expect(connections).toBeChecked();
    await expect(
      page.getByRole('checkbox', { name: 'Meetings', exact: true }),
    ).toHaveAccessibleDescription('Map results 1');
    await page.getByRole('tab', { name: 'Results' }).click();
    const results = page.getByRole('list', { name: 'Visible search results' });
    await expect(
      results.getByRole('button', { name: /Rowan Reed/i }),
    ).toBeVisible();
    await expect(
      results.getByRole('button', { name: /Casey Birch/i }),
    ).toHaveCount(0);

    await page.getByRole('tab', { name: 'Filters' }).click();
    await page.getByRole('radio', { name: 'Everyone' }).press('Space');
    await page.getByRole('tab', { name: 'Results' }).click();
    await expect(
      results.getByRole('button', { name: /Casey Birch/i }),
    ).toBeVisible();

    await page.goto('/search/members');
    const filter = page.getByRole('checkbox', { name: 'My connections only' });
    await filter.check();
    await page.getByRole('textbox', { name: 'Search members' }).fill(place);
    await page
      .getByRole('button', { name: 'Search members', exact: true })
      .click();
    const cards = page.locator('.member-search-card');
    await expect(cards).toHaveCount(2);
    await expect(
      cards.filter({ hasText: '@' + meetingMember.username }),
    ).toBeVisible();
    await expect(
      cards.filter({ hasText: '@' + contactWithoutOffer.username }),
    ).toBeVisible();
    await expect(
      cards.filter({ hasText: '@' + excludedMember.username }),
    ).toHaveCount(0);

    await filter.uncheck();
    await expect(
      cards.filter({ hasText: '@' + excludedMember.username }),
    ).toBeVisible();

    const meetings = page.getByRole('checkbox', {
      name: 'Meetings',
      exact: true,
    });
    await meetings.check();
    await expect(page).toHaveURL(
      url =>
        url.searchParams.get('search') === place &&
        url.searchParams.get('types') === 'meet',
    );
    await page.reload();
    await expect(meetings).toBeChecked();
    await expect(
      page.getByRole('textbox', { name: 'Search members' }),
    ).toHaveValue(place);
    await expect(cards).toHaveCount(1);
    await expect(cards.first()).toContainText('@' + meetingMember.username);
  } finally {
    await context.close();
    await withE2eDb(async db => {
      await db.collection('contacts').deleteMany({
        $or: [{ userFrom: objectId(viewerId) }, { userTo: objectId(viewerId) }],
      });
      await db
        .collection('experiences')
        .deleteMany({ userFrom: { $in: memberIds } });
      await db.collection('offers').deleteMany({
        user: { $in: [meetingId, excludedId].map(objectId) },
      });
      await db.collection('users').deleteMany({
        _id: { $in: memberIds },
      });
    });
  }
});

test('map hides relationship choices for a member without connections', async ({
  browser,
  baseURL,
  request,
}, testInfo) => {
  annotateFeature(testInfo, 'search.map', [
    'Members without connections see the remaining offer filters.',
  ]);
  const viewer = createUser();
  await registerViaApi(request, viewer);
  await updateUserByUsername(viewer.username, { $set: { public: true } });
  const context = await createIsolatedContext(browser, baseURL);
  try {
    const page = await context.newPage();
    await prepareRasterMap(page);
    await signInViaApi(page, request, viewer);
    const lookup = page.waitForResponse('**/api/users/me/search-connections');
    await page.goto('/search');
    expect(await (await lookup).json()).toEqual({ hasConnections: false });
    await expect(
      page.getByRole('group', { name: 'Filter by circles' }),
    ).toBeVisible();
    await expect(page.getByText('Show offers from')).toHaveCount(0);
    await captureSection(
      page.locator('.search-sidebar-filters'),
      'map-filters-without-connections',
    );
  } finally {
    await context.close();
  }
});

test('map relationship choices fit on mobile and support keyboard selection', async ({
  browser,
  baseURL,
  request,
}, testInfo) => {
  annotateFeature(testInfo, 'search.map', [
    'The map relationship choices fit on one row and support keyboard selection.',
  ]);
  const context = await createIsolatedContext(browser, baseURL);
  try {
    const page = await context.newPage();
    await page.setViewportSize({ width: 320, height: 700 });
    await prepareRasterMap(page);
    await signInViaApi(page, request, alice);
    await page.goto('/search');
    const openFilters = page
      .getByRole('group', { name: 'Search settings' })
      .getByRole('button', { name: /Filters$/ });
    await openFilters.click();

    const group = page.getByRole('radiogroup', { name: 'Show offers from' });
    const everyone = group.getByRole('radio', { name: 'Everyone' });
    const extended = group.getByRole('radio', { name: 'Connections +' });
    const direct = group.getByRole('radio', {
      name: 'Connections',
      exact: true,
    });
    await expect(everyone).toBeChecked();
    const segments = await group.locator('label').evaluateAll(labels =>
      labels.map(label => {
        const { top, right } = label.getBoundingClientRect();
        return { top, right };
      }),
    );
    expect(segments).toHaveLength(3);
    expect(new Set(segments.map(({ top }) => top)).size).toBe(1);
    expect(Math.max(...segments.map(({ right }) => right))).toBeLessThanOrEqual(
      320,
    );

    await everyone.focus();
    await page.keyboard.press('ArrowRight');
    await expect(extended).toBeChecked();
    await expect(extended).toBeFocused();
    await expect(group).toHaveAccessibleDescription(
      'Includes your connections and people you share a contact with.',
    );
    await page.keyboard.press('ArrowRight');
    await expect(direct).toBeChecked();
    await page.keyboard.press('ArrowRight');
    await expect(everyone).toBeChecked();
    await page.keyboard.press('ArrowRight');
    await expect(extended).toBeChecked();
    await expect(page).toHaveURL(
      url =>
        JSON.parse(url.searchParams.get('filters') || '{}').relationship ===
        'extended',
    );
    await page.reload();
    await openFilters.click();
    await expect(extended).toBeChecked();
  } finally {
    await context.close();
  }
});

test('map discovers visible offers through confirmed shared contacts', async ({
  browser,
  baseURL,
  request,
}, testInfo) => {
  annotateFeature(testInfo, 'search.map', [
    'Connections + includes both connections and eligible shared-contact offers and explains the shared contact.',
    'Pending contacts, private profiles, circle restrictions and blocked paths do not appear in discovery.',
  ]);

  const viewer = createUser({ firstName: 'Morgan', lastName: 'Alder' });
  const sharedContact = createUser({ firstName: 'Avery', lastName: 'Rowan' });
  const discoveredHost = createUser({ firstName: 'Ellis', lastName: 'Hazel' });
  const pendingHost = createUser({ firstName: 'Riley', lastName: 'Birch' });
  const privateHost = createUser({ firstName: 'Finley', lastName: 'Ash' });
  const restrictedHost = createUser({ firstName: 'Sage', lastName: 'Willow' });
  const blockedHost = createUser({ firstName: 'Remy', lastName: 'Elm' });
  const memberIds = await Promise.all(
    [
      viewer,
      sharedContact,
      discoveredHost,
      pendingHost,
      privateHost,
      restrictedHost,
      blockedHost,
    ].map(async member =>
      objectId((await registerViaApi(request, member))._id),
    ),
  );
  const [
    viewerId,
    sharedId,
    discoveredId,
    pendingId,
    privateId,
    restrictedId,
    blockedId,
  ] = memberIds;
  const latitude = 45.3;
  const longitude = 11.5;
  const context = await createIsolatedContext(browser, baseURL);

  try {
    await withE2eDb(async db => {
      const created = new Date();
      await db
        .collection('users')
        .updateMany(
          { _id: { $in: memberIds } },
          { $set: { public: true, seen: created } },
        );
      await db
        .collection('users')
        .updateOne({ _id: privateId }, { $set: { public: false } });
      await db
        .collection('users')
        .updateOne({ _id: blockedId }, { $set: { blocked: [sharedId] } });
      await db.collection('contacts').insertMany([
        { userFrom: sharedId, userTo: viewerId, confirmed: true, created },
        { userFrom: discoveredId, userTo: sharedId, confirmed: true, created },
        { userFrom: sharedId, userTo: pendingId, confirmed: false, created },
        { userFrom: sharedId, userTo: privateId, confirmed: true, created },
        { userFrom: sharedId, userTo: restrictedId, confirmed: true, created },
        { userFrom: sharedId, userTo: blockedId, confirmed: true, created },
      ]);
      await db.collection('offers').insertMany(
        memberIds.map((user, index) => ({
          user,
          type: 'host',
          status: 'yes',
          location: [latitude + 0.03, longitude + index * 0.025],
          locationFuzzy: [latitude, longitude + index * 0.025],
          showOnlyInMyCircles: user.equals(restrictedId),
        })),
      );
    });

    const page = await context.newPage();
    await prepareRasterMap(page);
    await seedMapState(page, { latitude, longitude, zoom: 9 });
    await signInViaApi(page, request, viewer);
    await page.goto('/search');

    const map = page.locator('.search-map .leaflet-container');
    await expect(map).toBeVisible();
    const filtersTab = page.getByRole('tab', { name: 'Filters' });
    const resultsTab = page.getByRole('tab', { name: 'Results' });
    const results = page.getByRole('list', { name: 'Visible search results' });
    await resultsTab.click();
    await expect(
      results.getByRole('button', { name: /Avery Rowan/ }),
    ).toBeVisible();
    await expect(
      results.getByRole('button', { name: /Riley Birch/ }),
    ).toBeVisible();
    await expect(
      results.getByRole('button', { name: /Remy Elm/ }),
    ).toBeVisible();

    await filtersTab.click();
    const relationship = page.getByRole('radiogroup', {
      name: 'Show offers from',
    });
    await relationship
      .getByRole('radio', { name: 'Connections', exact: true })
      .press('Space');
    await resultsTab.click();
    await expect(results.getByRole('button')).toHaveCount(1);
    await expect(
      results.getByRole('button', { name: /Avery Rowan/ }),
    ).toBeVisible();

    await filtersTab.click();
    await relationship
      .getByRole('radio', { name: 'Connections +' })
      .press('Space');
    await captureSection(relationship, 'map-connections-plus-filter');

    await resultsTab.click();
    await expect(results.getByRole('button')).toHaveCount(2);
    await expect(
      results.getByRole('button', { name: /Avery Rowan/ }),
    ).toBeVisible();
    await expect(
      map.locator('.leaflet-overlay-pane path.leaflet-interactive'),
    ).toHaveCount(2);
    await results.getByRole('button', { name: /Ellis Hazel/ }).click();

    const offer = page.getByRole('region', { name: 'Search results' });
    await expect(
      offer.getByRole('link', { name: /Ellis Hazel/ }),
    ).toBeVisible();
    await expect(
      offer.getByRole('heading', { name: 'One contact in common' }),
    ).toBeVisible();
    await expect(
      offer.getByRole('link', { name: /Avery Rowan/ }),
    ).toHaveAttribute('href', `/profile/${sharedContact.username}`);
    await captureSection(offer, 'map-offer-shared-contact');
  } finally {
    await context.close();
    await withE2eDb(async db => {
      await db
        .collection('contacts')
        .deleteMany({ userFrom: { $in: memberIds } });
      await db.collection('offers').deleteMany({ user: { $in: memberIds } });
      await db.collection('users').deleteMany({ _id: { $in: memberIds } });
    });
  }
});
