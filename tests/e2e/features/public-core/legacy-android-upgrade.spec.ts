/* global window, document, MessageEvent */
import {
  annotateFeature,
  captureSection,
  expect,
  test,
} from '../../support/fixtures.mts';

test('keeps the unsupported app warning visible after closing the instructions', async ({
  page,
}, testInfo) => {
  annotateFeature(testInfo, 'public.android-preview', [
    'The old Android app keeps the warning visible and offers switching instructions.',
  ]);
  await page.setViewportSize({ width: 360, height: 640 });
  const notice = page.getByRole('note').filter({
    hasText: 'This app is no longer supported.',
  });
  const dialog = page.getByRole('dialog', {
    name: 'Switch to the new Trustroots app for Android',
  });
  const header = page.locator('#tr-header');
  const download = header.getByRole('link', {
    name: 'Download Android preview (APK)',
  });
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'userAgentData', {
      value: { platform: 'Android' },
    });
  });
  await page.goto('/?app');
  await expect(download).toBeVisible();
  await expect(notice).toHaveCount(0);

  await page.addInitScript(() => {
    window.localStorage.setItem(
      'trustroots:legacy-android-upgrade-dismissed',
      'true',
    );
    // The archived Expo APK sends this message on the Android WebView document.
    const messages: string[] = [];
    Object.assign(window, {
      trMobileApp: { os: 'android', version: '1.3.0' },
      ReactNativeWebView: {
        postMessage: (message: string) => messages.push(message),
      },
      legacyAppMessages: messages,
    });
    window.setInterval(() => {
      document.dispatchEvent(
        new MessageEvent('message', { data: 'trMobileAppInit' }),
      );
    }, 1500);
  });
  await page.reload();
  await expect(header.getByRole('note')).toBeInViewport({ ratio: 1 });
  await expect(download).toHaveCount(0);
  await expect(dialog).toHaveCount(0);
  await captureSection(notice, 'legacy-android-warning');

  const instructions = notice.getByRole('button', { name: 'How to switch' });
  await instructions.click();
  await expect(dialog).toContainText('Open the other Trustroots icon');
  await expect(dialog).toContainText('Downloads. Tap Install, then Open.');
  await expect(dialog).toContainText(
    'Sign in to the new app with your existing Trustroots account. Then uninstall this old app.',
  );
  await captureSection(dialog, 'legacy-android-instructions');
  await dialog.getByRole('link', { name: 'Download for Android' }).click();
  expect(
    await page.evaluate(() => Reflect.get(window, 'legacyAppMessages')),
  ).toEqual([
    JSON.stringify({
      action: 'openUrl',
      url: 'https://team.trustroots.org/apps/latest-apk/',
    }),
  ]);

  await dialog.getByRole('button', { name: 'Close' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(notice).toBeVisible();
  await page.reload();
  await expect(
    page.getByRole('navigation', { name: 'Page navigation' }),
  ).toBeVisible();
  await expect(notice).toBeVisible();
  await expect(dialog).toHaveCount(0);
  await expect(download).toHaveCount(0);

  await page.goto('/signin');
  await expect(header).toHaveCount(0);
  await expect(notice).toBeVisible();
  await instructions.click();
  await expect(dialog).toBeVisible();
});
