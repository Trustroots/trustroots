import type { PageTranslator } from '../types';
import React from 'react';
import Board from './PageBoard';
import PrivacyRevisionHistory from './PrivacyRevisionHistory';
import { Trans, useTranslation } from 'react-i18next';

export default function Privacy() {
  const { t: rawT } = useTranslation('pages');
  const t = rawT as unknown as PageTranslator;

  return (
    <>
      <Board names="mountainforest">
        <div className="tw:page-container">
          <div className="tw:grid-row">
            <div className="tw:grid-col-12 text-center">
              <br />
              <br />
              <h2>{t('Privacy')}</h2>
            </div>
          </div>
        </div>
      </Board>

      <section className="tw:page-container container-spacer">
        <div className="tw:grid-row">
          <div
            className="tw:grid-col-12 tw:sm:grid-offset-1 tw:sm:grid-col-10 tw:md:grid-offset-2 tw:md:grid-col-8"
            itemScope
            itemType="http://schema.org/Article"
          >
            <h1 itemProp="name">{t('Trustroots Privacy Policy')}</h1>

            <p
              className="text-muted"
              itemProp="datePublished"
              {...{ dateTime: '2014-12-23' }}
            >
              <time itemProp="dateModified" dateTime="2026-11-30">
                {t('Last updated on {{date, LL}}', {
                  date: new Date(2026, 10, 30),
                })}
              </time>
            </p>

            <div itemProp="articleBody">
              <p className="lead">
                <em>
                  {t(
                    'We aim to keep this privacy policy as clear, concise, and easy to understand as possible. We are committed to being transparent and open. This article explains generally how we receive information about you, and what we do with that information once we have it.',
                  )}
                </em>
              </p>
              <p>
                {t(
                  'We work to protect our community and members’ information as online risks evolve, including automated abuse and misuse of AI.',
                )}
              </p>
              <p>
                <Trans t={rawT} ns="pages">
                  We record changes to this policy in the{' '}
                  <a href="#privacy-revision-history">revision history below</a>
                  . When changes materially affect how we use or share your
                  personal information, or how you exercise your rights, we will
                  bring them to your attention through an appropriate notice,
                  such as email or a prominent notice on Trustroots.
                </Trans>
              </p>
              <p>{t('You must be 18 years old or older to use Trustroots.')}</p>
              <h3>{t('Your data is yours')}</h3>
              <Trans t={rawT} ns="pages">
                Members on Trustroots can download their profile, contact and
                hosting data through the{' '}
                <a href="/profile/edit/account">Account settings</a>.
              </Trans>
              <br />
              <br />
              <Trans t={rawT} ns="pages">
                You are able to remove your profile from the Trustroots by
                asking us to delete your account through the{' '}
                <a href="/profile/edit/account">Account settings</a>.
              </Trans>
              <br />
              <br />
              {t(
                'We will never, ever sell your profile data to anyone or try to otherwise use it commercially.',
              )}
              <h3>{t('Information about you')}</h3>
              {t(
                'This information is collected when you provide it to us (like when you fill your profile) or use features of our service (like messaging).',
              )}
              <br />
              <br />
              <ul>
                <li>
                  {t(
                    'Basic profile information such as name, email, language, picture, gender, age, living location and usernames in other networks.',
                  )}
                </li>
                <li>{t('Messages from and to other members')}</li>
                <li>
                  {t('Information about you from other members; references')}
                </li>
                <li>
                  {t(
                    'Information from 3rd party once you connect your account to them',
                  )}
                </li>
                <li>
                  {t(
                    'A keyed hash of the most recent IP address used during authenticated activity. Administrators use it to find accounts sharing an IP address when investigating abuse. The raw address is not stored with your account. The hash replaces the previous one and is deleted with your account. We also use your IP address temporarily with a local location database to estimate the initial map area.',
                  )}
                </li>
              </ul>
              <p>
                {t(
                  "Via mobile devices you may also share content to Trustroots via your device's camera, location sensor or address book. This data is never published or used without your consent and it is always clarified when you are about to give this information to us.",
                )}
              </p>
              <h3>{t('First-party analytics')}</h3>
              <p>
                {t(
                  'We use a self-hosted instance of Umami, served from 1p.trustroots.org, to understand aggregate use of Trustroots and improve the service. We do not use third-party analytics services.',
                )}
              </p>
              <p>
                {t(
                  'Umami does not use analytics cookies or track people across websites. It records limited information such as pages visited, referrer, browser, operating system, device type and approximate country. We do not use this information to build personal profiles or for advertising, and we do not sell it. Analytics data is stored on infrastructure operated for Trustroots.',
                )}
              </p>
              <p>
                {t(
                  'Page addresses are sent to Umami as templates, such as /profile/:username, without usernames, links from emails, search terms or other query strings. If your browser sends a Global Privacy Control or Do Not Track signal, no analytics data is sent.',
                )}
              </p>
              <h3>{t('Nostroots and Nostr')}</h3>
              <p>
                <Trans t={rawT} ns="pages">
                  Trustroots offers an optional Nostr integration through
                  Nostroots. Information you publish to Nostr may be stored and
                  redistributed by relays outside Trustroots&apos; control. Your
                  private signing key remains on your device. See the{' '}
                  <a href="https://nos.trustroots.org/privacy/">
                    Nostroots privacy policy
                  </a>{' '}
                  for details.
                </Trans>
              </p>
              <h3>{t('External services')}</h3>
              <p>
                {t(
                  'Some Trustroots features rely on external services. We would like to reduce our reliance on these services in the future.',
                )}
              </p>
              <div className="table-responsive">
                <table className="table">
                  <caption>{t('Services and providers')}</caption>
                  <thead>
                    <tr>
                      <th scope="col">{t('Service / provider')}</th>
                      <th scope="col">{t('Used for')}</th>
                      <th scope="col">{t('When involved')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr>
                      <th scope="row">{t('Hetzner, Germany')}</th>
                      <td>{t('Hosting Trustroots and its data')}</td>
                      <td>{t('Core infrastructure')}</td>
                    </tr>
                    <tr>
                      <th scope="row">{t('Cloudflare')}</th>
                      <td>{t('DNS and protection from unwanted traffic')}</td>
                      <td>{t('When you visit www.trustroots.org')}</td>
                    </tr>
                    <tr>
                      <th scope="row">{t('Sparkpost EU')}</th>
                      <td>{t('Delivering emails')}</td>
                      <td>{t('When Trustroots sends email')}</td>
                    </tr>
                    <tr>
                      <th scope="row">{t('Gravatar')}</th>
                      <td>{t('Profile images')}</td>
                      <td>{t('When a Gravatar profile image is loaded')}</td>
                    </tr>
                    <tr>
                      <th scope="row">
                        {t('Umami — self-hosted by Trustroots')}
                      </th>
                      <td>{t('Aggregate website analytics')}</td>
                      <td>
                        {t('Website usage; no external analytics provider')}
                      </td>
                    </tr>
                    <tr>
                      <th scope="row">{t('External Nostr relays')}</th>
                      <td>
                        {t(
                          'Storing and redistributing published Nostr content',
                        )}
                      </td>
                      <td>
                        {t('When members use the optional Nostr integration')}
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
              <p>
                {t(
                  'Website traffic to www.trustroots.org has passed through Cloudflare since at least April 2023. Cloudflare processes IP addresses and web requests to deliver and protect the site.',
                )}{' '}
                <a href="https://www.cloudflare.com/privacypolicy/">
                  {t('Cloudflare privacy policy')}
                </a>
              </p>
              <p>
                {t(
                  'Gravatar is optional. In November 2026, more than 8,000 profiles used Gravatar as their profile image source. Most of those profiles see little activity, and we expect the number using Gravatar to decrease over time.',
                )}
              </p>
              <p>{t('Facebook is no longer used for profile images.')}</p>
            </div>
            <hr />
            <PrivacyRevisionHistory />
            <hr />
            <p className="lead">
              <Trans t={rawT} ns="pages">
                Questions? <a href="/support">Drop us a line!</a>
              </Trans>
            </p>
            <p>
              <small className="text-muted">
                <Trans t={rawT} ns="pages">
                  Content available under a{' '}
                  <a
                    href="https://creativecommons.org/licenses/by-sa/4.0/"
                    className="text-muted"
                  >
                    Creative Commons licence
                  </a>
                </Trans>
                .
              </small>
            </p>
          </div>
        </div>
        {/* /.row */}
      </section>
      {/* /.container */}
    </>
  );
}
