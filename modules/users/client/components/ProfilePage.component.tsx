import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useLocation, useNavigate, useParams } from '@tanstack/react-router';
import useMediaQuery from '@/modules/core/client/hooks/use-media-query';
import { Button } from '@trustroots/ui/Button';
import { getAdminUserHref } from '@/modules/core/client/utils/admin-member-link';
import { useTranslation } from 'react-i18next';

import useProfileSections from '../hooks/use-profile-sections';
import MobileConnections from './MobileConnections';
import DesktopProfileSections from './DesktopProfileSections';
import AboutMe from './AboutMe.component';
import ProfileCompletionReminders from './ProfileCompletionReminders.component';
import AvatarNameMobile from './AvatarNameMobile.component';
import MemberIdentity from './MemberIdentity';
import BlockedMemberBanner from './BlockedMemberBanner.component';
import BlockMember from './BlockMember.component';
import BottomNavigationSmall from './BottomNavigationSmall.component';
import ConfirmEmailNotification from './ConfirmEmailNotification.component';
import MembershipsList from './MembershipsList.component';
import ProfileOverview from './ProfileOverview.component';
import ProfileTabs, { ProfileExperiencesLink } from './ProfileTabs.component';
import ProfileTribesTab from './ProfileTribesTab.component';
import TopNavigationSmall from './TopNavigationSmall.component';
import TribesInCommon from './TribesInCommon.component';
import UserDoesNotExist from './UserDoesNotExist.component';
import { profileQuery } from '../api/profile-queries';
import {
  getMobileProfileRedirect,
  getProfileViewTab,
  getProfileViewTabStateName,
  type ProfileViewTab,
} from '../utils/profile-routes';
import { getProfileExperiencesPath } from '@trustroots/core/navigation-links';
import {
  rememberOutreachSource,
  useAnalytics,
} from '@trustroots/analytics/client';
import { useAuth } from '@trustroots/core/auth';
import { useSettings } from '@trustroots/core/app-context';
import type {
  ExperienceAction,
  ProfileExperiences,
} from '../profile-experiences';
import ReportMember from '@/modules/core/client/components/ReportMember.component';
import { Tooltip } from '@trustroots/ui/Tooltip';
import type {
  ProfileContactList,
  ProfileContactEntry,
  ProfileContact,
  ProfileContacts,
} from '../profile-contacts';
import type { UserProfile } from '../types';
import type { ProfileCircles } from '../member-circles';

export type ProfileOffersComponent = React.JSXElementConstructor<{
  authUser: UserProfile;
  profile: UserProfile;
}>;

interface ResolvedUserProfile extends UserProfile {
  $resolved?: boolean;
}

type ContactState = ProfileContact & { $resolved: boolean };

function resolvedContactList(
  contacts: ProfileContactEntry[] | undefined,
): ProfileContactList {
  const entries = contacts ?? [];
  return Object.assign([...entries], {
    $resolved: true,
    length: entries.length,
  });
}

const unresolvedContacts: ProfileContactList = Object.assign([], {
  $resolved: false,
});

const safetyAction =
  'tw:inline-flex tw:items-center tw:justify-center tw:gap-1.5 tw:min-h-10 tw:flex-auto tw:rounded-lg tw:border-[#dce6e3] tw:bg-white tw:px-3 tw:text-[#52635f]! tw:whitespace-normal';

function normalizeContact(contact: ProfileContact | null): ContactState {
  if (!contact) {
    return { $resolved: true };
  }

  const normalized: ContactState = { ...contact, $resolved: true };

  if (typeof normalized.userFrom === 'object') {
    normalized.userFrom = normalized.userFrom._id;
  }

  if (typeof normalized.userTo === 'object') {
    normalized.userTo = normalized.userTo._id;
  }

  return normalized;
}

function ProfileAboutTab({
  ProfileOffers,
  ContactsCommon,
  authUser,
  circles,
  contacts,
  isSelf,
  profile,
  profileMinimumLength,
}: {
  ProfileOffers?: ProfileOffersComponent;
  ContactsCommon: ProfileContacts['Common'];
  authUser: UserProfile;
  circles: ProfileCircles;
  contacts: ProfileContactList;
  isSelf: boolean;
  profile: ResolvedUserProfile;
  profileMinimumLength: number;
}) {
  const { t } = useTranslation('users') as {
    t: (key: string, options?: Record<string, unknown>) => string;
  };
  const showContactsCommon =
    profile._id !== authUser._id && (contacts?.length || 0) > 0;
  const showCircles = isSelf || (profile.member && profile.member.length > 0);

  return (
    <div className="tw:grid-row tw:max-sm:gap-y-4">
      <div className="tw:md:grid-col-6">
        <AboutMe
          readCircles={circles.read}
          isSelf={isSelf}
          profile={profile}
          profileMinimumLength={profileMinimumLength}
        />
      </div>
      <div className="tw:md:grid-col-6">
        {ProfileOffers && (
          <ProfileOffers authUser={authUser} profile={profile} />
        )}
        {showContactsCommon && <ContactsCommon profileId={profile._id} />}
        {showCircles && (
          <section className="panel panel-default">
            <header className="panel-heading">{t('Circles') as string}</header>
            <div className="panel-body">
              {!isSelf && (
                <TribesInCommon
                  memberIds={authUser.memberIds || []}
                  memberships={profile.member}
                />
              )}
              <MembershipsList
                getCircleBackgroundStyle={circles.getCircleBackgroundStyle}
                isOwnProfile={isSelf}
                memberships={profile.member}
              />
            </div>
          </section>
        )}
      </div>
    </div>
  );
}

function ProfileDesktopActions({
  isAdmin,
  isSelf,
  contact,
  contactResolved,
  onRemoveClick,
  profile,
  experienceAction,
}: {
  isAdmin: boolean;
  isSelf: boolean;
  contact: ContactState;
  contactResolved: boolean;
  onRemoveClick: () => void;
  profile: ResolvedUserProfile;
  experienceAction?: ExperienceAction;
}) {
  const { t } = useTranslation('users') as {
    t: (key: string, options?: Record<string, unknown>) => string;
  };

  return (
    <ul className="nav nav-pills nav-narrow profile-actions" role="navigation">
      {!isSelf && (
        <>
          <li>
            <Button
              variant="link"
              render={
                <a
                  href={`/messages/${profile.username}`}
                  onClick={() =>
                    rememberOutreachSource(profile.username, 'profile')
                  }
                />
              }
            >
              <i className="fa icon-message-alt" />
              {t('Send a message') as string}
            </Button>
          </li>
          {experienceAction && (
            <li>
              <Button
                variant="link"
                render={<a href={experienceAction.href} />}
              >
                {experienceAction.label}
              </Button>
            </li>
          )}
          <li>
            {contactResolved && !contact._id && (
              <Button
                variant="link"
                render={
                  <a
                    href={`/contact-add/${profile._id}`}
                    onClick={() =>
                      rememberOutreachSource(profile.username, 'profile')
                    }
                  />
                }
              >
                <i className="icon-plus-squared-alt" />
                {t('Add contact') as string}
              </Button>
            )}
            {contactResolved && contact._id && (
              <Tooltip
                tooltip={
                  contact.confirmed
                    ? (t('Contacts since {{date, LL}}', {
                        date: new Date(contact.created || ''),
                      }) as string)
                    : (t('Request sent {{date, LL}}', {
                        date: new Date(contact.created || ''),
                      }) as string)
                }
                placement="bottom"
              >
                <Button variant="link" type="button" onClick={onRemoveClick}>
                  <i className="icon-minus-squared-alt" />
                  {contact.confirmed
                    ? (t('Remove contact') as string)
                    : (t('Delete contact request') as string)}
                </Button>
              </Tooltip>
            )}
          </li>
        </>
      )}
      {isAdmin && (
        <li>
          <Button
            variant="link"
            render={<a href={getAdminUserHref(profile)} />}
          >
            <i className="icon-cog" aria-hidden="true" />
            Admin
          </Button>
        </li>
      )}
    </ul>
  );
}

export interface ProfilePageProps {
  embedded?: boolean;
  profileUsername?: string;
  user: UserProfile;
}

export default function ProfilePage<AuthoredExperience>({
  ProfileOffers,
  HostingLink,
  circles,
  contactFeatures,
  embedded = false,
  experiences,
  profileUsername,
  user: authUser,
}: ProfilePageProps & {
  ProfileOffers: ProfileOffersComponent;
  HostingLink?: React.ComponentType<{
    authUser: UserProfile;
    profile: UserProfile;
    onClick: React.MouseEventHandler<HTMLAnchorElement>;
  }>;
  circles: ProfileCircles;
  contactFeatures: ProfileContacts;
  experiences: ProfileExperiences<AuthoredExperience>;
}) {
  const { t } = useTranslation('users') as {
    t: (key: string, options?: Record<string, unknown>) => string;
  };
  const { setUser } = useAuth() as { setUser: (user: UserProfile) => void };
  const { track } = useAnalytics();
  const viewedProfileId = useRef<string | null>(null);
  const navigate = useNavigate();
  const browserPath = useLocation({ select: location => location.pathname });
  const routeParams = useParams({ strict: false });
  const username = profileUsername || routeParams.username;
  // An embedded profile always shows its About tab, wherever it is embedded.
  const currentPath = embedded
    ? `/profile/${encodeURIComponent(username)}`
    : browserPath;
  const { profileMinimumLength = 140, referencesEnabled = false } =
    useSettings();

  const [showRemoveModal, setShowRemoveModal] = useState(false);

  // The overview moves between the sidebar and the scrolling mobile profile.
  // Keep the open photo across that remount, scoped to the current member.
  const [photoUsername, setPhotoUsername] = useState<string | null>(null);
  const avatarModal: [boolean, (open: boolean) => void] = [
    photoUsername === username,
    open => setPhotoUsername(open ? username : null),
  ];
  const tab = getProfileViewTab(currentPath, username);
  const mobile = useMediaQuery('(max-width: 767px)');
  const continuous =
    mobile &&
    !embedded &&
    (['overview', 'about', 'accommodation', 'contacts'].includes(tab) ||
      (referencesEnabled && tab === 'experiences'));
  const desktop =
    !mobile &&
    !embedded &&
    (['about', 'accommodation', 'contacts'].includes(tab) ||
      (referencesEnabled && tab === 'experiences'));
  const activePathName = getProfileViewTabStateName(currentPath, username);
  const canLoadReply = referencesEnabled && !embedded;
  const isCreatingExperience = tab === 'experiences-new';
  const queryClient = useQueryClient();
  const { data, isPending } = useQuery(
    profileQuery(
      username,
      { canLoadReply, viewerId: authUser?._id },
      experiences.readReplyRecipient,
    ),
  );
  const wasCreatingExperience = useRef(isCreatingExperience);
  useEffect(() => {
    // Leaving the experience form may have saved one, so read the profile again.
    if (wasCreatingExperience.current && !isCreatingExperience) {
      void queryClient.invalidateQueries({ queryKey: ['profile', username] });
    }
    wasCreatingExperience.current = isCreatingExperience;
  }, [isCreatingExperience, queryClient, username]);
  const experienceOnly = Boolean(data?.experienceOnly);
  const ownExperience = data?.ownExperience;
  const profile = useMemo<ResolvedUserProfile | null>(() => {
    if (isPending) return null;
    return data?.profile?._id
      ? { ...data.profile, $resolved: true }
      : { _id: '', username: '', displayName: '', $resolved: true };
  }, [data, isPending]);
  const isSelf = profile?._id === authUser?._id;
  const viewedMemberId = profile?._id || '';
  const profileUsernameForAction = profile?.username || username;
  const canCheckSharedExperience =
    canLoadReply &&
    !experienceOnly &&
    !isCreatingExperience &&
    Boolean(viewedMemberId) &&
    !isSelf;
  const sharedExperience = useQuery({
    queryKey: [
      'profile',
      username,
      'shared-experience',
      authUser._id,
      viewedMemberId,
    ],
    enabled: canCheckSharedExperience,
    queryFn: () =>
      experiences.readAuthoredExperienceId(viewedMemberId, authUser._id),
    staleTime: 60_000,
    refetchOnWindowFocus: false,
    retry: false,
  });
  const experienceAction = useMemo<ExperienceAction | undefined>(() => {
    if (
      !referencesEnabled ||
      !viewedMemberId ||
      isSelf ||
      isCreatingExperience ||
      (canCheckSharedExperience &&
        (sharedExperience.isPending || sharedExperience.isFetching))
    ) {
      return undefined;
    }
    if (sharedExperience.data) {
      return {
        label: t('View your experience'),
        href: `/profile/${profileUsernameForAction}/experiences#${sharedExperience.data}`,
      };
    }
    return {
      label: t('Share your experience'),
      href: getProfileExperiencesPath(profileUsernameForAction),
    };
  }, [
    canCheckSharedExperience,
    isCreatingExperience,
    isSelf,
    profileUsernameForAction,
    referencesEnabled,
    sharedExperience.data,
    sharedExperience.isFetching,
    sharedExperience.isPending,
    t,
    viewedMemberId,
  ]);
  const contactsKey = useMemo(
    () => ['profile-contacts', viewedMemberId, authUser?._id],
    [viewedMemberId, authUser?._id],
  );
  const { data: contactData } = useQuery({
    queryKey: contactsKey,
    enabled: Boolean(viewedMemberId) && !experienceOnly,
    queryFn: async () => {
      const [loadedContact, loadedContacts] = await Promise.all([
        isSelf || !authUser?._id
          ? null
          : contactFeatures.getByUserId(viewedMemberId).catch(() => null),
        contactFeatures.list(viewedMemberId).then(
          entries => ({ entries, failed: false }),
          () => ({ entries: [], failed: true }),
        ),
      ]);
      return { contact: loadedContact, ...loadedContacts };
    },
    retry: false,
    gcTime: 0,
    refetchOnWindowFocus: false,
  });
  const contact = useMemo<ContactState>(
    () =>
      contactData
        ? normalizeContact(contactData.contact)
        : { $resolved: false },
    [contactData],
  );
  const contacts = useMemo(
    () =>
      contactData
        ? resolvedContactList(contactData.entries)
        : unresolvedContacts,
    [contactData],
  );
  const contactsLoadFailed = Boolean(contactData?.failed);
  const isLoading =
    isPending || Boolean(profile?._id && !experienceOnly && !contact.$resolved);

  const navigation = useProfileSections(
    username,
    mobile ? 'mobile' : 'desktop',
    (continuous || desktop) &&
      !isLoading &&
      !experienceOnly &&
      Boolean(profile?.username),
  );

  const removeContact = useCallback(
    (removedContact: ProfileContact) =>
      queryClient.setQueryData<typeof contactData>(
        contactsKey,
        previous =>
          previous && {
            ...previous,
            contact:
              previous.contact?._id === removedContact._id
                ? null
                : previous.contact,
            entries: previous.entries.filter(
              item => item._id !== removedContact._id,
            ),
          },
      ),
    [queryClient, contactsKey],
  );

  useEffect(() => {
    if (embedded) {
      return;
    }

    const redirectPath = getMobileProfileRedirect(currentPath, username);

    if (redirectPath && redirectPath !== currentPath) {
      void navigate({
        to: redirectPath,
        replace: true,
        search: true,
        hash: true,
      });
    }
  }, [currentPath, embedded, mobile, navigate, username]);

  useEffect(() => {
    // Count each profile once while this page stays mounted.
    if (
      viewedMemberId &&
      !experienceOnly &&
      viewedProfileId.current !== viewedMemberId
    ) {
      viewedProfileId.current = viewedMemberId;
      track('profile_viewed', { own: isSelf ? 'yes' : 'no' });
    }
  }, [viewedMemberId, experienceOnly, isSelf, track]);

  const handleMembershipUpdated = (data: { user?: UserProfile } | null) => {
    if (data?.user) {
      setUser(data.user);
    }
  };

  function renderTab(section: ProfileViewTab, profile: ResolvedUserProfile) {
    switch (section) {
      case 'overview':
        return (
          <>
            <AvatarNameMobile profile={profile} isSelf={isSelf} />
            <ProfileOverview
              avatarModal={avatarModal}
              profile={profile}
              isSelf={isSelf}
              canOpenCouchsurfing={Boolean(authUser.extSitesCS?.trim())}
            />
            {continuous && referencesEnabled && (
              <ProfileExperiencesLink
                navigation={navigation}
                getExperiencesCount={experiences.getCount}
                isSelf={isSelf}
                userId={profile._id}
                username={profile.username}
              />
            )}
            {!isSelf && (
              <div className="tw:flex tw:flex-wrap tw:gap-2">
                <ReportMember
                  className={safetyAction}
                  username={profile.username}
                />
                <BlockMember
                  className={safetyAction}
                  isBlocked={authUser.blocked?.includes(profile._id) === true}
                  username={profile.username}
                />
              </div>
            )}
          </>
        );
      case 'accommodation':
        return <ProfileOffers authUser={authUser} profile={profile} />;
      case 'contacts': {
        const listProps = {
          contacts,
          onContactRemoved: removeContact,
          loadFailed: contactsLoadFailed,
          onRetry: () =>
            void queryClient.resetQueries({ queryKey: contactsKey }),
        };
        return continuous && referencesEnabled ? (
          <MobileConnections
            key={profile._id}
            navigation={navigation}
            tab={tab}
            profile={profile}
            viewer={authUser}
            experiences={experiences}
            experienceAction={experienceAction}
            contactFeatures={contactFeatures}
            {...listProps}
          />
        ) : (
          <contactFeatures.List
            key={profile._id}
            previewLimit={desktop ? 12 : undefined}
            appUser={authUser}
            {...listProps}
          />
        );
      }
      case 'tribes':
        return (
          <ProfileTribesTab
            circles={circles}
            memberships={
              /* istanbul ignore next -- public profile records always provide membership arrays. */
              profile.member || []
            }
            onMembershipUpdated={handleMembershipUpdated}
            user={authUser}
          />
        );
      case 'experiences':
        return referencesEnabled ? (
          <>
            {isSelf && <experiences.PendingAuthored userId={profile._id} />}
            <experiences.List
              authenticatedUser={authUser}
              profile={profile}
              experienceAction={experienceAction}
            />
          </>
        ) : null;
      case 'experiences-new':
        return referencesEnabled ? (
          <experiences.Create userFrom={authUser} userTo={profile} />
        ) : null;
      case 'about':
      default:
        return (
          <ProfileAboutTab
            ContactsCommon={contactFeatures.Common}
            ProfileOffers={continuous || desktop ? undefined : ProfileOffers}
            circles={circles}
            authUser={authUser}
            contacts={contacts}
            isSelf={isSelf}
            profile={profile}
            profileMinimumLength={profileMinimumLength}
          />
        );
    }
  }

  const pendingIncomingContact =
    contact.$resolved &&
    contact._id &&
    !contact.confirmed &&
    contact.userTo === authUser._id;

  if (experienceOnly && !isLoading && profile && canLoadReply) {
    return (
      <section className="tw:page-container container-spacer">
        <MemberIdentity user={profile} size={64} heading />
        <ReportMember username={profile.username} />
        {isCreatingExperience ? (
          <experiences.Create userFrom={authUser} userTo={profile} />
        ) : ownExperience ? (
          <experiences.Authored
            experience={ownExperience}
            author={authUser}
            recipient={profile}
          />
        ) : (
          <p>
            <a href={getProfileExperiencesPath(profile.username)}>
              {t('Share your experience') as string}
            </a>
          </p>
        )}
      </section>
    );
  }

  return (
    <>
      {!embedded && (
        <TopNavigationSmall
          RemoveContact={contactFeatures.Remove}
          isAdmin={authUser.roles?.includes('admin') || false}
          contact={contact}
          isResolved={contact.$resolved}
          onContactRemoved={removeContact}
          experienceAction={experienceAction}
          selfId={authUser._id}
          userId={profile?._id || ''}
          username={profile?.username || username}
        />
      )}
      {!embedded && (
        <BottomNavigationSmall
          navigation={navigation}
          connections={continuous && referencesEnabled}
          contactCount={contacts.length || 0}
          isSelf={isSelf}
          username={profile?.username || username}
        />
      )}

      <section
        className={
          embedded
            ? 'container-spacer profile-view profile-view-embedded'
            : 'tw:page-container container-spacer profile-view tw:max-sm:mt-4! tw:max-sm:pt-0! tw:max-sm:pb-20! tw:max-sm:px-4!'
        }
      >
        {profile && (authUser.blocked || []).includes(profile._id) && (
          <BlockedMemberBanner username={profile.username} />
        )}

        {isLoading && (
          <div
            className="tw:grid-row content-wait"
            role="alertdialog"
            aria-busy="true"
            aria-live="assertive"
          >
            <small>{t('Wait a moment…') as string}</small>
          </div>
        )}

        {!isLoading &&
          profile?.$resolved &&
          !profile.username &&
          authUser.public !== false && <UserDoesNotExist />}

        {!isLoading &&
          profile?.$resolved &&
          isSelf &&
          authUser.public === false && <ConfirmEmailNotification />}

        {!isLoading && profile?.username && profile.$resolved && (
          <>
            {isSelf && <ProfileCompletionReminders profile={profile} />}
            {pendingIncomingContact && (
              <div
                className="tw:grid-row"
                role="alertdialog"
                aria-labelledby="confirmContactDialogLabel"
              >
                <div className="tw:grid-col-12 text-center">
                  <ul className="list-inline">
                    <li id="confirmContactDialogLabel">
                      <strong>{profile.displayName}</strong>{' '}
                      {t('sent you a contact request') as string}
                    </li>
                    <li>
                      <Button
                        intent="primary"
                        size="sm"
                        render={<a href={`/contact-confirm/${contact._id}`} />}
                      >
                        {t('Confirm Request') as string}
                      </Button>
                    </li>
                    <li>
                      <Button
                        intent="danger"
                        size="sm"
                        type="button"
                        onClick={() => setShowRemoveModal(true)}
                      >
                        {t('Decline Request') as string}
                      </Button>
                    </li>
                  </ul>
                  <hr />
                </div>
              </div>
            )}

            {continuous ? (
              <div className="tw:flex tw:flex-col tw:gap-5 tw:[&_.panel]:mb-4 tw:[&_.panel:last-child]:mb-0 tw:[&_.profile-overview]:text-sm! tw:[&_.panel]:rounded-xl tw:[&_.panel]:shadow-none">
                {(
                  ['overview', 'about', 'accommodation', 'contacts'] as const
                ).map(section =>
                  section === 'contacts' &&
                  !referencesEnabled &&
                  !isSelf &&
                  !contacts.length &&
                  tab !== 'contacts' ? null : (
                    <section
                      key={section}
                      id={`profile-section-${section}`}
                      className="tw:min-w-0 tw:last:min-h-[calc(100dvh-180px)]"
                    >
                      {renderTab(section, profile)}
                    </section>
                  ),
                )}
              </div>
            ) : (
              <div className="tw:grid-row">
                {tab === 'overview' ? (
                  <div className="tw:sm:grid-col-12">
                    {renderTab(tab, profile)}
                  </div>
                ) : (
                  <>
                    <div className="tw:sm:grid-col-3 tw:max-sm:hidden">
                      <ProfileOverview
                        avatarModal={avatarModal}
                        profile={profile}
                        isSelf={isSelf}
                        canOpenCouchsurfing={Boolean(
                          authUser.extSitesCS?.trim(),
                        )}
                      />
                      {!isSelf && (
                        <div className="profile-flags">
                          <ReportMember username={profile.username} />
                          <br />
                          <br />
                          <BlockMember
                            isBlocked={(authUser.blocked || []).includes(
                              profile._id,
                            )}
                            username={profile.username}
                          />
                        </div>
                      )}
                    </div>
                    <div className="tw:sm:grid-col-9">
                      <div className="tw:grid-row tw:max-sm:hidden">
                        <div className="tw:grid-col-12">
                          <div className="tw:mb-2 tw:flex tw:flex-wrap tw:items-center tw:justify-between tw:gap-3">
                            <div className="tw:flex tw:min-w-0 tw:flex-wrap tw:items-center tw:gap-2">
                              <MemberIdentity
                                user={profile}
                                size={64}
                                className="tw:text-xl"
                                heading
                              />
                              {desktop && HostingLink && (
                                <HostingLink
                                  authUser={authUser}
                                  profile={profile}
                                  onClick={event =>
                                    navigation.select(event, 'accommodation')
                                  }
                                />
                              )}
                            </div>
                            {isSelf && (
                              <Button
                                intent="primary"
                                render={<a href="/profile/edit" />}
                              >
                                {t('Edit your profile') as string}
                              </Button>
                            )}
                          </div>
                          {profile.tagline && (
                            <div className="profile-tagline">
                              {profile.tagline}
                            </div>
                          )}
                        </div>
                      </div>

                      {(!isSelf || authUser.roles?.includes('admin')) && (
                        <div className="tw:grid-row tw:max-sm:hidden">
                          <div className="tw:grid-col-12">
                            <ProfileDesktopActions
                              isAdmin={
                                authUser.roles?.includes('admin') || false
                              }
                              isSelf={isSelf}
                              contact={contact}
                              contactResolved={contact.$resolved}
                              onRemoveClick={() => setShowRemoveModal(true)}
                              profile={profile}
                              experienceAction={experienceAction}
                            />
                          </div>
                        </div>
                      )}

                      <div className="tw:grid-row">
                        <div className="tw:grid-col-12">
                          <ProfileTabs
                            navigation={desktop ? navigation : undefined}
                            activePathName={activePathName}
                            contactsCount={contacts.length || 0}
                            initialPathName={activePathName}
                            getExperiencesCount={experiences.getCount}
                            isExperiencesEnabled={referencesEnabled}
                            isOWnProfile={isSelf}
                            userId={profile._id}
                            username={profile.username}
                          />
                          {desktop ? (
                            <DesktopProfileSections
                              key={profile._id}
                              about={renderTab('about', profile)}
                              hosting={renderTab('accommodation', profile)}
                              contacts={
                                isSelf || contacts.length || tab === 'contacts'
                                  ? renderTab('contacts', profile)
                                  : null
                              }
                              experiences={renderTab('experiences', profile)}
                              openExperiences={tab === 'experiences'}
                            />
                          ) : (
                            renderTab(tab, profile)
                          )}
                        </div>
                      </div>
                    </div>
                  </>
                )}
              </div>
            )}
          </>
        )}
      </section>

      {contact._id && (
        <contactFeatures.Remove
          contact={contact as ProfileContact & { _id: string }}
          onCancel={() => setShowRemoveModal(false)}
          onSuccess={() => {
            setShowRemoveModal(false);
            removeContact(contact);
          }}
          selfId={authUser._id}
          show={showRemoveModal}
        />
      )}
    </>
  );
}
