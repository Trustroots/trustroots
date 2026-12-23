import { useEffect, useState } from 'react';

declare global {
  interface Window {
    trMobileApp?: { os?: string };
    ReactNativeWebView?: { postMessage: (message: string) => void };
  }
}

function hasLegacyAndroidBridge() {
  return (
    window.trMobileApp?.os === 'android' &&
    typeof window.ReactNativeWebView?.postMessage === 'function'
  );
}

export function useLegacyAndroidApp() {
  const [isLegacyAndroid, setLegacyAndroid] = useState(hasLegacyAndroidBridge);

  useEffect(() => {
    if (isLegacyAndroid) return;

    function onAppMessage(event: Event) {
      if (
        'data' in event &&
        event.data === 'trMobileAppInit' &&
        hasLegacyAndroidBridge()
      ) {
        setLegacyAndroid(true);
      }
    }

    // Expo can inject the bridge between render and this effect, or later
    // when it sends its repeated ready message on the document.
    document.addEventListener('message', onAppMessage);
    if (hasLegacyAndroidBridge()) setLegacyAndroid(true);
    return () => document.removeEventListener('message', onAppMessage);
  }, [isLegacyAndroid]);

  return isLegacyAndroid;
}
