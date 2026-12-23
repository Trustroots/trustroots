import {
  annotateFeature,
  captureSection,
  expectPresent,
  expect,
  test as base,
  useElementScreenshot,
} from '../../support/fixtures.mts';
import type { Cookie, Page } from '@playwright/test';
import sharp from 'sharp';

import { authenticateViaApi, SEEDED_MEMBERS } from '../../support/helpers.mts';
import {
  blockUnexpectedMapNetwork,
  prepareRasterMap,
  seedMapState,
  useMapProviderHar,
  useMapRouteFixtures,
  waitForSearchMap,
} from '../../support/maps.mts';

type SearchMapFixtures = { mapZoom: number };
const test = base.extend<SearchMapFixtures>({
  mapZoom: [6, { option: true }],
});

type CentrePinOptions = {
  beforeClick?: () => Promise<void>;
  assertCanvasSurvives?: boolean;
};

type WheelMode = 0 | 1 | 2;

declare global {
  interface Window {
    __deviceLocationRequests?: number;
    __deviceLocationRequestOptions?: PositionOptions;
    __wheelEvents?: Array<{
      type: string;
      deltaY: number;
      deltaX: number;
      deltaMode: number;
      targetClass: string;
      ctrlKey: boolean;
      isTrusted: boolean;
    }>;
  }
}

const berlin = SEEDED_MEMBERS[0];
const mapCanvas = '.search-map-container .maplibregl-canvas';

async function mockDeviceLocation(
  page: Page,
  latitude = 0,
  longitude = 0,
): Promise<void> {
  await page.addInitScript(
    ({ latitude: deviceLatitude, longitude: deviceLongitude }) => {
      window.__deviceLocationRequests = 0;
      Object.defineProperty(navigator, 'geolocation', {
        configurable: true,
        value: {
          getCurrentPosition(
            success: PositionCallback,
            _error: PositionErrorCallback | null,
            options?: PositionOptions,
          ) {
            window.__deviceLocationRequests! += 1;
            window.__deviceLocationRequestOptions = options;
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

async function mockDeviceLocationFailure(page: Page, code = 1): Promise<void> {
  await page.addInitScript(errorCode => {
    window.__deviceLocationRequests = 0;
    Object.defineProperty(navigator, 'geolocation', {
      configurable: true,
      value: {
        getCurrentPosition(
          _success: PositionCallback,
          failure: PositionErrorCallback | null,
          options?: PositionOptions,
        ) {
          window.__deviceLocationRequests! += 1;
          window.__deviceLocationRequestOptions = options;
          queueMicrotask(() =>
            failure?.({
              code: errorCode,
              message: 'Fictional location failure',
              PERMISSION_DENIED: 1,
              POSITION_UNAVAILABLE: 2,
              TIMEOUT: 3,
            } as GeolocationPositionError),
          );
        },
      },
    });
  }, code);
}

const readMapZoom = (page: Page): Promise<number | null> =>
  page.evaluate(() => {
    const raw = window.localStorage.getItem('search-map-location');
    const liveZoom = document
      .querySelector('[data-map-zoom]')
      ?.getAttribute('data-map-zoom');
    if (liveZoom !== null && liveZoom !== undefined) {
      return Number(liveZoom);
    }
    if (!raw) {
      return null;
    }
    const location: unknown = JSON.parse(raw);
    if (
      typeof location === 'object' &&
      location !== null &&
      'zoom' in location &&
      typeof location.zoom === 'number'
    ) {
      return location.zoom;
    }
    return null;
  });

async function expectCentreHostPinPreservesZoom(
  page: Page,
  { beforeClick, assertCanvasSurvives = false }: CentrePinOptions = {},
): Promise<void> {
  await waitForSearchMap(page);
  const previousZoom = await readMapZoom(page);
  await expect(
    page.getByRole('checkbox', { name: 'Hosts', exact: true }),
  ).toHaveAccessibleDescription('Map results 1');
  await beforeClick?.();

  const canvas = page.locator(mapCanvas);
  const originalCanvas = assertCanvasSurvives
    ? await canvas.elementHandle()
    : null;
  // MapLibre paints the points asynchronously after the count arrives.
  // Both seeded pin colours have much more green than red. The offline
  // background and grid differ by at most 12 between those channels.
  await expect
    .poll(async () => {
      const box = await canvas.boundingBox();
      if (!box) return 0;
      const pixel = await page.screenshot({
        clip: {
          x: Math.floor(box.x + box.width / 2),
          y: Math.floor(box.y + box.height / 2),
          width: 1,
          height: 1,
        },
        scale: 'css',
      });
      const rgb = await sharp(pixel).removeAlpha().raw().toBuffer();
      return rgb.readUInt8(1) - rgb.readUInt8(0);
    })
    .toBeGreaterThan(50);
  await canvas.click();
  await expect(page).toHaveURL(/offer=665100000000000000000001/);
  await expect(
    page.locator('.search-sidebar-container.is-offer-open'),
  ).toBeVisible();
  // Allow camera changes and debounced persistence to settle before comparing.
  await page.waitForTimeout(3200);
  await expect.poll(() => readMapZoom(page)).toBe(previousZoom);

  if (assertCanvasSurvives) {
    expectPresent(originalCanvas, 'map canvas should have an element handle');
    expect(await originalCanvas.evaluate(element => element.isConnected)).toBe(
      true,
    );
  }
}

async function wheelOverMap(
  page: Page,
  delta: number,
  deltaMode: WheelMode,
  raster: boolean,
): Promise<void> {
  const surface = page.locator(
    raster ? '.search-map .leaflet-container' : mapCanvas,
  );
  await expect(surface).toBeVisible();
  if (!raster) {
    const canvas = page.locator('.maplibregl-canvas');
    // A visible container can resize before its WebGL canvas does.
    // Sending input in that interval can put it outside the rendered map.
    await expect
      .poll(async () => {
        const [rendered, input] = await Promise.all([
          canvas.boundingBox(),
          surface.boundingBox(),
        ]);
        return (
          !!rendered &&
          !!input &&
          Math.abs(rendered.width - input.width) < 1 &&
          Math.abs(rendered.height - input.height) < 1
        );
      })
      .toBe(true);
  }
  const box = await surface.boundingBox();
  expect(box, 'map input surface should have a layout box').toBeTruthy();
  expectPresent(box, 'map input surface should have a layout box');
  // Avoid the current-location marker at the centre of the map.
  await surface.hover({
    position: { x: (box.width * 3) / 4, y: box.height / 2 },
  });
  if (deltaMode !== 0) {
    // Exercise the renderer's DOM wheel handler with line and page units.
    // These cases are synthetic; the pixel case uses browser input.
    await surface.dispatchEvent('wheel', {
      deltaY: delta,
      deltaMode,
      clientX: box.x + (box.width * 3) / 4,
      clientY: box.y + box.height / 2,
    });
  } else {
    await page.mouse.wheel(0, delta);
  }
}

async function expectWheelZoom(
  page: Page,
  deltaMode: WheelMode,
  raster: boolean,
): Promise<void> {
  const delta = [240, 3, 1][deltaMode];
  const readZoom = () => readMapZoom(page);
  await expect.poll(readZoom).not.toBeNull();
  const initialZoom = await readZoom();
  expectPresent(initialZoom, 'map zoom should be available');
  await wheelOverMap(page, -delta, deltaMode, raster);
  // A tiny numerical change can be imperceptible to someone using the map.
  await expect.poll(readZoom).toBeGreaterThan(initialZoom + 0.5);
  const zoomedIn = await readZoom();
  expectPresent(zoomedIn, 'map zoom should be available after zooming in');
  await wheelOverMap(page, delta, deltaMode, raster);
  await expect.poll(readZoom).toBeLessThan(zoomedIn - 0.5);
}

async function expectWheelZoomAfterNavigation(
  page: Page,
  deltaMode: WheelMode,
  afterNavigation: boolean,
  raster = false,
): Promise<void> {
  await expectWheelZoom(page, deltaMode, raster);
  if (!afterNavigation) return;
  await page.getByRole('link', { name: 'Circles', exact: true }).click();
  await expect(page).toHaveURL(/\/circles$/);
  await page.locator('a[href="/search"]').first().click();
  if (!raster) await waitForSearchMap(page);
  await expectWheelZoom(page, deltaMode, raster);
}

/** Click the rendered map at a coordinate, using MapLibre's 512px world. */
test.describe('rendered search map feature coverage', () => {
  // Earlier suites can invalidate the setup session. Sign in once for this
  // suite and give each map test a fresh browser context with that session.
  test.use({ storageState: { cookies: [], origins: [] } });
  let memberCookies: Cookie[];
  test.beforeAll(async ({ request }) => {
    await authenticateViaApi(request, berlin);
    memberCookies = (await request.storageState()).cookies;
  });

  test.beforeEach(
    'Prepare the map for the seeded member',
    async ({ context, page, mapZoom, browser }, testInfo) => {
      await context.addCookies(memberCookies);
      // The test API permits eval source maps; built assets must also work
      // with the production policy's eval restriction, including map workers.
      await page.route(/\/search(?:\?|$)/, async route => {
        const response = await route.fetch();
        const headers = response.headers();
        headers['content-security-policy'] = headers[
          'content-security-policy'
        ].replace("'unsafe-eval'", '');
        await route.fulfill({ response, headers });
      });
      if (process.env.TRUSTROOTS_E2E_WHEEL_DIAGNOSTICS === 'true') {
        testInfo.annotations.push({
          type: 'browser-version',
          description: browser.version(),
        });
        await page.addInitScript(() => {
          const wheelEvents: NonNullable<Window['__wheelEvents']> = [];
          window.__wheelEvents = wheelEvents;
          document.addEventListener(
            'wheel',
            (event: WheelEvent) => {
              if (!(event.target instanceof Element)) {
                return;
              }
              wheelEvents.push({
                type: event.type,
                targetClass: event.target.className,
                deltaX: event.deltaX,
                deltaY: event.deltaY,
                deltaMode: event.deltaMode,
                ctrlKey: event.ctrlKey,
                isTrusted: event.isTrusted,
              });
            },
            true,
          );
        });
      }
      await seedMapState(page, { zoom: mapZoom });
      await useMapProviderHar(context, 'search-map');
      await blockUnexpectedMapNetwork(context);
      await useMapRouteFixtures(context);
    },
  );

  test.afterEach(async ({ page }, testInfo) => {
    if (
      process.env.TRUSTROOTS_E2E_WHEEL_DIAGNOSTICS === 'true' &&
      !page.isClosed()
    ) {
      const diagnostics = await page.evaluate(() => ({
        userAgent: window.navigator.userAgent,
        events: window.__wheelEvents,
      }));
      await testInfo.attach('wheel-events', {
        body: JSON.stringify(diagnostics, null, 2),
        contentType: 'application/json',
      });
    }
  });

  for (const browser of [
    {
      name: 'Chrome and Brave',
      userAgent: 'Mozilla/5.0 Chrome/140.0.0.0 Safari/537.36',
    },
    {
      name: 'Edge',
      userAgent: 'Mozilla/5.0 Chrome/140.0.0.0 Safari/537.36 Edg/140.0.0.0',
    },
  ]) {
    test.describe(`${browser.name} search compatibility`, () => {
      test.use({ userAgent: browser.userAgent });

      test('MapLibre search works when WebGL2 is available', async ({
        page,
      }, testInfo) => {
        annotateFeature(testInfo, 'search.map', [
          'Chromium receives MapLibre GL when WebGL2 is available.',
          'Offer pins, zoom controls and place search remain usable.',
        ]);
        await page.goto('/search');
        expect(
          await page.evaluate(() =>
            Boolean(document.createElement('canvas').getContext('webgl2')),
          ),
        ).toBe(true);
        const map = page.locator('.search-map');
        await expect(map).toBeVisible();
        await waitForSearchMap(page);
        await expect(map.locator('.leaflet-container')).toHaveCount(0);
        const initialZoom = await readMapZoom(page);
        expectPresent(initialZoom);
        await page
          .getByRole('button', { name: 'Zoom in', exact: true })
          .click();
        await expect
          .poll(() => readMapZoom(page))
          .toBeCloseTo(initialZoom + 1, 4);
        await expectCentreHostPinPreservesZoom(page);
        await page.getByRole('button', { name: 'Back to results' }).click();
        await page.setViewportSize({ width: 375, height: 667 });
        await page.getByRole('button', { name: 'Back to map' }).click();
        await page.getByRole('button', { name: 'Search places' }).click();
        await page
          .getByRole('textbox', { name: 'Search places' })
          .fill('Berlin');
        await page
          .getByRole('list', { name: 'Place suggestions' })
          .getByRole('button')
          .click();
        await page.getByRole('button', { name: 'Back to map' }).click();
        await expect
          .poll(() =>
            page.evaluate(
              () =>
                JSON.parse(localStorage.getItem('search-map-location')!)
                  .latitude,
            ),
          )
          .toBeCloseTo(52.52, 1);
        await expect
          .poll(() =>
            page.evaluate(
              () =>
                JSON.parse(localStorage.getItem('search-map-location')!)
                  .longitude,
            ),
          )
          .toBeCloseTo(13.405, 1);
        await waitForSearchMap(page);
        await expect(map).toBeVisible();
      });
    });
  }

  test('search map renders with offline style and fixture offers', async ({
    page,
  }, testInfo) => {
    annotateFeature(testInfo, 'search.map', [
      'Search map renders with deterministic offline style.',
      'Route fixture offers populate the rendered map source.',
    ]);

    const style = page.waitForResponse(
      'https://tiles.openfreemap.org/styles/liberty',
    );
    await page.goto('/search');
    await waitForSearchMap(page);

    expect(await (await style).json()).toMatchObject({
      name: 'E2E Offline Map',
    });
  });

  test('map zoom buttons control the upgraded renderer', async ({
    page,
  }, testInfo) => {
    annotateFeature(testInfo, 'search.map', [
      'Zoom controls operate on the current MapLibre renderer.',
    ]);
    await page.goto('/search');
    await waitForSearchMap(page);
    const map = page.locator('.search-map');
    const scale = map.locator('.maplibregl-ctrl-scale');
    await expect(scale).toHaveText(/^\d+\s(km|m)$/);
    const attribution = map.getByLabel('Map attribution');
    const zoomIn = map.getByRole('button', { name: 'Zoom in', exact: true });
    const credits = map
      .locator('.map-attribution')
      .getByText('MapLibre', { exact: true });
    await expect(attribution).toBeVisible();
    await expect(zoomIn).toHaveCSS('width', '24px');
    await expect(attribution).toHaveCSS('width', '24px');
    await expect(credits).toBeHidden();
    await attribution.hover();
    await expect(credits).toBeHidden();
    await attribution.click();
    await expect(credits).toBeVisible();
    await attribution.press('Enter');
    await expect(credits).toBeHidden();
    await captureSection(map, 'map-distance-scale-desktop');
    const initialScale = await scale.innerText();
    const initialZoom = await readMapZoom(page);
    expectPresent(initialZoom, 'initial map zoom should be stored');
    await zoomIn.click();
    await expect.poll(() => readMapZoom(page)).toBeCloseTo(initialZoom + 1, 4);
    await expect(scale).not.toHaveText(initialScale);
    await page.getByRole('button', { name: 'Zoom out', exact: true }).click();
    await expect.poll(() => readMapZoom(page)).toBeCloseTo(initialZoom, 1);
    await page.setViewportSize({ width: 390, height: 844 });
    await page
      .getByRole('button', { name: 'Back to map', exact: true })
      .click();
    await expect(scale).toBeInViewport();
    await captureSection(map, 'map-distance-scale-mobile');
  });

  test('search map falls back to Leaflet when only WebGL1 is available', async ({
    page,
  }, testInfo) => {
    annotateFeature(testInfo, 'search.map', [
      'A browser without WebGL2 gets a Leaflet map with raster tiles.',
      'Its zoom control and distance scale work.',
    ]);
    await prepareRasterMap(page, true);
    await page.goto('/search');
    const map = page.locator('.search-map');
    await expect(map.locator('.leaflet-container')).toBeVisible();
    await expect(page.locator('.maplibregl-canvas')).toHaveCount(0);
    await expect(map.locator('.leaflet-control-scale-line')).toBeVisible();
    const credits = map
      .locator('.map-attribution')
      .getByText('OpenStreetMap', { exact: true });
    await expect(credits).toBeHidden();
    await map.getByLabel('Map attribution').click();
    await expect(credits).toBeVisible();
    const initialZoom = await readMapZoom(page);
    expectPresent(initialZoom);
    await map.getByRole('button', { name: 'Zoom in' }).click();
    await expect.poll(() => readMapZoom(page)).toBe(initialZoom + 1);
  });

  test('map fills the pane after the browser viewport grows', async ({
    page,
  }, testInfo) => {
    annotateFeature(testInfo, 'search.map', [
      'Search map renders with deterministic offline style.',
    ]);
    await page.goto('/search');
    await waitForSearchMap(page);

    for (const viewport of [
      { width: 1280, height: 720 },
      { width: 1920, height: 1080 },
      { width: 1280, height: 720 },
    ]) {
      await page.setViewportSize(viewport);
      await expect
        .poll(async () => {
          const pane = await page
            .locator('.search-map-container')
            .boundingBox();
          const canvas = await page.locator('.maplibregl-canvas').boundingBox();
          return (
            !!pane && !!canvas && Math.abs(pane.height - canvas.height) < 1
          );
        })
        .toBe(true);
    }
  });

  test('selecting an individual host preserves the map zoom', async ({
    page,
  }, testInfo) => {
    annotateFeature(testInfo, 'search.map', [
      'Route fixture offers populate the rendered map source.',
    ]);
    await page.goto('/search');
    await expectCentreHostPinPreservesZoom(page, {
      assertCanvasSurvives: true,
    });
  });

  test('selecting an individual host with the sidebar closed preserves the map zoom', async ({
    page,
  }, testInfo) => {
    annotateFeature(testInfo, 'search.map', [
      'Route fixture offers populate the rendered map source.',
    ]);
    await page.goto('/search');
    await expectCentreHostPinPreservesZoom(page, {
      beforeClick: async () => {
        await page
          .locator(
            '.search-sidebar-toggle button[aria-label="Hide search filters"]',
          )
          .click();
        await expect(
          page.locator(
            '.search-sidebar-toggle button[aria-label="Open search filters"]',
          ),
        ).toBeVisible();
      },
    });
  });

  // Seed each starting zoom once. Persisted viewport updates are debounced,
  // so driving a long wheel sequence towards a boundary can read stale zoom.
  for (const zoom of [6, 2]) {
    for (const deltaMode of [0, 1, 2] as const) {
      const suffix =
        (zoom <= 2 ? ' at low zoom' : '') +
        ['', ' with line-based deltas', ' with page-based deltas'][deltaMode];
      test.describe(`wheel input starting at zoom ${zoom}`, () => {
        test.use({ mapZoom: zoom });
        test(`mouse wheel zooms the rendered search map in and out${suffix}`, async ({
          page,
        }, testInfo) => {
          annotateFeature(testInfo, 'search.map', [
            'Mouse-wheel input zooms the rendered map in and out.',
            ...(zoom === 6 && deltaMode === 0
              ? ['Mouse-wheel input works after returning to Search.']
              : []),
            ...(zoom <= 2 ? ['Mouse-wheel input works at low zoom.'] : []),
            ...(deltaMode === 1
              ? ['Line-based wheel events zoom the rendered map.']
              : []),
            ...(deltaMode === 2
              ? ['Page-based wheel events visibly zoom the rendered map.']
              : []),
          ]);
          await page.goto('/search');
          await waitForSearchMap(page);
          if (zoom <= 2) {
            await expect(
              page.getByText('Zoom closer to find members.'),
            ).toBeVisible();
          }
          await expectWheelZoomAfterNavigation(
            page,
            deltaMode,
            zoom === 6 && deltaMode === 0,
          );
        });

        test(`mouse wheel zooms the Leaflet map in and out${suffix}`, async ({
          page,
        }, testInfo) => {
          annotateFeature(testInfo, 'search.map', [
            'Mouse-wheel input zooms the Leaflet map without WebGL2.',
          ]);
          await prepareRasterMap(page);
          await page.goto('/search');
          await expect(page.locator('.maplibregl-canvas')).toHaveCount(0);
          await expectWheelZoomAfterNavigation(
            page,
            deltaMode,
            zoom === 6 && deltaMode === 0,
            true,
          );
        });
      });
    }
  }

  test('search map renders without a Mapbox key', async ({
    page,
  }, testInfo) => {
    annotateFeature(testInfo, 'search.map', [
      'Installations without a Mapbox key still render the map.',
    ]);
    await page.goto('/circles');
    await page.evaluate(() => {
      Reflect.set(Reflect.get(window, 'settings'), 'mapbox', {});
    });
    await page.locator('a[href="/search"]').first().click();
    await expectCentreHostPinPreservesZoom(page);
  });

  test('grey pins awaiting a reply still open the offer', async ({
    page,
  }, testInfo) => {
    annotateFeature(testInfo, 'search.map', [
      'Offers awaiting a reply are grey and remain selectable.',
    ]);
    await prepareRasterMap(page);
    await page.route('**/api/offers?**', route =>
      route.fulfill({
        json: {
          type: 'FeatureCollection',
          features: [
            {
              type: 'Feature',
              geometry: { type: 'Point', coordinates: [13.405, 52.52] },
              properties: {
                id: '665100000000000000000001',
                type: 'host',
                status: 'yes',
                offer: 'host-yes',
                awaitingReply: true,
              },
            },
          ],
        },
      }),
    );
    await page.goto('/search');
    const surface = page.locator('.search-map-container .leaflet-container');
    const pin = surface.locator('path.leaflet-interactive');
    await expect(pin).toHaveAttribute('fill', '#858585');
    await captureSection(surface, 'map-awaiting-reply');
    await pin.click();
    await expect(page).toHaveURL(/offer=665100000000000000000001/);
  });

  test('search map opens offers from Leaflet pins without WebGL', async ({
    page,
  }, testInfo) => {
    annotateFeature(testInfo, 'search.map', [
      'A browser without WebGL shows offer pins on a Leaflet map.',
      'The content security policy lets the raster tiles load.',
      'Clicking a pin opens the offer.',
    ]);
    await prepareRasterMap(page);
    await page.goto('/search');

    const container = page.locator('.search-map-container');
    const surface = container.locator('.leaflet-container');
    await expect(surface).toBeVisible();
    await expect(
      surface.locator('img.leaflet-tile-loaded').first(),
    ).toBeVisible();
    await expect(
      surface.locator('path.leaflet-interactive').first(),
    ).toBeVisible();
    await captureSection(container, 'leaflet-map');
    const box = await surface.boundingBox();
    expectPresent(box, 'Leaflet map should have a layout box');
    // The fixture host is at the seeded map centre.
    await surface.click({ position: { x: box.width / 2, y: box.height / 2 } });
    await expect(page).toHaveURL(/offer=665100000000000000000001/);
    await page.setViewportSize({ width: 375, height: 667 });
    await page
      .getByRole('button', { name: 'Back to map', exact: true })
      .click();
    await expect(surface).toBeVisible();
    await captureSection(container, 'leaflet-map-mobile');
  });

  test('search map recentres after selecting a city on mobile', async ({
    page,
  }, testInfo) => {
    annotateFeature(testInfo, 'search.map', [
      'Later camera commands recenter the map after a place search.',
    ]);

    await page.setViewportSize({ width: 375, height: 667 });
    await page.goto('/search');
    await waitForSearchMap(page);

    await captureSection(
      page.getByRole('group', { name: 'Search settings' }),
      'mobile-search-toolbar',
    );
    await page.getByRole('button', { name: 'Search places' }).click();
    await page.getByRole('button', { name: 'Close place search' }).click();
    await expect(
      page.getByRole('textbox', { name: 'Search places' }),
    ).toBeHidden();
    await page.getByRole('button', { name: 'Search places' }).click();
    const searchInput = page.getByRole('textbox', { name: 'Search places' });
    await searchInput.fill('Berlin');
    await page
      .getByRole('list', { name: 'Place suggestions' })
      .getByRole('button')
      .click();
    await page.getByRole('button', { name: 'Back to map' }).click();

    const map = page.locator('.search-map');
    await expect
      .poll(async () => Number(await map.getAttribute('data-map-latitude')))
      .toBeCloseTo(52.52, 1);
    await expect
      .poll(async () => Number(await map.getAttribute('data-map-longitude')))
      .toBeCloseTo(13.405, 1);
    await expect.poll(() => readMapZoom(page)).toBeGreaterThan(8);
    await expect(page.locator('.maplibregl-canvas')).toBeVisible();
  });

  test('clicking a pin cluster zooms the map in to expand it', async ({
    context,
    page,
  }, testInfo) => {
    annotateFeature(testInfo, 'search.map', [
      'Nearby offers group into a single rendered cluster.',
      'Clicking a cluster zooms the map in to expand it.',
    ]);

    // Several offers sit on top of the seeded map centre so they render as one
    // cluster in the middle of the map canvas.
    await useMapRouteFixtures(context, { offers: 'clustered-offers.json' });
    await page.goto('/search');
    await waitForSearchMap(page);

    const initialZoom = await readMapZoom(page);
    expectPresent(initialZoom);
    expect(initialZoom).toBeLessThanOrEqual(7);

    const surface = page.locator(mapCanvas);
    // The cluster appears once the offers request completes; retry the click.
    await expect(async () => {
      const box = await surface.boundingBox();
      expectPresent(box);
      await surface.click({
        position: { x: box.width / 2, y: box.height / 2 },
      });
      await expect
        .poll(() => readMapZoom(page), { timeout: 2000 })
        .toBeGreaterThan(initialZoom + 0.5);
    }).toPass({ timeout: 20000 });
  });

  test('ignores a saved Community Notes preference on the web map', async ({
    page,
  }, testInfo) => {
    annotateFeature(testInfo, 'search.map', [
      'Legacy note preferences leave the offers map usable.',
    ]);
    await page.addInitScript(
      id =>
        localStorage.setItem(
          'search.filters.' + id,
          JSON.stringify({ communityNotes: true }),
        ),
      berlin.id,
    );
    const relayConnections: string[] = [];
    page.on('websocket', socket => relayConnections.push(socket.url()));
    await page.goto('/search');
    await waitForSearchMap(page);
    await expect(
      page.getByRole('group', { name: 'Map content' }),
    ).toBeVisible();
    await expect(
      page.getByRole('checkbox', { name: /community notes/i }),
    ).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'Nostroots' })).toHaveCount(0);
    expect(
      relayConnections.filter(
        url => new URL(url).hostname === 'relay.trustroots.org',
      ),
    ).toEqual([]);
  });
  test('turning Hosts off keeps meetup offers in the map request', async ({
    context,
    page,
  }, testInfo) => {
    annotateFeature(testInfo, 'search.map', [
      'Hosts can be hidden while meetup offers remain included.',
      'Offer searches retain the per-member request allowance when filters change.',
    ]);

    await context.unroute('**/api/offers?**');
    await page.goto('/search');

    const mapContent = page.getByRole('group', { name: 'Map content' });
    const hostsLabel = mapContent.locator('label').filter({ hasText: 'Hosts' });
    const hostsCheckbox = hostsLabel.locator('input[type="checkbox"]');
    await expect(hostsCheckbox).toBeChecked();

    const meetupOnlyResponse = page.waitForResponse(response => {
      if (!response.url().includes('/api/offers?')) return false;
      const rawFilters = new URL(response.url()).searchParams.get('filters');
      if (!rawFilters) return false;
      try {
        const { types } = JSON.parse(rawFilters);
        return Array.isArray(types) && types.join(',') === 'meet';
      } catch {
        return false;
      }
    });

    await hostsLabel.click();
    await expect(hostsCheckbox).not.toBeChecked();
    const response = await meetupOnlyResponse;
    expect(response.ok()).toBeTruthy();
    expect(response.headers()['ratelimit-policy']).toContain('q=60; w=60;');
  });

  test('map offers can be retried after a failed request', async ({
    page,
  }, testInfo) => {
    annotateFeature(testInfo, 'search.map', [
      'A failed map request can be retried without showing empty results.',
    ]);
    await page.route('**/api/offers?**', route =>
      route.fulfill({ status: 503, json: { message: 'Unavailable' } }),
    );
    await page.goto('/search');
    await waitForSearchMap(page);
    const alert = page.locator('.search-map').getByRole('alert');
    await expect(alert).toContainText('Could not load offers in this area.');
    await captureSection(alert, 'map-offers-retry');

    const sidebar = page.locator('.search-sidebar-container');
    await sidebar.getByRole('tab', { name: 'Results' }).click();
    await expect(sidebar.getByText(/no results are visible/i)).toHaveCount(0);
    await page.unroute('**/api/offers?**');
    await alert.getByRole('button', { name: 'Try again' }).click();
    await expect(alert).toHaveCount(0);
    await expect(
      sidebar.getByRole('list', { name: 'Visible search results' }),
    ).toBeVisible();
  });

  test('search map stays usable when offers fixture is empty', async ({
    context,
    page,
  }, testInfo) => {
    annotateFeature(testInfo, 'search.map', [
      'Empty map-offers fixture leaves the search map usable.',
    ]);

    await useMapRouteFixtures(context, { offers: 'empty-offers.json' });
    await page.goto('/search');
    await waitForSearchMap(page);

    const sidebar = page.locator('.search-sidebar-container');
    await expect(sidebar).toBeVisible();
    await sidebar.getByRole('tab', { name: 'Results' }).click();
    await expect(
      sidebar
        .locator('.search-sidebar-results')
        .getByText(/no results are visible in this map area/i),
    ).toBeVisible();
  });

  test('Results lists visible offers and opens their details', async ({
    context,
    page,
  }, testInfo) => {
    annotateFeature(testInfo, 'search.map', [
      'Results lists offers whose pins are visible in the current map area.',
      'Selecting a listed offer opens its details without moving the map.',
    ]);
    useElementScreenshot(testInfo, '.search-sidebar-container');

    await context.route('**/api/offers/665100000000000000000002', route =>
      route.fulfill({
        json: {
          _id: '665100000000000000000002',
          type: 'host',
          status: 'no',
          meetingStatus: 'maybe',
          noOfferDescription: 'Available for a walk by the river.',
          location: [52.51, 13.42],
          user: {
            displayName: 'Sample Guest',
            username: 'e2e-sample-guest',
          },
        },
      }),
    );
    await page.goto('/search');
    await waitForSearchMap(page);
    const sidebar = page.locator('.search-sidebar-container');
    const resultsTab = sidebar.getByRole('tab', { name: 'Results' });
    await resultsTab.focus();
    await page.keyboard.press('Enter');
    const resultList = sidebar.getByRole('list', {
      name: 'Visible search results',
    });
    await expect(resultList).toBeVisible();
    await expect(
      sidebar
        .getByRole('status')
        .filter({ hasText: 'Offers in this map area:' }),
    ).toContainText('Offers in this map area:');

    const visibleHost = resultList.getByRole('button', {
      name: /open hosting offer from berlin host · can host/i,
    });
    await expect(visibleHost).toBeVisible();
    await expect(visibleHost).toContainText('Can host');
    await visibleHost.focus();
    await page.keyboard.press('Enter');

    await expect(
      sidebar.locator('.search-result').getByText(/berlin host/i),
    ).toBeVisible();
    await expect(
      sidebar.locator('.search-result').getByText('Can host', { exact: true }),
    ).toBeVisible();
    await expect(page).toHaveURL(/offer=665100000000000000000001/);
    await sidebar.getByRole('button', { name: 'Back to results' }).focus();
    await page.keyboard.press('Enter');
    await expect(visibleHost).toBeVisible();
    await expect(visibleHost).toBeFocused();

    const meetingResult = resultList.getByRole('button', {
      name: 'Open meet offer from Sample Guest · Might meet',
    });
    await expect(meetingResult.locator('[data-slot="badge"]')).toHaveText([
      'Might meet',
    ]);
    await meetingResult.click();

    const card = sidebar.locator('.search-result');
    const badges = card.locator('[data-slot="badge"]');
    await expect(badges).toHaveText(['Might meet']);
    await expect(badges).toHaveAttribute('data-intent', 'info');
    await expect(card.getByText('Hosting', { exact: true })).toHaveCount(0);
    await expect(
      card.getByText('Available for a walk by the river.'),
    ).toBeVisible();
    await captureSection(card, 'map-meeting-only-desktop');

    await page.setViewportSize({ width: 390, height: 844 });
    await expect(badges).toBeVisible();
    await expect
      .poll(() =>
        card.evaluate(element => element.scrollWidth - element.clientWidth),
      )
      .toBeLessThanOrEqual(0);
    await captureSection(card, 'map-meeting-only-mobile');
  });

  test('map-area host controls sort results and filter the visible pins', async ({
    page,
  }, testInfo) => {
    annotateFeature(testInfo, 'search.map', [
      'Host controls are available after zooming without choosing a city.',
      'Filtering the list by gender or availability also filters map pins.',
    ]);
    await prepareRasterMap(page);
    const hosts = [
      {
        id: '665100000000000000000001',
        name: 'Aster Host',
        gender: 'female',
        status: 'yes',
        longitude: 13.405,
      },
      {
        id: '665100000000000000000002',
        name: 'Briar Host',
        gender: 'non-binary',
        status: 'maybe',
        longitude: 13.55,
      },
    ];
    await page.route('**/api/offers?**', route => {
      const params = new URL(route.request().url()).searchParams;
      const { gender, canHost } = JSON.parse(params.get('filters') ?? '{}');
      const matching = hosts.filter(
        host =>
          (!gender || host.gender === gender) &&
          (!canHost || host.status === 'yes'),
      );
      if (params.get('sort') === 'activity') matching.reverse();
      return route.fulfill({
        json: {
          type: 'FeatureCollection',
          features: matching.map(({ id, longitude, status }) => ({
            type: 'Feature',
            geometry: { type: 'Point', coordinates: [longitude, 52.52] },
            properties: { id, status, type: 'host', offer: `host-${status}` },
          })),
        },
      });
    });
    for (const host of hosts) {
      await page.route(`**/api/offers/${host.id}`, route =>
        route.fulfill({
          json: {
            _id: host.id,
            location: [52.52, host.longitude],
            status: host.status,
            type: 'host',
            user: {
              displayName: host.name,
              username: host.name.toLowerCase().replace(' ', '-'),
            },
          },
        }),
      );
    }

    await page.goto('/search');
    const map = page.locator('.search-map');
    const pins = map.locator('.leaflet-overlay-pane path.leaflet-interactive');
    await expect(pins).toHaveCount(2);
    const initialZoom = await readMapZoom(page);
    expectPresent(initialZoom);
    await map.getByRole('button', { name: 'Zoom in', exact: true }).click();
    await expect.poll(() => readMapZoom(page)).toBeGreaterThan(initialZoom);

    await page.getByRole('tab', { name: 'Results', exact: true }).click();
    const results = page.getByRole('list', { name: 'Visible search results' });
    const rows = results.getByRole('button');
    await expect(rows).toHaveCount(2);
    await page.getByLabel('Sort hosts').selectOption('activity');
    await expect(rows.first()).toHaveAccessibleName(/Briar Host/);
    await expect(pins).toHaveCount(2);

    const gender = page.getByLabel('Self-described gender');
    await gender.selectOption('non-binary');
    await expect(rows).toHaveCount(1);
    await expect(rows.first()).toHaveAccessibleName(/Briar Host/);
    await expect(pins).toHaveCount(1);

    await gender.selectOption('');
    await expect(rows).toHaveCount(2);
    await expect(pins).toHaveCount(2);
    await page.getByRole('checkbox', { name: 'Can host only' }).check();
    await expect(rows).toHaveCount(1);
    await expect(rows.first()).toHaveAccessibleName(/Aster Host/);
    await expect(pins).toHaveCount(1);
    expect(new URL(page.url()).searchParams.has('location')).toBe(false);
  });

  for (const [screen, width] of [
    ['desktop', 1200],
    ['mobile', 390],
  ] as const) {
    test(`city host search preserves sorted and filtered results on ${screen}`, async ({
      page,
    }, testInfo) => {
      annotateFeature(testInfo, 'search.map', [
        'Selecting a city opens a host list using the city bounds.',
        'City hosts can be sorted, filtered and opened without choosing a map pin.',
      ]);
      await page.setViewportSize({ width, height: 844 });
      const hosts = [
        {
          _id: '665100000000000000000001',
          user: { displayName: 'Aster Host', username: 'aster-host' },
          status: 'yes',
          experienceCount: 1,
          recommendations: { positive: 1, negative: 0, neutral: 0 },
          age: 35,
        },
        {
          _id: '665100000000000000000002',
          user: { displayName: 'Briar Host', username: 'briar-host' },
          status: 'maybe',
          experienceCount: 4,
          recommendations: { positive: 1, negative: 1, neutral: 1 },
        },
      ];
      await page.route('**/api/offers?**', route => {
        const { searchParams } = new URL(route.request().url());
        if (searchParams.get('view') !== 'place-hosts') return route.fallback();
        expect(searchParams.get('northEastLat')).toBe('52.6755');
        expect(searchParams.get('northEastLng')).toBe('13.7611');
        expect(searchParams.get('southWestLat')).toBe('52.3383');
        expect(searchParams.get('southWestLng')).toBe('13.0884');
        const matching =
          searchParams.get('canHost') === 'true' ||
          searchParams.get('gender') === 'non-binary'
            ? hosts.slice(0, 1)
            : [...hosts];
        if (searchParams.get('sort') === 'experiences') matching.reverse();
        return route.fulfill({
          json: {
            offers: matching.map(host => ({
              ...host,
              type: 'host',
              activity: 'past-month',
              location: [52.51, 13.42],
            })),
          },
        });
      });
      await page.route('**/api/offers/665100000000000000000001', route =>
        route.fulfill({
          json: {
            ...hosts[0],
            type: 'host',
            location: [52.51, 13.42],
            description: 'Room for a guest.',
          },
        }),
      );
      await page.clock.install();
      const geocoderPaths: string[] = [];
      page.on('request', request => {
        const path = decodeURIComponent(new URL(request.url()).pathname);
        if (path.startsWith('/geocoding/v5/mapbox.places/')) {
          geocoderPaths.push(path);
        }
      });
      await page.goto('/search');
      if (screen === 'mobile') {
        await page.getByRole('button', { name: 'Search places' }).click();
      }
      const searchInput = page.getByRole('textbox', { name: 'Search places' });
      await searchInput.fill('Berlin');
      if (screen === 'desktop') {
        await searchInput.press('Enter');
        await expect(searchInput).toHaveValue('Berlin, Germany');
      } else {
        await page.getByRole('button', { name: 'Berlin, Germany' }).click();
      }
      const results = page.getByRole('region', {
        name: 'Search results',
        exact: true,
      });
      const list = results.getByRole('table', { name: 'City hosts' });
      const rows = list.getByRole('button');
      await expect(rows.first()).toHaveAccessibleName(/Aster Host/);
      // Advance past autocomplete's debounce after the selected title renders.
      await page.clock.fastForward(1000);
      expect(geocoderPaths).toContain(
        '/geocoding/v5/mapbox.places/Berlin.json',
      );
      expect(geocoderPaths).not.toContain(
        '/geocoding/v5/mapbox.places/Berlin, Germany.json',
      );
      await expect(
        page.getByRole('list', { name: 'Place suggestions' }),
      ).toBeHidden();
      await expect(
        list.getByRole('columnheader', { name: 'Public Experiences' }),
      ).toBeVisible();
      const firstHost = list.getByRole('row').nth(1);
      await expect(
        firstHost.getByRole('cell', {
          name: '1 total 1 positive 0 negative 0 neutral',
          exact: true,
        }),
      ).toBeVisible();
      await expect(
        list.getByRole('cell', {
          name: '4 total 1 positive 1 negative 1 neutral',
        }),
      ).toBeVisible();
      await expect(firstHost).toContainText('Age 35');
      await expect(
        firstHost.getByRole('cell', { name: 'Past month', exact: true }),
      ).toBeVisible();
      await expect
        .poll(() =>
          list.evaluate(table => table.scrollWidth - table.clientWidth),
        )
        .toBeLessThanOrEqual(0);
      await captureSection(results, `city-host-results-${screen}`);
      const sort = results.getByLabel('Sort hosts');
      await sort.selectOption('experiences');
      await expect(rows.first()).toHaveAccessibleName(/Briar Host/);
      const canHost = results.getByRole('checkbox', { name: 'Can host only' });
      const gender = results.getByLabel('Self-described gender');
      await gender.selectOption('non-binary');
      await expect(rows).toHaveCount(1);
      await expect(rows.first()).toHaveAccessibleName(/Aster Host/);
      await captureSection(results, `city-host-gender-filter-${screen}`);
      await gender.selectOption('');
      await expect(rows).toHaveCount(2);
      await gender.selectOption('non-binary');
      await canHost.check();
      await expect(rows).toHaveCount(1);
      await rows.first().click();
      await expect(
        results.getByRole('link', { name: /Aster Host/ }),
      ).toBeVisible();
      await results.getByRole('button', { name: 'Back to results' }).click();
      await expect(sort).toHaveValue('experiences');
      await expect(canHost).toBeChecked();
      await expect(gender).toHaveValue('non-binary');
      await expect(rows).toHaveCount(1);
      await expect(rows.first()).toBeFocused();

      await page.goBack();
      await expect(page).not.toHaveURL(/[?&]location=/);
      await expect(list).toHaveCount(0);
      await page.goForward();
      await expect(list).toBeVisible();
      if (screen === 'mobile') {
        await results.getByRole('button', { name: 'Back to map' }).click();
        await page.getByRole('button', { name: 'Search places' }).click();
      }
      await page.getByRole('button', { name: 'Clear location search' }).click();
      await expect(page).not.toHaveURL(/[?&]location=/);
      await expect(list).toHaveCount(0);
    });
  }

  test('offer deep-link uses fixture offer data in the sidebar', async ({
    page,
  }, testInfo) => {
    annotateFeature(testInfo, 'search.map', [
      'Rendered map offer deep-link opens deterministic sidebar data.',
    ]);

    await page.setViewportSize({ width: 1024, height: 800 });
    await page.goto('/search?offer=665100000000000000000001');
    await waitForSearchMap(page);

    const result = page
      .locator('.search-sidebar-results .search-result')
      .filter({ hasText: /E2E offline map host offer/i });

    await expect(result).toBeVisible();
    const header = page.locator('#tr-header');
    await header.getByRole('link', { name: 'Search hosts' }).hover();
    await header.getByRole('link', { name: 'Find member by name' }).click();
    await page.getByRole('link', { name: 'Back to map' }).click();
    await expect(page).toHaveURL(/offer=665100000000000000000001/);
    await expect(result).toBeVisible();
    await page.locator('html').evaluate(element => {
      element.style.fontSize = '200%';
    });
    await expect(
      result.getByRole('link', { name: /Berlin Host/i }),
    ).toBeVisible();
    await expect
      .poll(() => result.evaluate(element => element.scrollWidth))
      .toBeLessThanOrEqual(
        await result.evaluate(element => element.clientWidth),
      );
  });

  test('device location centres search only after activation and preserves filters', async ({
    page,
  }, testInfo) => {
    annotateFeature(testInfo, 'search.map', [
      'Opening search does not request device location.',
      'Activating device location centres the map at zoom 13 and clears the selected offer.',
      'Device location preserves the member’s search filters.',
    ]);
    await mockDeviceLocation(page, 0, 0);
    await page.goto('/search');
    await waitForSearchMap(page);
    await expect
      .poll(() => page.evaluate(() => window.__deviceLocationRequests))
      .toBe(0);

    const volunteering = page.getByRole('checkbox', {
      name: 'Offers volunteering',
    });
    await volunteering.check();
    await expect(volunteering).toBeChecked();

    await page.goto('/search?offer=665100000000000000000001');
    await waitForSearchMap(page);
    await expect(page).toHaveURL(/offer=665100000000000000000001/);
    await page.getByRole('tab', { name: /Filters/ }).click();
    await expect(volunteering).toBeChecked();
    await expect
      .poll(() => page.evaluate(() => window.__deviceLocationRequests))
      .toBe(0);

    await page
      .getByRole('button', { name: 'Use my location', exact: true })
      .click();
    await expect
      .poll(() => page.evaluate(() => window.__deviceLocationRequests))
      .toBe(1);
    await expect.poll(() => readMapZoom(page)).toBe(13);
    await expect
      .poll(() =>
        page.evaluate(() => {
          const raw = localStorage.getItem('search-map-location');
          return raw ? JSON.parse(raw) : null;
        }),
      )
      .toMatchObject({ latitude: 0, longitude: 0, zoom: 13 });
    await expect(page).not.toHaveURL(/offer=/);
    await expect(volunteering).toBeChecked();
    expect(
      await page.evaluate(() => window.__deviceLocationRequestOptions),
    ).toMatchObject({
      enableHighAccuracy: false,
      timeout: 15000,
      maximumAge: 0,
    });
    await page.screenshot({
      path: testInfo.outputPath('device-location-search-desktop.png'),
    });
  });

  test('device location centres the search map at zoom 13 from an open offer', async ({
    page,
  }, testInfo) => {
    annotateFeature(testInfo, 'search.map', [
      'Activating device location centres the map at zoom 13 and clears the selected offer.',
    ]);
    await mockDeviceLocation(page, -23.55, -46.63);
    await page.goto('/search?offer=665100000000000000000001');
    await waitForSearchMap(page);
    await page
      .getByRole('button', { name: 'Use my location', exact: true })
      .click();
    await expect.poll(() => readMapZoom(page)).toBe(13);
    await expect
      .poll(() =>
        page.evaluate(() => {
          const raw = localStorage.getItem('search-map-location');
          return raw ? JSON.parse(raw) : null;
        }),
      )
      .toMatchObject({ latitude: -23.55, longitude: -46.63, zoom: 13 });
    await expect(page).not.toHaveURL(/offer=/);
  });

  test('mobile search offers a retryable device location action and manual fallback', async ({
    page,
  }, testInfo) => {
    annotateFeature(testInfo, 'search.map', [
      'Mobile search exposes device location after opening place search.',
      'Denied device location gives accessible feedback and leaves manual search available.',
    ]);
    await page.setViewportSize({ width: 390, height: 844 });
    await mockDeviceLocationFailure(page);
    await page.route('**/api/map-default-location', route =>
      route.fulfill({ json: { location: null } }),
    );
    await page.goto('/search');
    await waitForSearchMap(page);
    await page.getByRole('button', { name: 'Search places' }).click();

    const map = page.locator('.search-map');
    const originalMapState = {
      latitude: await map.getAttribute('data-map-latitude'),
      longitude: await map.getAttribute('data-map-longitude'),
      zoom: await map.getAttribute('data-map-zoom'),
    };
    const placePanel = page.locator('.search-map-place');
    const searchInput = placePanel.getByRole('textbox', {
      name: 'Search places',
    });
    const locate = page.getByRole('button', {
      name: 'Use my location',
      exact: true,
    });
    await expect(searchInput).toBeVisible();
    await expect(locate).toBeVisible();
    await locate.focus();
    await expect(locate).toBeFocused();
    const focusStyle = await locate.evaluate(element => ({
      outlineStyle: getComputedStyle(element).outlineStyle,
      boxShadow: getComputedStyle(element).boxShadow,
    }));
    expect(
      focusStyle.outlineStyle !== 'none' || focusStyle.boxShadow !== 'none',
    ).toBe(true);
    await locate.click();
    const status = page.locator('.device-location-control').getByRole('status');
    await expect(status).toHaveText(
      'Location access denied. Enable it in your browser or choose a location. Approximate location unavailable.',
    );
    await expect(status).toBeInViewport();
    await expect(searchInput).toBeVisible();
    await expect(searchInput).toBeEditable();
    await expect(map).toHaveAttribute(
      'data-map-latitude',
      originalMapState.latitude!,
    );
    await expect(map).toHaveAttribute(
      'data-map-longitude',
      originalMapState.longitude!,
    );
    await expect(map).toHaveAttribute('data-map-zoom', originalMapState.zoom!);
    await expect(locate).toBeEnabled();
    await locate.click();
    await expect
      .poll(() => page.evaluate(() => window.__deviceLocationRequests))
      .toBe(2);
    await expect(status).toHaveText(
      'Location access denied. Enable it in your browser or choose a location. Approximate location unavailable.',
    );

    await page.screenshot({
      path: testInfo.outputPath('device-location-search-mobile.png'),
    });
    await expect(status).toBeHidden({ timeout: 12000 });
    await locate.click();
    await expect(status).toBeVisible();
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
              id: 'place.manual-fallback',
              text: 'Example Harbour',
              center: [-46.63, -23.55],
            },
          ],
        }),
      }),
    );
    await searchInput.fill('Example Harbour');
    await searchInput.press('Enter');
    await expect(
      page.getByRole('heading', { name: 'Hosts in Example Harbour' }),
    ).toBeVisible();
    await page.getByRole('button', { name: 'Back to map' }).click();
    await expect
      .poll(async () => Number(await map.getAttribute('data-map-latitude')))
      .toBeCloseTo(-23.55, 4);
    await expect
      .poll(async () => Number(await map.getAttribute('data-map-longitude')))
      .toBeCloseTo(-46.63, 4);
  });

  test('trackpad zoom out preserves the searched place', async ({
    page,
  }, testInfo) => {
    annotateFeature(testInfo, 'search.map', [
      'Trackpad pinch zoom preserves the centre selected by place search.',
    ]);
    // A fictional destination far from the seeded initial viewport makes a
    // reset distinguishable from the small camera movement caused by zooming.
    await page.route('**/geocoding/v5/mapbox.places/**', route =>
      route.fulfill({
        json: {
          type: 'FeatureCollection',
          features: [
            {
              id: 'place.test-destination',
              type: 'Feature',
              place_type: ['place'],
              text: 'Test Harbour',
              place_name: 'Test Harbour',
              center: [-60, 20],
              bbox: [-60.2, 19.8, -59.8, 20.2],
            },
          ],
        },
      }),
    );
    await page.goto('/search');
    await waitForSearchMap(page);
    const input = page.getByRole('textbox', { name: 'Search places' });
    await input.fill('Test Harbour');
    await page
      .getByRole('button', { name: 'Test Harbour', exact: true })
      .click();
    await expect(
      page.getByRole('list', { name: 'Place suggestions' }),
    ).toBeHidden();
    // Reading the live zoom avoids waiting for debounced localStorage, which
    // would hide a reset occurring immediately after selecting the result.
    await expect.poll(() => readMapZoom(page)).toBeGreaterThan(7);
    const searchedZoom = await readMapZoom(page);
    expectPresent(searchedZoom);
    await page.locator(mapCanvas).dispatchEvent('wheel', {
      ctrlKey: true,
      deltaY: 100,
      deltaMode: 0,
    });
    await expect.poll(() => readMapZoom(page)).toBeCloseTo(searchedZoom - 1, 5);
    await expect
      .poll(() =>
        page.evaluate(() => {
          const raw = window.localStorage.getItem('search-map-location');
          if (!raw) return null;
          const { latitude, longitude } = JSON.parse(raw);
          return {
            latitude: Math.round(latitude),
            longitude: Math.round(longitude),
          };
        }),
      )
      .toEqual({ latitude: 20, longitude: -60 });
  });

  test('location search accepts a place with Enter', async ({
    page,
  }, testInfo) => {
    annotateFeature(testInfo, 'profile.edit-locations', [
      'Geocoding/map interactions are stubbed deterministically.',
    ]);

    await page.setViewportSize({ width: 375, height: 667 });
    await page.goto('/search');
    await waitForSearchMap(page);
    await page.getByRole('button', { name: 'Search places' }).click();
    const searchInput = page.getByRole('textbox', { name: 'Search places' });
    await searchInput.fill('Berlin');
    await searchInput.press('Enter');

    await expect(searchInput).toBeHidden();
    await expect(
      page.getByRole('heading', { name: 'Hosts in Berlin, Germany' }),
    ).toBeVisible();
    await page.getByRole('button', { name: 'Back to map' }).click();
    await expect(page.locator('.search-map')).toBeVisible();
  });

  test('shows local and English names for the same place', async ({
    page,
  }, testInfo) => {
    annotateFeature(testInfo, 'profile.edit-locations', [
      'Geocoding/map interactions are stubbed deterministically.',
    ]);

    await page.route(
      '**/geocoding/v5/mapbox.places/Alderhaven.json?*',
      route => {
        const language = new URL(route.request().url()).searchParams.get(
          'language',
        );
        return route.fulfill({
          json: {
            features: [
              {
                id: 'place.alderhaven',
                text: language === 'en' ? 'Alderhaven' : 'アルダーヘイヴン',
                center: [135, 35],
                context: [{ id: 'country.fixture', text: 'Japan' }],
              },
            ],
          },
        });
      },
    );

    await page.setViewportSize({ width: 375, height: 667 });
    await page.goto('/search');
    await waitForSearchMap(page);
    await page.getByRole('button', { name: 'Search places' }).click();
    await page
      .getByRole('textbox', { name: 'Search places' })
      .fill('Alderhaven');
    await page
      .getByRole('button', { name: 'Alderhaven, Japan (アルダーヘイヴン)' })
      .click();

    await expect(
      page.getByRole('heading', { name: 'Hosts in Alderhaven, Japan' }),
    ).toBeVisible();
  });

  test('location search uses deterministic geocoding fixture', async ({
    page,
  }, testInfo) => {
    annotateFeature(testInfo, 'profile.edit-locations', [
      'Geocoding/map interactions are stubbed deterministically.',
    ]);

    const geocodeResponse = page.waitForResponse(response =>
      response.url().includes('/geocoding/v5/mapbox.places/Berlin.json'),
    );
    await page.goto('/search?location=Berlin');
    await geocodeResponse;

    await waitForSearchMap(page);
    await expect(page.locator('.search-map')).toBeVisible();
  });
});
