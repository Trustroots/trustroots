/* global getComputedStyle */
import {
  expectPresent,
  annotateFeature,
  captureSection,
  expect,
  test,
  useViewportScreenshot,
} from '../../support/fixtures.mts';
import { SEEDED_ADMIN, signInViaApi } from '../../support/helpers.mts';
import type { Locator } from '@playwright/test';

async function expectTricon(locator: Locator): Promise<void> {
  await expect(locator).toBeVisible();
  const style = await locator.evaluate(icon => {
    const pseudo = getComputedStyle(icon, '::before');
    return { content: pseudo.content, family: pseudo.fontFamily };
  });
  expect(style.family).toContain('tricons');
  expect(style.content).not.toBe('none');
}

async function expectPlaceBordersAligned(place: Locator): Promise<void> {
  const input = await place.locator('input[type="text"]').boundingBox();
  const button = await place
    .getByRole('button', { name: 'Clear location search' })
    .boundingBox();

  expect(input).not.toBeNull();
  expectPresent(input);
  expect(button).not.toBeNull();
  expectPresent(button);
  expect(
    Math.abs(input.y + input.height - button.y - button.height),
  ).toBeLessThan(1);
}

test('home circles have room below the preceding image', async ({
  page,
}, testInfo) => {
  annotateFeature(testInfo, 'public.home', [
    'Home circles have space below the preceding image at desktop and mobile widths.',
  ]);

  await page.goto('/');
  const section = page.locator('.home-how:has(.tribe-image)');
  await expect(section).toBeVisible();
  const desktopSection = await section.boundingBox();
  const desktopImage = section.locator('.tribe-image:visible').first();
  await expect(desktopImage).toHaveCSS('border-radius', '50%');
  const desktopCircle = await desktopImage.boundingBox();
  expectPresent(desktopCircle);
  expectPresent(desktopSection);
  expect(desktopCircle.y - desktopSection.y).toBeGreaterThanOrEqual(75);
  await captureSection(section, 'home-circles-desktop');

  await page.setViewportSize({ width: 390, height: 844 });
  const mobileSection = await section.boundingBox();
  const mobileImage = section.locator('.tribe-xs:visible').first();
  await expect(mobileImage).toHaveCSS('border-radius', '50%');
  const mobileCircle = await mobileImage.boundingBox();
  expectPresent(mobileCircle);
  expectPresent(mobileSection);
  expect(mobileCircle.y - mobileSection.y).toBeGreaterThanOrEqual(75);
  await captureSection(section, 'home-circles-mobile');
});

test('primary navigation links show a hover state', async ({ page }) => {
  await signInViaApi(page, undefined, SEEDED_ADMIN);
  await page.goto('/search');

  const circlesLink = page.locator(
    '#tr-header .nav-header-primary a[href="/circles"]',
  );
  const background = await circlesLink.evaluate(
    link => getComputedStyle(link).backgroundColor,
  );

  await circlesLink.hover();
  await expect(circlesLink).not.toHaveCSS('background-color', background);
});

test('place borders and account checkbox spacing survive Bootstrap 5', async ({
  page,
}, testInfo) => {
  useViewportScreenshot(testInfo);
  annotateFeature(testInfo, 'search.map', [
    'The place search input and clear button share a bottom border at desktop and mobile widths.',
  ]);
  annotateFeature(testInfo, 'account.details-update', [
    'The community newsletter checkbox has space before its label.',
  ]);

  await page.goto('/signin');
  await expectTricon(
    page
      .getByRole('button', { name: 'Toggle password visibility' })
      .locator('.icon-eye'),
  );

  await signInViaApi(page, undefined, SEEDED_ADMIN);
  await page.goto('/search');
  const desktopPlace = page.locator('.search-sidebar-section .search-place');
  await expect(desktopPlace).toBeVisible();
  await expectPlaceBordersAligned(desktopPlace);
  await expectTricon(
    page.locator('.search-sidebar-tabs .icon-sliders').first(),
  );

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/search');
  await expectTricon(page.locator('#tr-header a[href="/search"] .icon-search'));
  await page.getByRole('button', { name: /search places/i }).click();
  const mobilePlace = page.locator('.search-map-place .search-place');
  await expect(mobilePlace).toBeVisible();
  await expect(
    mobilePlace.getByRole('button', { name: 'Close place search' }),
  ).toBeVisible();
  await mobilePlace.locator('input[type="text"]').fill('Lo');
  await expectPlaceBordersAligned(mobilePlace);

  await page.goto('/profile/edit/account');
  const accountNavigation = page.locator('.profile-edit-navbar-mobile');
  const navigationBounds = await accountNavigation.boundingBox();
  expectPresent(navigationBounds);
  expect(navigationBounds.height).toBeLessThan(80);
  const accountIcon = accountNavigation.locator('.icon-cog');
  await expectTricon(accountIcon);
  const firstIcon = await accountNavigation
    .locator('li:first-child i')
    .boundingBox();
  const lastIcon = await accountNavigation
    .locator('li:last-child i')
    .boundingBox();
  expectPresent(firstIcon);
  expectPresent(lastIcon);
  expect(lastIcon.x).toBeGreaterThan(firstIcon.x);
  const newsletter = page.getByRole('checkbox', {
    name: 'Community newsletter',
  });
  await expect(newsletter).toBeVisible();
  const checkbox = await newsletter.boundingBox();
  const text = await page
    .getByText('Community newsletter', { exact: true })
    .boundingBox();
  expect(checkbox).not.toBeNull();
  expectPresent(checkbox);
  expect(text).not.toBeNull();
  expectPresent(text);
  expect(text.x - checkbox.x - checkbox.width).toBeGreaterThanOrEqual(6);
});
