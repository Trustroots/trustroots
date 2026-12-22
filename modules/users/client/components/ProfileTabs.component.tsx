// External dependencies
import { useTranslation } from 'react-i18next';
import { cn } from '@trustroots/ui/cn';
import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { Badge } from '@trustroots/ui/Badge';

// Internal dependencies
import type useProfileSections from '../hooks/use-profile-sections';
import type { ProfileExperiences } from '../profile-experiences';

interface ProfileTabsProps {
  navigation?: ReturnType<typeof useProfileSections>;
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
  navigation,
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
  const about = navigation
    ? navigation.active === 'about'
    : pathName === 'profile.about';
  const hosting = navigation
    ? navigation.active === 'accommodation'
    : pathName === 'profile.accommodation';
  const contacts = navigation
    ? navigation.active === 'contacts'
    : pathName === 'profile.contacts';

  return (
    <div
      className={cn(
        'profile-tabs',
        navigation && 'tw:sticky tw:top-[var(--tr-header-height)] tw:z-[1010]',
      )}
      data-sticky-nav={navigation && ''}
      role="navigation"
    >
      <ul
        className="nav panel panel-default nav-pills nav-narrow nav-underline"
        role={navigation ? undefined : 'tablist'}
      >
        <li className={cn({ active: about })} role="presentation">
          <a
            href={`/profile/${username}`}
            role={navigation ? undefined : 'tab'}
            aria-selected={navigation ? undefined : about}
            aria-current={navigation && about ? 'location' : undefined}
            onClick={event => navigation?.select(event, 'about')}
          >
            {t('About')}
          </a>
        </li>
        <li
          className={cn('tw:max-sm:hidden', { active: hosting })}
          role="presentation"
        >
          <a
            href={`/profile/${username}/accommodation`}
            role={navigation ? undefined : 'tab'}
            aria-selected={navigation ? undefined : hosting}
            aria-current={navigation && hosting ? 'location' : undefined}
            onClick={event => navigation?.select(event, 'accommodation')}
          >
            {t('Hosting')}
          </a>
        </li>
        {(contactsCount > 0 || isOWnProfile) && (
          <li className={cn({ active: contacts })} role="presentation">
            <a
              aria-selected={navigation ? undefined : contacts}
              aria-current={navigation && contacts ? 'location' : undefined}
              onClick={event => navigation?.select(event, 'contacts')}
              aria-label={t('{{count}} contacts', {
                count: contactsCount,
              })}
              href={`/profile/${username}/contacts`}
              role={navigation ? undefined : 'tab'}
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
            navigation={navigation}
            active={
              navigation
                ? navigation.active === 'experiences'
                : pathName === 'profile.experiences.list'
            }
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
  navigation,
  active,
  getExperiencesCount,
  isSelf,
  userId,
  username,
}: Pick<
  ProfileTabsProps,
  'getExperiencesCount' | 'userId' | 'username' | 'navigation'
> & {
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
      aria-selected={navigation ? undefined : active}
      aria-current={navigation && active ? 'location' : undefined}
      onClick={event => navigation?.select(event, 'experiences')}
      aria-label={t('{{count}} experiences', {
        count: experiencesCount,
      })}
      href={`/profile/${username}/experiences`}
      role={active === undefined || navigation ? undefined : 'tab'}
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
