import React, { useEffect, useRef } from 'react';
import { useLocation } from '@tanstack/react-router';
import { Button } from '@trustroots/ui/Button';
import { useTranslation } from 'react-i18next';

// Internal dependencies
import type { AuthUser } from '@trustroots/core/auth';
import LegacyAndroidUpgradeNotice from './LegacyAndroidUpgradeNotice';
import NavigationLoggedIn from './NavigationLoggedIn';
import NavigationLoggedOut from './NavigationLoggedOut';

type Props = {
  currentPath?: string;
  legacyAndroid?: boolean;
  user?: AuthUser | null;
};

type BrowserNavigator = Navigator & {
  userAgentData?: { platform?: string };
};

export default function AppHeader({
  currentPath: routedPath,
  legacyAndroid,
  user,
}: Props) {
  const { t } = useTranslation('core');
  const { pathname: browserPath, searchStr } = useLocation();
  const currentPath = routedPath || browserPath;
  const headerRef = useRef<HTMLElement>(null);
  const { userAgent, userAgentData }: BrowserNavigator = window.navigator;
  const platform = userAgentData?.platform;
  const isAndroid = platform
    ? platform === 'Android'
    : /\bAndroid\b/i.test(userAgent);

  useEffect(() => {
    const header = headerRef.current as HTMLElement;
    const updateHeight = () => {
      document.documentElement.style.setProperty(
        '--tr-header-height',
        `${header.getBoundingClientRect().height}px`,
      );
    };
    updateHeight();

    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', updateHeight);
      return () => {
        window.removeEventListener('resize', updateHeight);
        document.documentElement.style.removeProperty('--tr-header-height');
      };
    }

    const observer = new ResizeObserver(updateHeight);
    observer.observe(header);
    return () => {
      observer.disconnect();
      document.documentElement.style.removeProperty('--tr-header-height');
    };
  }, [legacyAndroid]);

  return (
    <header
      id="tr-header"
      ref={headerRef}
      className={`tw:fixed tw:inset-x-0 tw:top-0 tw:z-1030 tw:flex tw:min-h-[43px] tw:items-center tw:bg-brand-primary tw:text-white tw:print:hidden${isAndroid || legacyAndroid ? ' tw:flex-col' : ''}`}
    >
      <Button
        intent="primary"
        onClick={event => {
          // The document base URL points at '/', so native hash navigation
          // would leave the current page. Move keyboard focus directly.
          event.preventDefault();
          document.getElementById('tr-main')?.focus();
        }}
        className="sr-only sr-only-focusable sr-helper"
        render={<a href="#tr-main" />}
      >
        {t('Skip to main content')}
      </Button>
      {user?.username ? (
        <NavigationLoggedIn
          user={user}
          currentPath={currentPath}
          search={searchStr}
        />
      ) : (
        <NavigationLoggedOut currentPath={currentPath} />
      )}
      {legacyAndroid && <LegacyAndroidUpgradeNotice />}
      {isAndroid && !legacyAndroid && (
        <div className="header-android-preview">
          <a href="https://team.trustroots.org/apps/latest-apk/">
            {t('Download Android preview (APK)')}
          </a>
        </div>
      )}
    </header>
  );
}
