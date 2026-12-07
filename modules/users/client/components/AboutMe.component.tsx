// External dependencies
import { useTranslation } from 'react-i18next';
import { Button } from '@trustroots/ui/Button';
import { useQuery } from '@tanstack/react-query';
import React from 'react';

// Internal dependencies
import '@/config/client/i18n';
import {
  plainText,
  plainTextLength,
} from '@/modules/core/client/utils/filters';
import RichText from '@/modules/core/client/components/RichText';
import type { ProfileCircles } from '../member-circles';
import type { UserProfile } from '../types';

interface AboutMeProps {
  profile: Pick<UserProfile, 'description'>;
  isSelf: boolean;
  profileMinimumLength: number;
  readCircles: ProfileCircles['read'];
}

export default function AboutMe({
  profile,
  isSelf,
  profileMinimumLength,
  readCircles,
}: AboutMeProps) {
  const { t } = useTranslation('users') as {
    t: (key: string, options?: Record<string, unknown>) => string;
  };
  const hasHashtags = plainText(profile.description).includes('#');
  const { data: circleLinks } = useQuery({
    queryKey: ['circle-directory'],
    // A limit of zero requests the complete visible circle directory.
    queryFn: () => readCircles({ limit: 0 }),
    select: circles =>
      new Map(
        circles.map(({ slug }): [string, string] => [
          slug.toLowerCase(),
          `/circles/${encodeURIComponent(slug)}`,
        ]),
      ),
    enabled: hasHashtags,
    retry: false,
  });
  const descriptionLength = plainTextLength(profile.description);

  return (
    <>
      <section className="panel panel-default">
        <header className="panel-heading">{t('About me')}</header>
        <div className="panel-body">
          {profile.description && (
            <RichText
              content={profile.description}
              hashtagLinks={circleLinks}
              id="profile-description"
            />
          )}

          {/* If no description, show deep thoughts... */}
          {!profile.description && (
            <blockquote
              aria-label={t(
                'Member has not written description about themself.',
              )}
              className="profile-quote"
            >
              {t('“Everyone is necessarily the hero of their own life story.”')}
            </blockquote>
          )}
        </div>

        {isSelf &&
          descriptionLength > 0 &&
          descriptionLength < profileMinimumLength && (
            <footer className="panel-footer">
              <p className="lead">
                {t(
                  'Your profile description should be longer so that you can send messages.',
                )}
                <br />
                <br />
                <Button intent="primary" render={<a href="/profile/edit" />}>
                  {t('Fill your profile')}
                </Button>
              </p>
            </footer>
          )}
      </section>
    </>
  );
}
