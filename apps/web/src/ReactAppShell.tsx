import {
  Outlet,
  useLocation,
  useMatches,
  useRouter,
} from '@tanstack/react-router';
import React, { useEffect } from 'react';

import AppHeader from '@/apps/web/src/components/AppHeader.component';
import NotFoundPage from '@/modules/core/client/components/NotFoundPage.component';
import { useAuth } from '@trustroots/core/auth';
import { useSettings } from '@trustroots/core/app-context';
import ReactFooter from './ReactFooter';
import LegacyAndroidUpgradeNotice from './components/LegacyAndroidUpgradeNotice';
import { useLegacyAndroidApp } from './use-legacy-android-app';
import { matchAppRoute } from './route-options';
import { getClientNavigationTarget } from './shell-helpers';

export default function ReactAppShell() {
  const { build } = useSettings();
  const { user } = useAuth();
  const router = useRouter();
  const legacyAndroid = useLegacyAndroidApp();
  const currentPath = useLocation({ select: location => location.pathname });
  const route = useMatches({
    select: matches => matches[matches.length - 1]?.staticData,
  });
  const redirectToNotFound =
    currentPath !== '/not-found' && !matchAppRoute(router, currentPath);

  // The prerendered root guard may be skipped on the initial document load.
  useEffect(() => {
    if (redirectToNotFound) {
      void router.navigate({ to: '/not-found', replace: true });
    }
  }, [redirectToNotFound, router]);

  useEffect(() => {
    const handleDocumentClick = (event: MouseEvent) => {
      const target = getClientNavigationTarget(event);
      if (
        !target ||
        !matchAppRoute(router, new URL(target, window.location.href).pathname)
      ) {
        return;
      }

      event.preventDefault();
      void router.navigate({ href: target });
    };

    document.addEventListener('click', handleDocumentClick);

    return () => document.removeEventListener('click', handleDocumentClick);
  }, [router]);

  return (
    <>
      <div id="tr-wrap">
        {!route?.headerHidden && (
          <AppHeader
            currentPath={currentPath}
            user={user}
            legacyAndroid={legacyAndroid}
          />
        )}
        {/* Keep clipping and contain margins without making this article
            the scroll container for sticky navigation. */}
        <article
          className="content tw:has-[[data-sticky-nav]]:flow-root tw:has-[[data-sticky-nav]]:overflow-clip!"
          id="tr-main"
          role="main"
          tabIndex={-1}
        >
          {route?.headerHidden && legacyAndroid && (
            <LegacyAndroidUpgradeNotice />
          )}
          {redirectToNotFound ? <NotFoundPage /> : <Outlet />}
        </article>
      </div>
      {!route?.footerHidden && (
        <ReactFooter
          build={build as React.ComponentProps<typeof ReactFooter>['build']}
          variant={route?.footerVariant}
        />
      )}
    </>
  );
}
