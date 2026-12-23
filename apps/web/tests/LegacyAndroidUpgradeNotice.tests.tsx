import '@/config/client/i18n';
import React from 'react';
import {
  act,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
} from '@testing-library/react';
import LegacyAndroidUpgradeNotice from '@/apps/web/src/components/LegacyAndroidUpgradeNotice';
import { useLegacyAndroidApp } from '@/apps/web/src/use-legacy-android-app';

function signalReady() {
  document.dispatchEvent(
    new MessageEvent('message', { data: 'trMobileAppInit' }),
  );
}

afterEach(() => {
  vi.restoreAllMocks();
  window.localStorage.clear();
  delete window.trMobileApp;
  delete window.ReactNativeWebView;
});

it('ignores normal browsers, unrelated messages and non-Android app markers', () => {
  const { result } = renderHook(useLegacyAndroidApp);
  act(signalReady);
  expect(result.current).toBe(false);

  window.trMobileApp = { os: 'android' };
  act(signalReady);
  expect(result.current).toBe(false);

  window.ReactNativeWebView = { postMessage: vi.fn() };
  window.trMobileApp = { os: 'ios' };
  act(signalReady);
  expect(result.current).toBe(false);

  window.trMobileApp = { os: 'android' };
  act(() => document.dispatchEvent(new Event('message')));
  act(() =>
    document.dispatchEvent(new MessageEvent('message', { data: 'other' })),
  );
  expect(result.current).toBe(false);
});

it('detects late Expo injection and ignores repeated signals', () => {
  const { result } = renderHook(useLegacyAndroidApp);
  window.trMobileApp = { os: 'android' };
  window.ReactNativeWebView = { postMessage: vi.fn() };
  act(signalReady);
  expect(result.current).toBe(true);
  act(signalReady);
  expect(result.current).toBe(true);
});

it('detects a bridge injected between render and the first effect', () => {
  const { result } = renderHook(() => {
    const legacy = useLegacyAndroidApp();
    React.useLayoutEffect(() => {
      window.trMobileApp = { os: 'android' };
      window.ReactNativeWebView = { postMessage: vi.fn() };
    }, []);
    return legacy;
  });
  expect(result.current).toBe(true);
});

it('recognises the old app even after the previous notice was dismissed', () => {
  window.localStorage.setItem(
    'trustroots:legacy-android-upgrade-dismissed',
    'true',
  );
  window.trMobileApp = { os: 'android' };
  window.ReactNativeWebView = { postMessage: vi.fn() };
  const { result } = renderHook(useLegacyAndroidApp);
  expect(result.current).toBe(true);
});

function openInstructions() {
  fireEvent.click(screen.getByRole('button', { name: 'How to switch' }));
  return screen.getByRole('dialog', {
    name: 'Switch to the new Trustroots app for Android',
  });
}

it('keeps the warning visible when instructions are closed or the app reopens', async () => {
  vi.spyOn(window, 'localStorage', 'get').mockImplementation(() => {
    throw new DOMException('Storage blocked');
  });
  window.trMobileApp = { os: 'android' };
  const postMessage = vi.fn();
  window.ReactNativeWebView = { postMessage };
  const { result } = renderHook(useLegacyAndroidApp);
  expect(result.current).toBe(true);

  const { unmount } = render(<LegacyAndroidUpgradeNotice />);
  expect(screen.getByRole('note')).toHaveTextContent(
    'This app is no longer supported.',
  );
  expect(screen.queryByRole('dialog')).toBeNull();
  const dialog = openInstructions();
  expect(dialog).toHaveTextContent('Open the other Trustroots icon');
  expect(dialog).toHaveTextContent('Downloads. Tap Install, then Open.');
  expect(dialog).toHaveTextContent(
    'Sign in to the new app with your existing Trustroots account. Then uninstall this old app.',
  );
  expect(dialog).toHaveTextContent('the icon that opened this message');
  fireEvent.click(screen.getByRole('button', { name: 'Close' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(screen.getByRole('note')).toBeVisible();
  expect(postMessage).not.toHaveBeenCalled();

  unmount();
  render(<LegacyAndroidUpgradeNotice />);
  expect(screen.getByRole('note')).toBeVisible();
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(openInstructions()).toBeVisible();
});

it('only opens the signed APK page on an explicit download request', () => {
  const postMessage = vi.fn();
  window.ReactNativeWebView = { postMessage };
  render(<LegacyAndroidUpgradeNotice />);
  openInstructions();
  expect(postMessage).not.toHaveBeenCalled();

  const download = screen.getByRole('link', { name: 'Download for Android' });
  const url = 'https://team.trustroots.org/apps/latest-apk/';
  expect(download).toHaveAttribute('href', url);
  expect(fireEvent.click(download)).toBe(false);
  expect(postMessage).toHaveBeenCalledWith(
    JSON.stringify({ action: 'openUrl', url }),
  );
});

it('keeps the actual download link usable if the bridge becomes unavailable', () => {
  window.trMobileApp = { os: 'android' };
  window.ReactNativeWebView = { postMessage: vi.fn() };
  render(<LegacyAndroidUpgradeNotice />);
  openInstructions();
  delete window.ReactNativeWebView;

  const download = screen.getByRole('link', { name: 'Download for Android' });
  // Observe the uncancelled click without navigating jsdom away from the page.
  const observeClick = vi.fn((event: MouseEvent) => {
    const preventedByLink = event.defaultPrevented;
    event.preventDefault();
    return preventedByLink;
  });
  window.addEventListener('click', observeClick, { once: true });
  fireEvent.click(download);
  expect(observeClick).toHaveReturnedWith(false);
});
