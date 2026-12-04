// External dependencies
import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';

// Internal dependencies
import MemberIdentity from './MemberIdentity';
import LanguageList from './LanguageList';
import type { UserProfile, TribeMembership } from '../types';

type MonkeyboxProfile = UserProfile & {
  member: TribeMembership[];
  memberIds: string[];
  languages: string[];
};

function TribesInCommon({
  user,
  otherUser,
}: {
  user: MonkeyboxProfile;
  otherUser: MonkeyboxProfile;
}) {
  const { t } = useTranslation('users') as {
    t: (key: string, options?: Record<string, unknown>) => string;
  };

  const [tribesInCommon, setTribesInCommon] = useState<
    TribeMembership['tribe'][]
  >([]);

  useEffect(() => {
    // user will have a filled out tribe details, otherUser won't...
    const byId = Object.fromEntries(
      user.member.map(({ tribe }) => [tribe._id, tribe]),
    );
    const tribesInCommon = otherUser.memberIds
      .filter(id => byId[id])
      .map(id => byId[id]);
    setTribesInCommon(tribesInCommon);
  }, [user, otherUser]);

  if (tribesInCommon.length === 0) return null;

  return (
    <div className="monkeybox-section">
      <div className="profile-tribes-common">
        <h4>{t('Circles in common')}</h4>
        <ul className="list-inline">
          {tribesInCommon.map(tribe => (
            <li key={tribe._id}>
              <a className="tribe-link" href={`/circles/${tribe.slug}`}>
                {tribe.label}
              </a>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

export default function Monkeybox({
  user,
  otherUser,
  children,
}: {
  user: MonkeyboxProfile;
  otherUser: MonkeyboxProfile;
  children?: React.ReactNode;
}) {
  const { t } = useTranslation('users') as {
    t: (key: string, options?: Record<string, unknown>) => string;
  };
  const locationLiving = user.locationLiving?.trim();
  return (
    <div className="monkeybox panel panel-default">
      <div className="panel-body">
        <MemberIdentity
          user={user}
          size={36}
          className="tw:text-start"
          profileLink
        />
        {locationLiving && (
          <p className="tw:mt-2 tw:text-start tw:wrap-anywhere">
            {t('Lives in {{locationLiving}}', { locationLiving })}
          </p>
        )}
        {children}
        <TribesInCommon user={user} otherUser={otherUser} />
        {user.languages.length > 0 && (
          <div className="monkeybox-section">
            <h4>{t('Languages')}</h4>
            <LanguageList
              className="list-unstyled"
              languages={user.languages}
              languageLevels={user.languageLevels}
            />
          </div>
        )}
      </div>
    </div>
  );
}
