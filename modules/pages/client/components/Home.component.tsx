// External dependencies
import { Trans, useTranslation } from 'react-i18next';
import { useSearch } from '@tanstack/react-router';
import { hasProfilePhoto } from '@/modules/users/client/utils/profile-photo';
import { Button } from '@trustroots/ui/Button';
import { Alert } from '@trustroots/ui/Alert';
import http from '@trustroots/core/http-client';
import { cn } from '@trustroots/ui/cn';
import React, { useState, useEffect } from 'react';
import type { PageTranslator, PageUser } from '../types';

// Internal dependencies
import { getCircleBackgroundStyle } from '@/modules/tribes/client/utils';
import useMediaQuery from '@/modules/core/client/hooks/use-media-query';
import * as circlesAPI from '@/modules/tribes/client/api/tribes.api';
import Board from './PageBoard';
import SiteFooter, {
  type Build,
} from '@/modules/core/client/components/SiteFooter.component';
import type { PhotoCredit } from '@/modules/core/client/components/BoardCredits';
import HomeConnections from './HomeConnections.component';
import HomeFeaturedNostrNotes from './HomeFeaturedNostrNotes.component';
import ManifestoText from './ManifestoText.component';
import Screenshot from '@/modules/core/client/components/Screenshot';
import screenshotProfilePng from '../img/screenshot-profile.png';
import screenshotProfilePng2x from '../img/screenshot-profile-2x.png';
import screenshotProfileWebp from '../img/screenshot-profile.webp';
import screenshotProfileWebp2x from '../img/screenshot-profile-2x.webp';
import screenshotSearchPng from '../img/screenshot-search.png';
import screenshotSearchPng2x from '../img/screenshot-search-2x.png';
import screenshotSearchWebp from '../img/screenshot-search.webp';
import screenshotSearchWebp2x from '../img/screenshot-search-2x.webp';
import { listFeaturedNostrNotes } from '@/modules/core/client/api/featured-nostr-notes.api';
import type { FeaturedNostrNote } from '@/modules/core/shared/featured-nostr-notes.mts';
import type { ConnectionsDiscovery } from '@/modules/tribes/client/api/tribes.api';

/**
 * List of photos to randomly pick as cover photo for homepage
 *
 * @param  {[String]} circleSlug Slug of circle.
 * @return {Array}
 */
interface Circle {
  _id: string;
  color?: string;
  image?: string;
  label: string;
  slug: string;
}

function getBoardPictures(circleSlug?: string) {
  // Default photos
  let boards = [
    'woman-bridge',
    'rainbowpeople',
    'hitchroad',
    'hitchgirl1',
    'wavewatching',
    'sahara-backpacker',
    'hitchtruck',
  ];

  // Different set of photos for cyclists circle
  if (circleSlug === 'cyclists') {
    boards = ['cyclist'];
  }

  // Different set of photos for these 3 circles
  if (
    circleSlug &&
    ['hitchhikers', 'dumpster-divers', 'punks'].includes(circleSlug)
  ) {
    boards = [
      'rainbowpeople',
      'hitchroad',
      'desertgirl',
      'hitchgirl1',
      'hitchgirl2',
      'hitchtruck',
    ];
  }

  return boards;
}

/**
 * Signup URL appended with circle if available
 *
 * @param  {[String]} circleSlug Slug of circle.
 * @return {String} Signup URL
 */
export function getSignupUrl(circleSlug?: string) {
  if (circleSlug) {
    // @TODO: change `tribe` to `circle`, needs changes in Signup form controller
    return `/signup?tribe=${circleSlug}`;
  }

  return '/signup';
}

interface HomeProps {
  build?: Build | null;
  isNativeMobileApp?: boolean;
  photoCredits?: Record<string, PhotoCredit>;
  user?: PageUser | null;
}

function HomeReminder({
  href,
  children,
}: {
  href: string;
  children: React.ReactNode;
}) {
  return (
    <Alert intent="info" role="note">
      <a
        className="tw:font-semibold tw:text-inherit! tw:underline!"
        href={href}
      >
        {children}
      </a>
    </Alert>
  );
}

function MessageNotificationPrompt() {
  const { t } = useTranslation('pages');
  const [showPrompt, setShowPrompt] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    http
      .get<{ hasRegistration: boolean }>('/api/users/unified-push', {
        signal: controller.signal,
      })
      .then(({ data }) => {
        if (!controller.signal.aborted)
          setShowPrompt(data.hasRegistration === false);
      })
      .catch(() => {
        // Only prompt when both notification channels are known to be off.
      });
    return () => controller.abort();
  }, []);

  return (
    showPrompt && (
      <HomeReminder href="/profile/edit/account#message-notifications">
        {t('Turn on message notifications')}
      </HomeReminder>
    )
  );
}

function HomeMemberFeed({ user }: { user: PageUser }) {
  const { t } = useTranslation('users');
  const [feed, setFeed] = useState<{
    notes: FeaturedNostrNote[];
    connections: ConnectionsDiscovery;
  } | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    Promise.allSettled([
      listFeaturedNostrNotes(controller.signal),
      circlesAPI.getConnections(),
    ]).then(([notes, connections]) => {
      if (controller.signal.aborted) return;
      setFeed({
        notes: notes.status === 'fulfilled' ? notes.value : [],
        connections:
          connections.status === 'fulfilled'
            ? connections.value
            : { recent: [], hosts: [] },
      });
    });
    return () => controller.abort();
  }, []);

  return (
    <div className="tw:page-container">
      <div className="home-member-feed" aria-busy={!feed}>
        {!hasProfilePhoto(user) && (
          <HomeReminder href="/profile/edit/photo">
            {t('Add a profile photo')}
          </HomeReminder>
        )}
        {user.messageEmailFrequency === 'off' && <MessageNotificationPrompt />}
        {feed ? (
          <>
            <HomeFeaturedNostrNotes initialNotes={feed.notes} />
            <HomeConnections connections={feed.connections} />
          </>
        ) : (
          <div className="home-member-feed-placeholder" aria-hidden="true">
            <span />
            <span />
          </div>
        )}
      </div>
    </div>
  );
}

export default function Home({ user, photoCredits, build }: HomeProps) {
  const { t: rawT } = useTranslation('pages');
  const t = rawT as unknown as PageTranslator;
  const TypedTrans = Trans as unknown as React.ComponentType<{
    children: React.ReactNode;
    ns: string;
    t: typeof rawT;
    values: { memberCount: string };
  }>;
  // `tribe` route supported for legacy reasons, deprecated Feb 2021
  const { circle: circleRouteParam, tribe: tribeRouteParam } = useSearch({
    strict: false,
  });
  const circleRoute = circleRouteParam || tribeRouteParam;

  // @TODO change this to be based on UI language rather than browser locale
  const memberCount = new Intl.NumberFormat().format(140000);
  const memberCountInterpolation = {
    memberCount,
  } as unknown as React.ReactNode;

  // TODO get header height instead of magic number 56
  const headerHeight = 56;

  const boardHeight = useMediaQuery(
    '(max-width: 480px) and (max-height: 699px)',
  )
    ? 400
    : window.innerHeight - headerHeight + 14;

  const boards = getBoardPictures(circleRoute);

  const [circles, setCircles] = useState<Circle[]>([]);
  const readCircles = circlesAPI.read as unknown as (options: {
    limit: number;
  }) => Promise<Circle[]>;
  const getCircle = circlesAPI.get as unknown as (
    slug: string,
  ) => Promise<Circle | null>;

  useEffect(() => {
    async function fetchData() {
      const circles = await readCircles({ limit: 3 });
      const circleIsLoaded = circles.some(
        circle => circle.slug === circleRoute,
      );

      if (circleRoute && !circleIsLoaded) {
        const extraCircle = await getCircle(circleRoute);

        if (extraCircle && extraCircle._id) {
          circles.unshift(extraCircle);
        }
      }
      setCircles(circles);
    }
    fetchData();
  }, []);

  return (
    <>
      {user && <HomeMemberFeed key={user._id || user.username} user={user} />}
      {!user && (
        // TODO apply tr-boards-ignore-small attribute here and implement functionality in the Board.js controller
        <Board
          className="board-primary home-intro"
          names={boards}
          style={{
            height: boardHeight,
          }}
        >
          <div className="middle-wrapper middle-wrapper-horizontal">
            <div className="middle-content">
              <div className="tw:page-container">
                <div className="tw:grid-row">
                  <div className="tw:grid-col-12 tw:sm:grid-col-8 tw:sm:grid-offset-2">
                    <img
                      className="home-logo tw:max-sm:hidden center-block"
                      src="/img/logo/white.svg"
                      alt="Trustroots"
                      width="210"
                      height="210"
                      aria-hidden="true"
                    />
                    <img
                      className="home-logo tw:block tw:sm:hidden center-block"
                      src="/img/logo/white.svg"
                      alt="Trustroots"
                      width="130"
                      height="130"
                      aria-hidden="true"
                    />
                    <h1 className="sr-only">Trustroots</h1>
                    <h3 className="home-tagline">
                      {t("Travellers' community")}
                    </h3>
                    <h4 className="home-subtagline">
                      {t('Sharing, hosting and getting people together.')}
                    </h4>
                    <Button
                      size="xl"
                      className="home-join tw:max-sm:hidden"
                      render={<a href={getSignupUrl(circleRoute)} />}
                    >
                      {t('Join Trustroots now')}
                    </Button>
                    {/*
                  {!isNativeMobileApp && (
                    <div className="home-apps">
                      <Button
                        size="lg"
                        render={
                          <a
                            href="https://play.google.com/store/apps/details?id=org.trustroots.trapp"
                            rel="noopener"
                          />
                        }
                      >
                        <i className="icon-android"></i>
                        {t('Play Store')}
                      </Button>
                      <Button
                        size="lg"
                        render={
                          <a
                            href="https://apps.apple.com/nl/app/trustroots-community-app/id6447916847"
                            rel="noopener"
                          />
                        }
                      >
                        <i className="icon-apple"></i>
                        {t('App Store')}
                      </Button>
                    </div>
                  )}
                  */}
                    <div className="home-down tw:max-sm:hidden">
                      <i className="icon-down"></i>
                    </div>
                  </div>
                </div>
                {/* .row */}
              </div>
            </div>
          </div>
        </Board>
      )}

      {!user && <HomeFeaturedNostrNotes />}

      {/* How does it work */}
      <section className="home-how">
        <div className="tw:page-container">
          <div className="tw:grid-row">
            <div className="tw:md:grid-col-5 text-center lead">
              <div className="icon-sofa icon-3x text-muted"></div>
              <br />
              <h2 className="font-brand-light">{t('How does it work?')}</h2>
              <br />
              <p className="font-brand-light">
                {t(
                  `Have a look! Travel anywhere and easily find great people who want to
                meet you as well. See where other travellers are and help each other
                out, whether through welcoming them to your home, sharing your stories
                or becoming friends.`,
                )}
                <br />
                <br />
                {/* @TODO remove ns (issue #1368) */}
                <TypedTrans t={rawT} ns="pages" values={{ memberCount }}>
                  Trustroots is over{' '}
                  <a href="/statistics">{memberCountInterpolation} members</a>{' '}
                  strong and growing!
                </TypedTrans>
              </p>
            </div>
            <div aria-hidden className="tw:md:grid-col-7">
              <Screenshot
                png={screenshotSearchPng}
                png2x={screenshotSearchPng2x}
                webp={screenshotSearchWebp}
                webp2x={screenshotSearchWebp2x}
                width={600}
                height={451}
              />
            </div>
          </div>
        </div>
      </section>

      {/* Share */}
      <section className="home-how">
        <div className="tw:page-container">
          <div className="tw:grid-row">
            <div
              aria-hidden
              className="tw:grid-col-12 tw:md:grid-col-7 tw:max-md:hidden"
            >
              <Screenshot
                png={screenshotProfilePng}
                png2x={screenshotProfilePng2x}
                webp={screenshotProfileWebp}
                webp2x={screenshotProfileWebp2x}
                width={600}
                height={443}
              />
            </div>
            <div className="tw:grid-col-12 tw:sm:grid-offset-2 tw:sm:grid-col-8 tw:md:grid-offset-0 tw:md:grid-col-5 text-center lead">
              <div className="home-wohoo center-block tw:max-md:hidden"></div>
              <p className="font-brand-light">
                <br className="tw:max-md:hidden" />
                {t('Share the beautiful you with the world.')}
                <br />
                <br />
                {t(`Put yourself in the shoes of others: what would you like to know about
                your travel buddies? What should they know about you?`)}
                <br />
                <br />
                {t('Be genuine yourself.')}
              </p>
            </div>
          </div>
        </div>
      </section>

      <section className="home-how">
        <div className="tw:page-container">
          <div className="tw:grid-row home-circles-row">
            <div className="home-circles-intro">
              <div className="text-center tribe-intro">
                <h2 className="font-brand-light">{t('Circles')}</h2>
                <p className="font-brand-light">
                  {t(`Joining circles helps you find likeminded Trustroots members and
                tells others what you're interested in.`)}
                  <br />
                  <br />
                  <Button size="lg" render={<a href="/circles" />}>
                    {t('More circles')}
                  </Button>
                </p>
              </div>
            </div>
            <div className="tw:grid-col-12 tw:sm:hidden tribes-xs">
              {circles.slice(0, 3).map(circle => (
                <a
                  key={circle._id}
                  href={`/circles/${circle.slug}`}
                  className="tribe-xs tribe-image tw:rounded-[50%]"
                  style={getCircleBackgroundStyle(circle, '742x496')}
                >
                  {!circle.image && <span>{circle.label.charAt(0)}</span>}
                </a>
              ))}
            </div>
            {circles.slice(0, 3).map((circle, index) => (
              <div
                key={circle._id}
                className={cn('tw:max-sm:hidden home-circle-card', {
                  'home-circle-last': index === 2,
                })}
              >
                <div
                  className="tribe tribe-image tw:rounded-[50%]"
                  style={getCircleBackgroundStyle(circle, '742x496')}
                >
                  <a href={`/circles/${circle.slug}`} className="tribe-link">
                    <h3 className="tribe-label">{circle.label}</h3>
                  </a>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Manifesto */}
      <Board
        className="board-primary board-inset"
        names="mountainforest"
        id="manifesto"
      >
        <div className="tw:page-container">
          <div className="tw:grid-row">
            <div className="tw:md:grid-offset-3 tw:md:grid-col-6 text-center lead font-brand-light">
              <ManifestoText></ManifestoText>
              {!user && (
                <p>
                  <br />
                  <br />
                  <Button
                    size="xl"
                    render={<a href={getSignupUrl(circleRoute)} />}
                  >
                    {t('Join Trustroots')}
                  </Button>
                </p>
              )}
            </div>
          </div>
        </div>
      </Board>

      {/* Footer */}
      <Board
        className="board-primary board-inset home-footer"
        names="bokeh"
        ignoreBackgroundOnSmallScreen
      >
        <div className="tw:page-container">
          <div className="tw:grid-row">
            <div className="tw:sm:grid-col-6 tw:md:grid-col-3">
              <h3 className="font-brand-light">{t('Foundation')}</h3>
              <p>
                {t(`Owned and operated by Trustroots Foundation, a non-profit registered
                in the United Kingdom since March 2015.`)}
              </p>
              <p>
                <i className="icon-right"></i>
                <a
                  href="/foundation"
                  className="home-footer-more font-brand-semibold"
                >
                  {t('Learn more')}
                </a>
              </p>
            </div>
            <div className="tw:sm:grid-col-6 tw:md:grid-col-3">
              <h3 className="font-brand-light">{t('Team')}</h3>
              <p>
                {/* @TODO remove ns (issue #1368) */}
                <Trans t={rawT} ns="pages">
                  Trustroots is being built by a small team of activists who
                  felt that the world of sharing is being taken over by
                  corporations trying to monetize people&apos;s willingness to
                  help each other. Same team brought you also{' '}
                  <a href="https://hitchwiki.org/">Hitchwiki</a>,{' '}
                  <a href="https://trashwiki.org/">Trashwiki</a> and{' '}
                  <a href="https://nomadwiki.org/">Nomadwiki</a>.
                </Trans>
              </p>
              <p>
                <i className="icon-right"></i>
                <a
                  href="/team"
                  className="home-footer-more font-brand-semibold"
                >
                  {t('Meet the team')}
                </a>
              </p>
            </div>
            <div className="tw:sm:grid-col-6 tw:md:grid-col-3">
              <h3 className="font-brand-light">{t('Free and open source')}</h3>
              <p>
                {t(`We think it's a shame that former non-profits have been sold to
                venture capital. We've been running other notable free and open
                projects for a decade now and we hope our deeds so far speak for us.`)}
              </p>
              <p>
                <i className="icon-right"></i>
                <a
                  href="https://team.trustroots.org/"
                  className="home-footer-more font-brand-semibold"
                >
                  {t('For developers')}
                </a>
              </p>
            </div>
            <div className="tw:sm:grid-col-6 tw:md:grid-col-3">
              <ul className="list-unstyled home-footer-pages font-brand-light">
                <li>
                  <a href="/faq">{t('FAQ')}</a>
                </li>
                <li>
                  <a href="https://ideas.trustroots.org/">{t('Blog')}</a>
                </li>
                <li>
                  <a href="/support?category=volunteering">
                    {t('Volunteering')}
                  </a>
                </li>
                <li>
                  <a href="/media">{t('Media')}</a>
                </li>
                <li>
                  <a href="/statistics">{t('Statistics')}</a>
                </li>
                <li>
                  <a href="/safety">{t('Safety')}</a>
                </li>
                <li>
                  <a href="/support">{t('Contact & support')}</a>
                </li>
              </ul>
            </div>
          </div>

          <div className="tw:grid-row text-center">
            <hr className="hr-white hr-xs" />
            {/*
            {!isNativeMobileApp && (
              <div className="home-apps">
                <Button
                  size="lg"
                  render={
                    <a
                      href="https://play.google.com/store/apps/details?id=org.trustroots.trapp"
                      rel="noopener"
                    />
                  }
                >
                  <i className="icon-android"></i>
                  {t('Play Store')}
                </Button>
                <Button
                  size="lg"
                  render={
                    <a
                      href="https://apps.apple.com/nl/app/trustroots-community-app/id6447916847"
                      rel="noopener"
                    />
                  }
                >
                  <i className="icon-apple"></i>
                  {t('App Store')}
                </Button>
              </div>
            )}
            <ul className="list-inline home-footer-some">
              <li>
                <Tooltip id="facebook-tooltip" tooltip="Facebook">
                  <a
                    href="https://www.facebook.com/trustroots.org"
                    aria-label={t('Trustroots at Facebook')}
                  >
                    <i className="icon-facebook icon-lg"></i>
                  </a>
                </Tooltip>
              </li>
              <li>
                <Tooltip id="facebook-tooltip" tooltip="Twitter">
                  <a
                    href="https://twitter.com/trustroots"
                    aria-label={t('Trustroots at Twitter')}
                  >
                    <i className="icon-twitter icon-lg"></i>
                  </a>
                </Tooltip>
              </li>
              <li>
                <Tooltip id="instagram-tooltip" tooltip="Instagram">
                  <a
                    href="https://www.instagram.com/trustroots/"
                    aria-label={t('Trustroots at Instagram')}
                  >
                    <i className="icon-instagram icon-lg"></i>
                  </a>
                </Tooltip>
              </li>
              <li>
                <Tooltip id="github-tooltip" tooltip="GitHub">
                  <a
                    href="https://github.com/Trustroots/trustroots"
                    aria-label={t('Trustroots at GitHub')}
                  >
                    <i className="icon-github icon-lg"></i>
                  </a>
                </Tooltip>
              </li>
            </ul>
            */}

            <SiteFooter
              variant="home"
              photoCredits={photoCredits}
              build={build}
            />
          </div>
          {/* .row */}
        </div>
        {/* /.container */}
      </Board>
    </>
  );
}
