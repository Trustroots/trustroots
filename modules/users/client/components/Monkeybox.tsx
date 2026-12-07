// External dependencies
import React from 'react';
import { useTranslation } from 'react-i18next';

// Internal dependencies
import MemberIdentity from './MemberIdentity';
import LanguageList from './LanguageList';
import TribesInCommon from './TribesInCommon.component';
import type { UserProfile, TribeMembership } from '../types';

type MonkeyboxProfile = UserProfile & {
  member: TribeMembership[];
  memberIds: string[];
  languages: string[];
};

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
        <TribesInCommon
          className="monkeybox-section"
          memberships={user.member}
          memberIds={otherUser.memberIds}
        />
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
