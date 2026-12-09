// External dependencies
import React from 'react';
import { Trans, useTranslation } from 'react-i18next';

// Internal dependencies
import {
  getNetworkName,
  socialAccountLink,
  hitchwikiMapsProfileLink,
  hitchwikiProfileLink,
  warmshowersProfileLink,
} from '../utils/networks';
import { getGender } from '@/modules/core/client/utils/user_info';
import LanguageList from './LanguageList';
import CouchsurfingProfileAction from './CouchsurfingProfileAction';
import type { UserProfile } from '../types';
import { matrixProfileLink } from '../../shared/profile-contacts.ts';

const PUBLIC_PROVIDER_NAMES = ['github', 'twitter'] as const;

const HITCHWIKI_NETWORKS = [
  { name: 'Hitchwiki', field: 'extSitesHitchwiki', href: hitchwikiProfileLink },
  {
    name: 'Hitchwiki Maps',
    field: 'extSitesHitchwikiMaps',
    href: hitchwikiMapsProfileLink,
  },
] as const;

export default function ProfileViewBasics({
  profile,
  canOpenCouchsurfing = false,
}: {
  profile: UserProfile & { seen?: string };
  canOpenCouchsurfing?: boolean;
}) {
  const { t } = useTranslation('users') as {
    t: (key: string, options?: Record<string, unknown>) => string;
  };
  const getBirthdate = (birthdate: string) =>
    t('{{birthdate, age}} years.', { birthdate: new Date(birthdate) });

  const getReplyRate = (replyRate: string) =>
    t('Reply rate {{replyRate}}.', { replyRate });

  const getReplyTime = (replyTime: string) =>
    t('Replies within {{replyTime}}.', { replyTime });

  const getSeenOnline = (seen?: string) => {
    if (seen) {
      return t('Online {{ date, fromNow }}', { date: new Date(seen) });
    }
    return t('Online long ago');
  };

  /*
   * Rendering functions
   */
  const renderReplyData = (replyRate?: string, replyTime?: string) => (
    <div className="profile-sidebar-section text-muted">
      {replyRate && <span>{getReplyRate(replyRate)}</span>}
      {replyTime && (
        <span>
          {replyRate && <br />}
          {getReplyTime(replyTime)}
        </span>
      )}
    </div>
  );

  const renderBirthdateAndGender = (
    birthdate?: string | null,
    gender?: string,
  ) => {
    return (
      <div className="profile-sidebar-section">
        {birthdate && `${getBirthdate(birthdate)} `}
        {gender && `${getGender(gender)}.`}
      </div>
    );
  };

  const renderMemberSince = (created?: string) => {
    const date = new Date(created ?? NaN);
    if (Number.isNaN(date.getTime())) return null;

    return (
      <div className="profile-sidebar-section">
        <time
          dateTime={date.toISOString()}
          title={t('Member since {{date, ll}}', { date })}
        >
          {t('Registered {{date, fromNow}}', { date })}
        </time>
      </div>
    );
  };

  const renderSeenOnline = (seen?: string) => (
    <div className="profile-sidebar-section">
      <span>{getSeenOnline(seen)}</span>
    </div>
  );

  const renderLocationLiving = (locationLiving: string) => (
    <div className="profile-sidebar-section">
      <i className="icon-fw icon-building text-muted" />
      {/* @TODO remove ns (issue #1368) */}
      <Trans ns="users" values={{ locationLiving }}>
        Lives in{' '}
        <a href={`/search?location=${locationLiving}`}>{locationLiving}</a>
      </Trans>
    </div>
  );

  const renderLocationFrom = (locationFrom: string) => (
    <div className="profile-sidebar-section">
      <i className="icon-fw icon-home text-muted"></i>
      {/* @TODO remove ns (issue #1368) */}
      <Trans ns="users" values={{ locationFrom }}>
        From <a href={`/search?location=${locationFrom}`}>{locationFrom}</a>
      </Trans>
    </div>
  );

  const renderLanguages = (languages: string[]) => (
    <div className="profile-sidebar-section">
      <h4>{t('Languages')}</h4>
      <LanguageList
        className="list-unstyled"
        languages={languages}
        languageLevels={profile.languageLevels}
      />
    </div>
  );

  const publicProviders = PUBLIC_PROVIDER_NAMES.filter(network =>
    Object.prototype.hasOwnProperty.call(
      profile.additionalProvidersData ?? {},
      network,
    ),
  );
  const hasSocialProfiles = Boolean(
    profile.nostrNpub ||
    publicProviders.length ||
    profile.mastodonProfileUrl ||
    profile.matrixUserId ||
    profile.signalUsername,
  );
  const hasTravelProfiles = Boolean(
    profile.extSitesCouchers ||
    profile.extSitesBW ||
    profile.extSitesCS ||
    profile.extSitesWS ||
    profile.extSitesServas ||
    profile.extSitesHitchwiki ||
    profile.extSitesHitchwikiMaps,
  );

  const renderSocialNetworks = () => (
    <section
      className="profile-sidebar-section profile-networks"
      aria-labelledby="profile-networks"
    >
      <h4 id="profile-networks">{t('Elsewhere')}</h4>
      {hasSocialProfiles && (
        <div className="profile-network-group">
          <h5 id="profile-social-messaging">{t('Social and messaging')}</h5>
          <ul aria-labelledby="profile-social-messaging">
            {profile.nostrNpub && (
              <li>
                <strong>{getNetworkName('nostr')}</strong>
                {profile.nostrAddress && <div>{profile.nostrAddress}</div>}
                <div>{profile.nostrNpub}</div>
              </li>
            )}
            {publicProviders.map(network => {
              const href = socialAccountLink(
                network,
                profile.additionalProvidersData?.[network] || {},
              );
              return (
                <li key={network} title={getNetworkName(network)}>
                  <a
                    target={href === '#' ? undefined : '_blank'}
                    rel="noopener noreferrer"
                    href={href}
                  >
                    {getNetworkName(network)}
                  </a>
                </li>
              );
            })}
            {profile.mastodonProfileUrl && (
              <li>
                <a
                  target="_blank"
                  rel="noopener noreferrer"
                  href={profile.mastodonProfileUrl}
                >
                  Mastodon
                </a>
              </li>
            )}
            {profile.matrixUserId && (
              <li>
                <a
                  href={matrixProfileLink(profile.matrixUserId)}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  Matrix: {profile.matrixUserId}
                </a>
              </li>
            )}
            {profile.signalUsername && (
              <li>
                <span>Signal: {profile.signalUsername}</span>
              </li>
            )}
          </ul>
        </div>
      )}
      {hasTravelProfiles && (
        <div className="profile-network-group">
          <h5 id="profile-travel-hospitality">{t('Travel and hospitality')}</h5>
          <ul aria-labelledby="profile-travel-hospitality">
            {profile.extSitesCouchers && (
              <li title="Couchers.org">
                <a
                  target="_blank"
                  rel="noopener noreferrer"
                  href={`https://couchers.org/user/${profile.extSitesCouchers}`}
                >
                  Couchers.org: {profile.extSitesCouchers}
                </a>
              </li>
            )}

            {profile.extSitesBW && (
              <li title="BeWelcome">
                <a
                  target="_blank"
                  rel="noopener noreferrer"
                  href={`https://www.bewelcome.org/members/${profile.extSitesBW}`}
                >
                  BeWelcome: {profile.extSitesBW}
                </a>
              </li>
            )}

            {profile.extSitesCS && (
              <li title="Couchsurfing">
                {canOpenCouchsurfing ? (
                  <CouchsurfingProfileAction
                    handle={profile.extSitesCS}
                    className="profile-network-action"
                    variant="link"
                  >
                    Couchsurfing: {profile.extSitesCS}
                  </CouchsurfingProfileAction>
                ) : (
                  <span>Couchsurfing: {profile.extSitesCS}</span>
                )}
              </li>
            )}
            {profile.extSitesServas && (
              <li title="Servas">
                <a
                  target="_blank"
                  rel="noopener noreferrer"
                  href={`https://servas.org/${profile.extSitesServas}`}
                >
                  Servas: {profile.extSitesServas}
                </a>
              </li>
            )}
            {HITCHWIKI_NETWORKS.map(({ name, field, href }) => {
              const handle = profile[field];
              return (
                handle && (
                  <li title={name} key={field}>
                    <a
                      target="_blank"
                      rel="noopener noreferrer"
                      href={href(handle)}
                    >
                      {name}: {handle}
                    </a>
                  </li>
                )
              );
            })}
            {profile.extSitesWS && (
              <li title="Warmshowers">
                <a
                  target="_blank"
                  rel="noopener noreferrer"
                  href={warmshowersProfileLink(profile.extSitesWS)}
                >
                  Warmshowers
                </a>
              </li>
            )}
          </ul>
        </div>
      )}
    </section>
  );

  return (
    <div>
      {(profile.isVolunteer || profile.isVolunteerAlumni) && (
        <div className="profile-sidebar-section">
          ✨{' '}
          <a href="/team">
            {profile.isVolunteer && t('Trustroots volunteer')}
            {profile.isVolunteerAlumni && t('Trustroots volunteer alumni')}
          </a>
        </div>
      )}

      {profile.isGreeter && (
        <div className="profile-sidebar-section">
          👋 <a href="/team/greeters">{t('Trustroots greeter')}</a>
        </div>
      )}

      {/* reply rate and reply time */}
      {(profile.replyRate || profile.replyTime) &&
        renderReplyData(profile.replyRate, profile.replyTime)}

      {/* birthdate and gender */}
      {(profile.birthdate || profile.gender) &&
        renderBirthdateAndGender(profile.birthdate, profile.gender)}

      {/* member since */}
      {renderMemberSince(profile.created)}
      {/* seen online */}
      {renderSeenOnline(profile.seen)}

      {/* location living */}
      {profile.locationLiving && renderLocationLiving(profile.locationLiving)}

      {/* location from */}
      {profile.locationFrom && renderLocationFrom(profile.locationFrom)}

      {/* languages */}
      {profile.languages?.length ? renderLanguages(profile.languages) : null}

      {(hasSocialProfiles || hasTravelProfiles) && renderSocialNetworks()}
    </div>
  );
}
