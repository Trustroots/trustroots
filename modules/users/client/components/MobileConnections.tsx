import React from 'react';
import { useLocation } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { Button } from '@trustroots/ui/Button';
import { ButtonGroup } from '@trustroots/ui/ButtonGroup';
import type useProfileSections from '../hooks/use-profile-sections';
import type { ProfileContacts } from '../profile-contacts';
import type {
  ExperienceAction,
  ProfileExperiences,
} from '../profile-experiences';
import type { UserProfile } from '../types';
import type { ProfileViewTab } from '../utils/profile-routes';

type Props = Omit<
  React.ComponentProps<ProfileContacts['List']>,
  'appUser' | 'compact' | 'previewLimit' | 'cardsByMember'
> & {
  navigation: ReturnType<typeof useProfileSections>;
  tab: ProfileViewTab;
  viewer: UserProfile;
  profile: UserProfile;
  contactFeatures: ProfileContacts;
  experiences: Pick<ProfileExperiences<unknown>, 'List'>;
  experienceAction?: ExperienceAction;
};

export default function MobileConnections({
  navigation,
  tab,
  viewer,
  profile,
  contactFeatures,
  experiences,
  experienceAction,
  contacts,
  onContactRemoved,
  loadFailed,
  onRetry,
}: Props) {
  const { t } = useTranslation('users');
  const hash = useLocation({ select: location => location.hash });
  const isSelf = viewer._id === profile._id;
  const hasContacts =
    isSelf || contacts.length > 0 || loadFailed || tab === 'contacts';
  const prefix = `/profile/${profile.username}`;
  const contactsOnly = tab === 'contacts';
  const experiencesOnly =
    !hasContacts || (tab === 'experiences' && hash !== 'connections');
  const all = !contactsOnly && !experiencesOnly;
  const byMember = new Map(
    contacts.map(contact => [contact.user._id, contact]),
  );

  function renderContact(memberId: string) {
    const contact = byMember.get(memberId);
    return (
      contact && (
        <contactFeatures.Inline
          contact={contact}
          selfId={viewer._id}
          onContactRemoved={() => onContactRemoved(contact)}
        />
      )
    );
  }

  return (
    <div data-profile-experiences="">
      <h3 className="tw:mt-0">
        {hasContacts ? t('Connections') : t('Experiences')}
      </h3>
      <experiences.List
        authenticatedUser={viewer}
        profile={profile}
        experienceAction={experienceAction}
        renderContact={renderContact}
        compact={all}
      >
        {(history, cards, loaded) => {
          const remaining = contacts.filter(
            contact => !cards.has(contact.user._id),
          );
          const showContacts =
            contactsOnly || (all && (remaining.length > 0 || loadFailed));
          const showHistory =
            !contactsOnly &&
            (!all || !loaded || cards.size !== 0 || !contacts.length);
          const filters = [
            {
              label: t('All'),
              selected: all,
              count:
                loaded && !loadFailed
                  ? cards.size + remaining.length
                  : undefined,
              path: 'experiences#connections',
              key: 'experiences',
            },
            {
              label: t('Experiences'),
              selected: experiencesOnly,
              count: loaded ? cards.size : undefined,
              path: 'experiences',
              key: 'experiences',
            },
            {
              label: t('Contacts'),
              selected: contactsOnly,
              count: loadFailed ? undefined : contacts.length,
              path: 'contacts',
              key: 'contacts',
            },
          ] as const;

          return (
            <>
              {hasContacts && (
                <ButtonGroup
                  justified
                  size="sm"
                  role="group"
                  aria-label={t('Connections')}
                  className="tw:mb-4"
                >
                  {filters.map(({ label, selected, count, path, key }) => (
                    <Button
                      key={path}
                      intent={selected ? 'primary' : 'neutral'}
                      variant={selected ? 'solid' : 'outline'}
                      className="tw:flex tw:min-h-11 tw:min-w-0 tw:flex-col tw:items-center tw:justify-center tw:px-1 tw:wrap-anywhere tw:text-text! tw:aria-[current=true]:font-semibold"
                      aria-current={selected ? 'true' : undefined}
                      render={
                        <a
                          href={`${prefix}/${path}`}
                          onClick={event => navigation.select(event, key)}
                        />
                      }
                    >
                      <span>{label}</span>{' '}
                      {count !== undefined && (
                        <span className="tw:text-xs tw:tabular-nums">
                          {count}
                        </span>
                      )}
                    </Button>
                  ))}
                </ButtonGroup>
              )}
              {/* Reset interaction filters when following a link to an entry. */}
              {showHistory && (
                <React.Fragment key={hash}>{history}</React.Fragment>
              )}
              {showContacts && (
                <>
                  {all && <h4>{t('Other contacts')}</h4>}
                  <contactFeatures.List
                    key={all ? 'other' : 'contacts'}
                    compact={all}
                    appUser={viewer}
                    contacts={
                      all
                        ? Object.assign(remaining, { $resolved: true })
                        : contacts
                    }
                    cardsByMember={contactsOnly ? cards : undefined}
                    onContactRemoved={onContactRemoved}
                    loadFailed={loadFailed}
                    onRetry={onRetry}
                  />
                </>
              )}
            </>
          );
        }}
      </experiences.List>
    </div>
  );
}
