/**
 * Bottom navigation for small screens
 */

import React from 'react';
import '@/config/client/i18n';
import { useTranslation } from 'react-i18next';
import { cn } from '@trustroots/ui/cn';
import { Badge } from '@trustroots/ui/Badge';

import type useProfileSections from '../hooks/use-profile-sections';
import type { ProfileViewTab } from '../utils/profile-routes';

interface BottomNavigationSmallProps {
  navigation: ReturnType<typeof useProfileSections>;
  connections?: boolean;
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
  navigation,
  connections = false,
  username,
  isSelf,
  contactCount,
}: BottomNavigationSmallProps) {
  const { select } = navigation;
  const active =
    connections && navigation.active === 'experiences'
      ? 'contacts'
      : navigation.active;
  const { t } = useTranslation('users') as {
    t: (key: string, options?: Record<string, unknown>) => string;
  };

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

  if (connections) {
    tabs.push({
      key: 'contacts',
      label: t('Connections'),
      link: `/profile/${username}/experiences#connections`,
    });
  } else if (contactCount > 0 || isSelf) {
    tabs.push({
      key: 'contacts',
      label: t('Contacts'),
      link: `/profile/${username}/contacts`,
      count: contactCount,
    });
  }

  return (
    <nav
      className="navbar navbar-default navbar-fixed-bottom tw:block tw:sm:hidden profile-view-navbar-mobile tw:py-0! tw:[&_li]:min-w-0 tw:[&_li]:flex-auto! tw:[&_a]:px-1! tw:[&_a]:whitespace-normal! tw:[&_a]:wrap-anywhere tw:[&_a]:text-sm tw:[&_a]:flex! tw:[&_a]:min-h-12 tw:[&_a]:items-center tw:[&_a]:justify-center tw:[&_a]:gap-1"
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
                onClick={event => select(event, key)}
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
