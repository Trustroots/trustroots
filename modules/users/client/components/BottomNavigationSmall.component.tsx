/**
 * Bottom navigation for small screens
 */

import { useLocation, useNavigate } from '@tanstack/react-router';
import React, { useLayoutEffect, useState } from 'react';
import '@/config/client/i18n';
import { useTranslation } from 'react-i18next';
import { cn } from '@trustroots/ui/cn';
import { Badge } from '@trustroots/ui/Badge';

import {
  getProfileViewTab,
  type ProfileViewTab,
} from '../utils/profile-routes';

interface BottomNavigationSmallProps {
  continuous?: boolean;
  username: string;
  isSelf: boolean;
  contactCount: number;
}

interface NavigationTab {
  key: ProfileViewTab;
  label: string;
  link: string;
  count?: number;
}

export default function BottomNavigationSmall({
  continuous = false,
  username,
  isSelf,
  contactCount,
}: BottomNavigationSmallProps) {
  const navigate = useNavigate();
  const currentPath = useLocation({ select: location => location.pathname });
  const pathTab = getProfileViewTab(currentPath, username);
  const [active, setActive] = useState<ProfileViewTab>(pathTab);
  const { t } = useTranslation('users') as {
    t: (key: string, options?: Record<string, unknown>) => string;
  };

  function sectionTop() {
    return (
      (document
        .querySelector('.navbar-fixed-top-below')
        ?.getBoundingClientRect().bottom ?? 0) + 16
    );
  }

  function scrollToSection(key: ProfileViewTab) {
    if (key === 'overview') {
      window.scrollTo({ top: 0, behavior: 'instant' });
      return;
    }
    const target = document.getElementById(`profile-section-${key}`);
    if (target) {
      window.scrollBy({
        top: target.getBoundingClientRect().top - sectionTop(),
        behavior: 'instant',
      });
    }
  }

  useLayoutEffect(() => {
    setActive(pathTab);
    if (!continuous) return;
    scrollToSection(pathTab);
    const sections = Array.from(
      document.querySelectorAll<HTMLElement>('[id^="profile-section-"]'),
    ).reverse();
    function updateActive() {
      const top = sectionTop() + 2;
      for (const section of sections) {
        if (section.isConnected && section.getBoundingClientRect().top <= top) {
          setActive(
            section.id.slice('profile-section-'.length) as ProfileViewTab,
          );
          return;
        }
      }
      setActive('overview');
    }
    window.addEventListener('scroll', updateActive, { passive: true });
    return () => window.removeEventListener('scroll', updateActive);
  }, [continuous, pathTab, username]);

  const tabs: NavigationTab[] = [
    {
      key: 'overview',
      label: t('Overview'),
      link: `/profile/${username}/overview`,
    },
    {
      key: 'about',
      label: t('About'),
      link: `/profile/${username}/about`,
    },
    {
      key: 'accommodation',
      label: t('Hosting'),
      link: `/profile/${username}/accommodation`,
    },
  ];

  if (contactCount > 0 || isSelf) {
    tabs.push({
      key: 'contacts',
      label: t('Contacts'),
      link: `/profile/${username}/contacts`,
      count: contactCount,
    });
  }

  return (
    <nav
      className="navbar navbar-default navbar-fixed-bottom tw:block tw:sm:hidden profile-view-navbar-mobile tw:py-0! tw:[&_li]:flex-1! tw:[&_a]:flex! tw:[&_a]:min-h-12 tw:[&_a]:items-center tw:[&_a]:justify-center tw:[&_a]:gap-1"
      role="navigation"
    >
      <div className="tw:page-container tw:flex tw:flex-wrap tw:items-center tw:justify-between tw:px-0">
        <ul className="nav navbar-nav" role="tablist">
          {tabs.map(({ key, label, link, count }) => (
            <li
              key={key}
              className={cn({ active: active === key })}
              role="presentation"
            >
              <a
                href={link}
                role="tab"
                aria-selected={active === key}
                onClick={event => {
                  if (
                    event.metaKey ||
                    event.ctrlKey ||
                    event.shiftKey ||
                    event.altKey
                  )
                    return;
                  setActive(key);
                  if (!continuous) return;
                  event.preventDefault();
                  if (currentPath === link) scrollToSection(key);
                  else
                    void navigate({
                      to: link,
                      replace: true,
                      resetScroll: false,
                    });
                }}
              >
                {label}{' '}
                {count !== undefined && (
                  <Badge variant="outline" intent="inverse">
                    {count}
                  </Badge>
                )}
              </a>
            </li>
          ))}
        </ul>
      </div>
    </nav>
  );
}
