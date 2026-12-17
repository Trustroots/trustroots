// External dependencies
import { useTranslation } from 'react-i18next';
import { cn } from '@trustroots/ui/cn';
import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { Badge } from '@trustroots/ui/Badge';

// Internal dependencies
import type { ProfileExperiences } from '../profile-experiences';

interface ProfileTabsProps {
  activePathName?: string;
  contactsCount: number;
  initialPathName: string;
  getExperiencesCount: ProfileExperiences<unknown>['getCount'];
  isExperiencesEnabled: boolean;
  isOWnProfile: boolean;
  userId: string;
  username: string;
}

export default function ProfileTabs({
  activePathName,
  contactsCount,
  initialPathName,
  getExperiencesCount,
  isExperiencesEnabled,
  isOWnProfile,
  userId,
  username,
}: ProfileTabsProps) {
  const { t } = useTranslation('users') as {
    t: (key: string, options?: Record<string, unknown>) => string;
  };
  const pathName = activePathName || initialPathName;

  return (
    <div className="profile-tabs" role="navigation">
      <ul
        className="nav panel panel-default nav-pills nav-narrow nav-underline"
        role="tablist"
      >
        <li
          className={cn({
            active: pathName === 'profile.about',
          })}
          role="presentation"
        >
          <a
            href={`/profile/${username}`}
            role="tab"
            aria-selected={pathName === 'profile.about'}
          >
            {t('About')}
          </a>
        </li>
        <li
          className={cn('tw:max-sm:hidden', {
            active: pathName === 'profile.accommodation',
          })}
          role="presentation"
        >
          <a
            href={`/profile/${username}/accommodation`}
            role="tab"
            aria-selected={pathName === 'profile.accommodation'}
          >
            {t('Hosting')}
          </a>
        </li>
        {(contactsCount || isOWnProfile) && (
          <li
            className={cn({
              active: pathName === 'profile.contacts',
            })}
            role="presentation"
          >
            <a
              aria-selected={pathName === 'profile.contacts'}
              aria-label={t('{{count}} contacts', {
                count: contactsCount,
              })}
              href={`/profile/${username}/contacts`}
              role="tab"
            >
              {t('Contacts')}
              <Badge
                variant="outline"
                intent="neutral"
                size="sm"
                className="tw:ms-1.25"
              >
                {contactsCount}
              </Badge>
            </a>
          </li>
        )}
        {isExperiencesEnabled && (
          <ProfileExperiencesLink
            active={pathName === 'profile.experiences.list'}
            getExperiencesCount={getExperiencesCount}
            isSelf={isOWnProfile}
            userId={userId}
            username={username}
          />
        )}
      </ul>
    </div>
  );
}

export function ProfileExperiencesLink({
  active,
  getExperiencesCount,
  isSelf,
  userId,
  username,
}: Pick<ProfileTabsProps, 'getExperiencesCount' | 'userId' | 'username'> & {
  active?: boolean;
  isSelf: boolean;
}) {
  const { t } = useTranslation('users');
  const { data: { count: experiencesCount, hasPending } = { count: 0 } } =
    useQuery({
      queryKey: ['profile-experiences-count', userId],
      queryFn: () => getExperiencesCount(userId),
      retry: false,
    });
  if (experiencesCount < 0 && !isSelf) return null;
  const link = (
    <a
      aria-selected={active}
      aria-label={t('{{count}} experiences', {
        count: experiencesCount,
      })}
      href={`/profile/${username}/experiences`}
      role={active === undefined ? undefined : 'tab'}
      className={
        active === undefined
          ? 'tw:inline-flex tw:min-h-11 tw:items-center'
          : undefined
      }
    >
      {t('Experiences')}
      <Badge
        variant="outline"
        intent="neutral"
        size="sm"
        className="tw:ms-1.25"
      >
        {experiencesCount}
        {hasPending && (
          // A dot for experiences waiting for this member's reply.
          <span
            data-slot="badge-indicator"
            aria-hidden="true"
            className="tw:absolute tw:top-[6px] tw:right-[9px] tw:block tw:size-[7px] tw:rounded-full tw:bg-danger"
          />
        )}
      </Badge>
    </a>
  );
  return active === undefined ? (
    link
  ) : (
    <li className={cn({ active })} role="presentation">
      {link}
    </li>
  );
}
