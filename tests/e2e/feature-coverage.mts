type ClientRouteReference = {
  state: string;
  url: string;
  source: string;
  [property: string]: unknown;
};

type ApiRouteReference = {
  method: string;
  path: string;
  source: string;
  [property: string]: unknown;
};

export type FeatureDefinition = {
  id: string;
  area: string;
  status: string;
  description: string;
  roles: string[];
  references: {
    clientRoutes?: ClientRouteReference[];
    apiRoutes?: ApiRouteReference[];
  };
  requiredScenarios: string[];
  exclusionReason?: string;
  replacedBy?: string;
  relatedSpecs: Array<{ file: string; title: string }>;
};

export type FeatureManifest = {
  schemaVersion: number;
  generatedFrom: {
    clientRouteGlobs: string[];
    serverRouteGlobs: string[];
  };
  coveragePolicy: Record<string, string>;
  statuses: { active: string; excluded: string };
  areas: Record<string, string>;
  roleDefinitions: Record<string, string>;
  features: FeatureDefinition[];
};

const STATUS = {
  active: 'active',
  excluded: 'excluded',
};

const AREA = {
  publicCore: 'public-core',
  authAccount: 'auth-account',
  profileOnboarding: 'profile-onboarding',
  searchOffersCircles: 'search-offers-circles',
  relationshipsSafety: 'relationships-safety',
  messages: 'messages',
  experiencesReferences: 'experiences-references',
  adminModeration: 'admin-moderation',
  integrationsExcluded: 'integrations-excluded',
};

const ROLE_DEFINITIONS = {
  visitor: 'Unauthenticated browser user.',
  member:
    'Authenticated user; use a narrower role when the feature depends on public/confirmed profile state.',
  'unconfirmed-member':
    'Authenticated user whose profile is not yet public because email confirmation is pending.',
  'confirmed-member':
    'Authenticated public user; required for APIs that enforce req.user.public === true.',
  'shadowbanned-member':
    'Authenticated user with the shadowban role, used to verify hidden member-facing behavior.',
  admin: 'Authenticated user with the admin role.',
  'support-team':
    'Authenticated support volunteer with report-scoped investigation access.',
  'welcome-team':
    'Authenticated user with acquisition and own-account blocker viewing access.',
  browser:
    'Browser/platform-originated request, such as security reporting telemetry.',
  'external-client':
    'Non-browser client or integration endpoint excluded from web feature coverage.',
  'external-service':
    'Third-party service callback or webhook excluded from web feature coverage.',
};

const source = {
  adminClient: 'apps/web/src/routes/',
  adminServer: 'modules/admin/server/routes/admin.server.routes.mjs',
  contactsClient: 'modules/contacts/client/config/contacts.client.routes.js',
  contactsServer: 'modules/contacts/server/routes/contacts.server.routes.js',
  coreClient: 'modules/core/client/config/core.client.routes.js',
  coreServer: 'modules/core/server/routes/core.server.routes.js',
  experiencesServer:
    'modules/experiences/server/routes/experiences.server.routes.js',
  messagesClient: 'modules/messages/client/config/messages.client.routes.js',
  messagesServer: 'modules/messages/server/routes/messages.server.routes.js',
  offersClient: 'modules/offers/client/config/offers.client.routes.js',
  offersServer: 'modules/offers/server/routes/offers.server.routes.js',
  pagesClient: 'modules/pages/client/config/pages.client.routes.js',
  pagesServer: 'modules/pages/server/routes/pages.server.routes.js',
  referencesThreadServer:
    'modules/references-thread/server/routes/reference-thread.server.routes.js',
  searchClient: 'modules/search/client/config/search.client.routes.js',
  sparkpostServer: 'modules/sparkpost/server/routes/sparkpost.server.routes.js',
  statisticsClient:
    'modules/statistics/client/config/statistics.client.routes.js',
  statisticsServer:
    'modules/statistics/server/routes/statistics.server.routes.js',
  supportClient: 'modules/support/client/config/support.client.routes.js',
  supportServer: 'modules/support/server/routes/support.server.routes.js',
  tribesClient: 'modules/tribes/client/config/tribes.client.routes.js',
  tribesServer: 'modules/tribes/server/routes/tribes.server.routes.js',
  usersClient: 'modules/users/client/config/users.client.routes.js',
  usersServer: 'modules/users/server/routes/users.server.routes.js',
  usersAuthServer: 'modules/users/server/routes/auth.server.routes.js',
  usersSessionsServer: 'modules/users/server/routes/sessions.server.routes.mjs',
  usersBlockServer: 'modules/users/server/routes/users-block.server.routes.js',
};

function clientRoute(
  state: string,
  url: string,
  routeSource: string,
  extra: Record<string, unknown> = {},
): ClientRouteReference {
  return {
    state,
    url,
    source: routeSource,
    ...extra,
  };
}

function apiRoute(
  method: string,
  path: string,
  routeSource: string,
  extra: Record<string, unknown> = {},
): ApiRouteReference {
  return {
    method,
    path,
    source: routeSource,
    ...extra,
  };
}

const specPaths: Record<string, string> = {
  'admin-circles.spec.js': 'features/admin-moderation/admin-circles.spec.ts',
  'signin-challenge.spec.js': 'features/auth-account/signin-challenge.spec.ts',
  'integrated-account-access.spec.js':
    'features/auth-account/integrated-account-access.spec.ts',
  'account-email-tokens.spec.js':
    'features/auth-account/account-email-tokens.spec.js',
  'account-settings.spec.js': 'features/auth-account/account-settings.spec.js',
  'staff-passkeys.spec.js': 'features/auth-account/staff-passkeys.spec.js',
  'experience-changes.spec.js':
    'features/experiences-references/experience-changes.spec.js',
  'admin-acquisition.spec.js':
    'features/admin-moderation/admin-acquisition.spec.js',
  'admin-inspection.spec.js':
    'features/admin-moderation/admin-inspection.spec.js',
  'admin-mongo.spec.ts': 'features/admin-moderation/admin-mongo.spec.ts',
  'admin-newsletter-api.spec.js':
    'features/admin-moderation/admin-newsletter-api.spec.js',
  'admin-notes.spec.js': 'features/admin-moderation/admin-notes.spec.js',
  'admin-pages.spec.js': 'features/admin-moderation/admin-pages.spec.js',
  'admin-reference-errors.spec.js':
    'features/admin-moderation/admin-reference-errors.spec.js',
  'admin-role-audit.spec.js':
    'features/admin-moderation/admin-role-audit.spec.js',
  'admin-signup-watchlist.spec.js':
    'features/admin-moderation/admin-signup-watchlist.spec.js',
  'admin-search.spec.js': 'features/admin-moderation/admin-search.spec.js',
  'admin-user-deletion.spec.js':
    'features/admin-moderation/admin-user-deletion.spec.js',
  'auth-smoke.spec.js': 'features/auth-account/auth-smoke.spec.js',
  'authenticated.spec.js': 'features/profile-onboarding/authenticated.spec.js',
  'contacts-and-blocks.spec.js':
    'features/relationships-safety/contacts-and-blocks.spec.js',
  'core-gaps.spec.js': 'features/public-core/core-gaps.spec.js',
  'desktop-navigation.spec.js':
    'features/public-core/desktop-navigation.spec.js',
  'experience-actions.spec.js':
    'features/experiences-references/experience-actions.spec.js',
  'experiences.spec.js': 'features/experiences-references/experiences.spec.js',
  'footer.spec.js': 'features/public-core/footer.spec.js',
  'member.spec.js': 'features/profile-onboarding/member.spec.js',
  'message-actions.spec.js': 'features/messages/message-actions.spec.js',
  'messages-api.spec.js': 'features/messages/messages-api.spec.js',
  'messages.spec.js': 'features/messages/messages.spec.js',
  'reply-statistics.spec.js': 'features/messages/reply-statistics.spec.js',
  'nostr.spec.js': 'features/public-core/nostr.spec.js',
  'offers-and-circles.spec.js':
    'features/search-offers-circles/offers-and-circles.spec.js',
  'public-pages.spec.js': 'features/public-core/public-pages.spec.js',
  'search-map-rendered.spec.js':
    'features/search-offers-circles/search-map-rendered.spec.js',
  'seeded-content.spec.js': 'features/public-core/seeded-content.spec.js',
};

function spec(
  file: string,
  title: string,
): FeatureDefinition['relatedSpecs'][number] {
  return {
    file: `tests/e2e/${specPaths[file] || file}`,
    title,
  };
}

const features = [
  {
    id: 'public.home',
    area: AREA.publicCore,
    status: STATUS.active,
    description:
      'Visitors can reach authentication entry points and members can discover recently active and hosting connections.',
    roles: ['visitor', 'member'],
    references: {
      clientRoutes: [clientRoute('home', '/?tribe?circle', source.pagesClient)],
      apiRoutes: [
        apiRoute(
          'GET',
          '/api/tribes/discovery/connections',
          source.tribesServer,
        ),
      ],
    },
    requiredScenarios: [
      'Homepage loads for visitors.',
      'Sign in and sign up entry points are visible.',
      'Homepage footer links to public statistics.',
      'Homepage footer links to safety guidance.',
      'Optional circle/tribe query parameters do not break the page.',
      'Home circles have space below the preceding image at desktop and mobile widths.',
      'Signed-in members can find recent connections and hosting connections.',
      'Members without message alerts can enable them from the homepage.',
      'Signed-in members see updates, the connections map and recent connections in that order.',
      'The connections map shows people who are happy to meet when they are not hosting.',
    ],
    relatedSpecs: [
      spec(
        'auth-smoke.spec.js',
        'homepage loads and exposes authentication entry points',
      ),
      spec(
        'bootstrap-ui-regressions.spec.js',
        'home circles have room below the preceding image',
      ),
      spec(
        'features/public-core/home-notifications.spec.ts',
        'homepage links members without message alerts to their notification settings',
      ),
      spec(
        'features/public-core/connections-home.spec.ts',
        'signed-in homepage lays out recent connections and opens hosting offers',
      ),
      spec(
        'features/public-core/connections-home.spec.ts',
        'signed-in homepage puts updates first and shows connections happy to meet',
      ),
    ],
  },
  {
    id: 'public.not-found',
    area: AREA.publicCore,
    status: STATUS.active,
    description:
      'Unknown browser routes render the user-facing not found page.',
    roles: ['visitor', 'member'],
    references: {
      clientRoutes: [clientRoute('not-found', '/not-found', source.coreClient)],
      apiRoutes: [
        apiRoute(
          'GET',
          '/:url(api|modules|lib|developers)/*',
          source.coreServer,
        ),
      ],
    },
    requiredScenarios: [
      'Unknown client route redirects to /not-found.',
      'Unknown API/module/lib/developer route returns not found.',
    ],
    relatedSpecs: [
      spec('public-pages.spec.js', 'unknown routes render the not found page'),
    ],
  },
  {
    id: 'public.rules',
    area: AREA.publicCore,
    status: STATUS.active,
    description: 'Rules page is available to visitors.',
    roles: ['visitor'],
    references: {
      clientRoutes: [clientRoute('rules', '/rules', source.pagesClient)],
      apiRoutes: [],
    },
    requiredScenarios: ['Rules page loads with the expected title/content.'],
    relatedSpecs: [
      spec('public-pages.spec.js', 'public marketing page /rules loads'),
    ],
  },
  {
    id: 'public.safety',
    area: AREA.publicCore,
    status: STATUS.active,
    description:
      'Practical safety guidance is available to hosts, travellers, and visitors.',
    roles: ['visitor', 'member'],
    references: {
      clientRoutes: [clientRoute('safety', '/safety', source.pagesClient)],
      apiRoutes: [],
    },
    requiredScenarios: [
      'Safety page loads with precautions, reporting, and emergency guidance.',
      'A signed-in member’s safety page visit persists across sessions.',
    ],
    relatedSpecs: [
      spec('public-pages.spec.js', 'public marketing page /safety loads'),
      spec(
        'react-home-safety.spec.js',
        'a signed-in safety page visit persists across browser sessions',
      ),
    ],
  },
  {
    id: 'public.team',
    area: AREA.publicCore,
    status: STATUS.active,
    description: 'Team page and volunteers list are available to visitors.',
    roles: ['visitor'],
    references: {
      clientRoutes: [clientRoute('team', '/team', source.pagesClient)],
      apiRoutes: [apiRoute('GET', '/api/volunteers', source.pagesServer)],
    },
    requiredScenarios: [
      'Team page loads.',
      'Volunteers API returns the data used by the public team page.',
    ],
    relatedSpecs: [
      spec('public-pages.spec.js', 'public marketing page /team loads'),
    ],
  },
  {
    id: 'public.privacy',
    area: AREA.publicCore,
    status: STATUS.active,
    description: 'Privacy policy page is available to visitors.',
    roles: ['visitor'],
    references: {
      clientRoutes: [clientRoute('privacy', '/privacy', source.pagesClient)],
      apiRoutes: [],
    },
    requiredScenarios: ['Privacy page loads with the expected title/content.'],
    relatedSpecs: [
      spec('public-pages.spec.js', 'public marketing page /privacy loads'),
    ],
  },
  {
    id: 'public.contribute',
    area: AREA.publicCore,
    status: STATUS.active,
    description: 'Contribute page is available to visitors.',
    roles: ['visitor'],
    references: {
      clientRoutes: [
        clientRoute('contribute', '/contribute', source.pagesClient),
      ],
      apiRoutes: [],
    },
    requiredScenarios: [
      'Contribute page loads with the expected title/content.',
    ],
    relatedSpecs: [
      spec('public-pages.spec.js', 'public marketing page /contribute loads'),
    ],
  },
  {
    id: 'public.faq-general',
    area: AREA.publicCore,
    status: STATUS.active,
    description: 'General FAQ page is available to visitors.',
    roles: ['visitor'],
    references: {
      clientRoutes: [
        clientRoute('faq.general', '/faq', source.pagesClient, {
          parentState: 'faq',
        }),
      ],
      apiRoutes: [],
    },
    requiredScenarios: [
      'General FAQ page loads.',
      'FAQ filter matches answer text across categories and can be cleared.',
      'FAQ filter reports when no questions match.',
    ],
    relatedSpecs: [
      spec('public-pages.spec.js', 'public marketing page /faq loads'),
      spec('faq-filter.spec.js', 'visitors can filter FAQ questions'),
    ],
  },
  {
    id: 'public.faq-get-started',
    area: AREA.publicCore,
    status: STATUS.active,
    description: 'Get Started FAQ guidance is available to visitors.',
    roles: ['visitor'],
    references: {
      clientRoutes: [
        clientRoute('faq.get-started', '/faq/get-started', source.pagesClient, {
          parentState: 'faq',
        }),
      ],
      apiRoutes: [],
    },
    requiredScenarios: [
      'Visitors can open Get Started and find all four wiki guides.',
      'FAQ search can find a Get Started answer from another category.',
    ],
    relatedSpecs: [
      spec(
        'faq-filter.spec.js',
        'visitors can find getting-started guidance in the FAQ',
      ),
    ],
  },
  {
    id: 'public.faq-circles',
    area: AREA.publicCore,
    status: STATUS.active,
    description: 'Circles FAQ page is available to visitors.',
    roles: ['visitor'],
    references: {
      clientRoutes: [
        clientRoute('faq.circles', '/faq/circles', source.pagesClient, {
          parentState: 'faq',
        }),
      ],
      apiRoutes: [],
    },
    requiredScenarios: ['Circles FAQ page loads.'],
    relatedSpecs: [
      spec('public-pages.spec.js', 'public marketing page /faq/circles loads'),
    ],
  },
  {
    id: 'public.faq-foundation',
    area: AREA.publicCore,
    status: STATUS.active,
    description: 'Foundation FAQ page is available to visitors.',
    roles: ['visitor'],
    references: {
      clientRoutes: [
        clientRoute('faq.foundation', '/faq/foundation', source.pagesClient, {
          parentState: 'faq',
        }),
      ],
      apiRoutes: [],
    },
    requiredScenarios: ['Foundation FAQ page loads.'],
    relatedSpecs: [
      spec(
        'public-pages.spec.js',
        'public marketing page /faq/foundation loads',
      ),
    ],
  },
  {
    id: 'public.faq-technology',
    area: AREA.publicCore,
    status: STATUS.active,
    description: 'Technology FAQ page is available to visitors.',
    roles: ['visitor'],
    references: {
      clientRoutes: [
        clientRoute('faq.technology', '/faq/technology', source.pagesClient, {
          parentState: 'faq',
        }),
      ],
      apiRoutes: [],
    },
    requiredScenarios: ['Technology FAQ page loads.'],
    relatedSpecs: [
      spec(
        'public-pages.spec.js',
        'public marketing page /faq/technology loads',
      ),
    ],
  },
  {
    id: 'public.faq-bugs-and-features',
    area: AREA.publicCore,
    status: STATUS.active,
    description: 'Bugs and features FAQ page is available to visitors.',
    roles: ['visitor', 'member'],
    references: {
      clientRoutes: [
        clientRoute(
          'faq.bugs-and-features',
          '/faq/bugs-and-features',
          source.pagesClient,
          { parentState: 'faq' },
        ),
      ],
      apiRoutes: [],
    },
    requiredScenarios: [
      'Bugs and features FAQ page loads.',
      'Bug reporting guidance loads.',
      'The FAQ links primarily to the support form and retains GitHub as an optional route.',
      'Obsolete GitHub search and signup instructions are absent.',
    ],
    relatedSpecs: [
      spec(
        'public-pages.spec.js',
        'public marketing page /faq/bugs-and-features loads',
      ),
      spec(
        'support-categories.spec.js',
        'signed-in support menu opens the bug report form and the FAQ keeps GitHub optional',
      ),
    ],
  },
  {
    id: 'public.foundation',
    area: AREA.publicCore,
    status: STATUS.active,
    description: 'Foundation page is available to visitors.',
    roles: ['visitor'],
    references: {
      clientRoutes: [
        clientRoute('foundation', '/foundation', source.pagesClient),
      ],
      apiRoutes: [],
    },
    requiredScenarios: ['Foundation page loads.'],
    relatedSpecs: [
      spec('public-pages.spec.js', 'public marketing page /foundation loads'),
    ],
  },
  {
    id: 'public.media',
    area: AREA.publicCore,
    status: STATUS.active,
    description: 'Media page is available to visitors.',
    roles: ['visitor'],
    references: {
      clientRoutes: [clientRoute('media', '/media', source.pagesClient)],
      apiRoutes: [],
    },
    requiredScenarios: ['Media page loads.'],
    relatedSpecs: [
      spec('public-pages.spec.js', 'public marketing page /media loads'),
    ],
  },
  {
    id: 'public.volunteering',
    area: AREA.publicCore,
    status: STATUS.active,
    description:
      'Prospective volunteers can send a support enquiry and signed-in members can join a Nostr chat.',
    roles: ['visitor', 'member'],
    references: {
      clientRoutes: [
        clientRoute('volunteering', '/volunteering', source.pagesClient),
      ],
      apiRoutes: [],
    },
    requiredScenarios: [
      'Volunteering page loads.',
      'Visitors can submit a volunteer enquiry from the volunteering page.',
      'Members can submit a volunteer enquiry from the volunteering page.',
      'Visitors see a sign-in link, and members can read volunteering chat without a signer.',
      'Trustroots signs a linked member’s post on the volunteering topic.',
    ],
    relatedSpecs: [
      spec(
        'features/public-core/radio-circle.spec.ts',
        'volunteering chat reads and publishes on its own Nostr topic',
      ),
      spec('public-pages.spec.js', 'public marketing page /volunteering loads'),
      spec(
        'support-categories.spec.js',
        'visitor can send a volunteer enquiry from the volunteering page',
      ),
      spec(
        'support-categories.spec.js',
        'member can send a volunteer enquiry from the volunteering page',
      ),
    ],
  },
  {
    id: 'public.guide',
    area: AREA.publicCore,
    status: STATUS.active,
    description: 'Guide page is available to visitors.',
    roles: ['visitor'],
    references: {
      clientRoutes: [clientRoute('guide', '/guide', source.pagesClient)],
      apiRoutes: [],
    },
    requiredScenarios: ['Guide page loads.'],
    relatedSpecs: [
      spec('public-pages.spec.js', 'public marketing page /guide loads'),
    ],
  },
  {
    id: 'public.about-redirect',
    area: AREA.publicCore,
    status: STATUS.active,
    description: 'Legacy about route redirects to the homepage.',
    roles: ['visitor'],
    references: {
      clientRoutes: [clientRoute('about', '/about', source.pagesClient)],
      apiRoutes: [],
    },
    requiredScenarios: ['/about redirects to the homepage.'],
    relatedSpecs: [
      spec('public-pages.spec.js', '/about redirects to the homepage'),
    ],
  },
  {
    id: 'public.navigation',
    area: AREA.publicCore,
    status: STATUS.active,
    description:
      'Authenticated members can open the compact navigation page and sign out from it.',
    roles: ['member'],
    references: {
      clientRoutes: [
        clientRoute('navigation', '/navigation', source.pagesClient, {
          requiresAuth: true,
        }),
      ],
      apiRoutes: [
        apiRoute('POST', '/api/auth/signout', source.usersAuthServer),
      ],
    },
    requiredScenarios: [
      'Member navigation page loads.',
      'Navigation lists the expected member shortcuts.',
      'Navigation links to public statistics.',
      'Navigation links to safety guidance.',
      'Sign out action clears the session.',
    ],
    relatedSpecs: [
      spec('authenticated.spec.js', 'navigation page lists member shortcuts'),
      spec('authenticated.spec.js', 'member can sign out'),
    ],
  },
  {
    id: 'public.android-preview',
    area: AREA.publicCore,
    status: STATUS.active,
    description:
      'Android visitors can download the preview and old app users can find switching instructions.',
    roles: ['visitor', 'member'],
    references: {
      clientRoutes: [
        clientRoute('home', '/?tribe?circle', source.pagesClient),
        clientRoute('inbox', '/messages', source.messagesClient, {
          requiresAuth: true,
        }),
      ],
    },
    requiredScenarios: [
      'An Android guest can open the preview download in the same tab.',
      'An Android member sees the link below navigation and above the inbox controls.',
      'Other platforms do not see the preview link.',
      'The old Android app keeps the warning visible and offers switching instructions.',
    ],
    relatedSpecs: [
      spec(
        'features/public-core/android-apk-header.spec.ts',
        'guest can open the signed preview download from home',
      ),
      spec(
        'features/public-core/android-apk-header.spec.ts',
        'member sees the download link on a direct visit to Messages',
      ),
      spec(
        'features/public-core/android-apk-header.spec.ts',
        'header omits the APK link',
      ),
      spec(
        'features/public-core/legacy-android-upgrade.spec.ts',
        'keeps the unsupported app warning visible after closing the instructions',
      ),
    ],
  },
  {
    id: 'public.footer',
    area: AREA.publicCore,
    status: STATUS.active,
    description:
      'Public pages render a compact footer with stable links and deployed build metadata.',
    roles: ['visitor'],
    references: {
      clientRoutes: [clientRoute('faq.general', '/faq', source.pagesClient)],
      apiRoutes: [],
    },
    requiredScenarios: [
      'Standard footer shows compact public links on desktop.',
      'Standard footer omits the Contribute navigation link.',
      'Standard footer links to the deployed GitHub commit.',
      'Standard footer remains hidden on mobile.',
    ],
    relatedSpecs: [
      spec(
        'footer.spec.js',
        'standard footer shows compact links and build metadata on desktop',
      ),
      spec('footer.spec.js', 'standard footer stays hidden on mobile'),
    ],
  },
  {
    id: 'public.support-page',
    area: AREA.publicCore,
    status: STATUS.active,
    description: 'Support page is available and renders the contact form.',
    roles: ['visitor', 'member'],
    references: {
      clientRoutes: [
        clientRoute('support', '/support?report=', source.supportClient),
      ],
      apiRoutes: [],
    },
    requiredScenarios: [
      'Support page loads for visitors.',
      'Support page accepts the report query parameter.',
      'Profile report links prefill the reported member without replacing the reporter.',
      'Support contact form is visible.',
      'Signed-in members can open the preselected bug report category from the support menu.',
    ],
    relatedSpecs: [
      spec('public-pages.spec.js', 'public marketing page /support loads'),
      spec('public-pages.spec.js', 'support page renders the contact form'),
      spec(
        'support-categories.spec.js',
        'signed-in support menu opens the bug report form and the FAQ keeps GitHub optional',
      ),
    ],
  },
  {
    id: 'public.support-submit',
    area: AREA.publicCore,
    status: STATUS.active,
    description: 'Visitors and members can submit support requests.',
    roles: ['visitor', 'member'],
    references: {
      clientRoutes: [
        clientRoute('support', '/support?report=', source.supportClient),
      ],
      apiRoutes: [apiRoute('POST', '/api/support', source.supportServer)],
    },
    requiredScenarios: [
      'Support request submission succeeds with valid data.',
      'Support request validation errors are shown without sending email.',
      'Account help requests retain their category in storage and email.',
      'Bug reports retain their category in storage and email.',
      'Other requests retain their category in storage and email.',
      'Profile reports retain the reported member and reporter in storage and email.',
    ],
    relatedSpecs: [
      spec(
        'support-categories.spec.js',
        'visitor can send a support request in the account category',
      ),
      spec(
        'support-categories.spec.js',
        'visitor can send a support request in the reportBug category',
      ),
      spec(
        'support-categories.spec.js',
        'visitor can send a support request in the other category',
      ),
    ],
  },
  {
    id: 'public.statistics',
    area: AREA.publicCore,
    status: STATUS.active,
    description: 'Statistics page and public statistics API are available.',
    roles: ['visitor', 'member'],
    references: {
      clientRoutes: [
        clientRoute('statistics', '/statistics', source.statisticsClient),
      ],
      apiRoutes: [
        apiRoute('GET', '/api/statistics', source.statisticsServer),
        apiRoute('GET', '/api/statistics/charts', 'config/lib/express.mts'),
        apiRoute(
          'GET',
          '/api/experiences/suggestion',
          source.experiencesServer,
        ),
      ],
    },
    requiredScenarios: [
      'Statistics page loads for visitors.',
      'Statistics page loads for signed-in members.',
      'Public statistics API returns deterministic connection and message-interaction data.',
      'Visitors do not see an experience-writing encouragement.',
      'Signed-in members without an eligible contact see a general experience-writing encouragement.',
      'Signed-in members can be encouraged to write an experience for an eligible confirmed contact.',
      'The personalised encouragement opens the suggested contact experience form.',
      'Public weekly trends and member activity match the chart API.',
      'Pending chart data does not block statistics or support navigation.',
      'Chart failures show a readable status and leave other statistics available.',
    ],
    relatedSpecs: [
      spec('seeded-content.spec.js', 'statistics page loads for visitors'),
      spec(
        'statistics-availability.spec.js',
        'statistics remains usable while charts are loading',
      ),
      spec(
        'statistics-availability.spec.js',
        'statistics shows an independent chart error when the chart API fails',
      ),
      spec(
        'statistics-availability.spec.js',
        'statistics renders MongoDB-backed charts without Grafana',
      ),
      spec(
        'authenticated.spec.js',
        'statistics page loads for a signed in member',
      ),
      spec(
        'authenticated.spec.js',
        'statistics suggests an eligible contact and opens their experience form',
      ),
    ],
  },
  {
    id: 'public.languages-api',
    area: AREA.publicCore,
    status: STATUS.active,
    description:
      'Language API returns available locales for client language UX.',
    roles: ['visitor', 'member'],
    references: {
      clientRoutes: [],
      apiRoutes: [apiRoute('GET', '/api/languages', source.coreServer)],
    },
    requiredScenarios: ['Languages API returns a non-empty locale list.'],
    relatedSpecs: [
      spec('seeded-content.spec.js', 'languages API returns a non-empty list'),
    ],
  },
  {
    id: 'public.nostr-well-known',
    area: AREA.publicCore,
    status: STATUS.active,
    description:
      'NIP-05 well-known endpoint exposes valid public Nostr keys only.',
    roles: ['visitor'],
    references: {
      clientRoutes: [],
      apiRoutes: [
        apiRoute('GET', '/.well-known/nostr.json', source.coreServer),
      ],
    },
    requiredScenarios: [
      'Invalid name query returns 400.',
      'Unknown user returns an empty names object with CORS headers.',
      'Unconfirmed or hidden users are not exposed.',
      'Public member with a valid npub is exposed as NIP-05 hex key.',
    ],
    relatedSpecs: [
      spec('nostr.spec.js', 'rejects a non-string username with a 400'),
      spec('nostr.spec.js', 'rejects an empty username with a 400'),
      spec(
        'nostr.spec.js',
        'returns empty names with an open CORS header for unknown users',
      ),
      spec(
        'nostr.spec.js',
        'does not expose npubs for non-public (unconfirmed) members',
      ),
    ],
  },
  {
    id: 'public.legacy-invite-redirect',
    area: AREA.publicCore,
    status: STATUS.active,
    description: 'Legacy invite route redirects visitors to signup.',
    roles: ['visitor'],
    references: {
      clientRoutes: [],
      apiRoutes: [apiRoute('GET', '/invite', source.coreServer)],
    },
    requiredScenarios: ['/invite redirects to /signup.'],
    relatedSpecs: [],
  },
  {
    id: 'public.legacy-tribes-redirects',
    area: AREA.publicCore,
    status: STATUS.active,
    description: 'Legacy tribe URLs redirect to circles equivalents.',
    roles: ['visitor', 'member'],
    references: {
      clientRoutes: [],
      apiRoutes: [
        apiRoute('GET', '/tribes', source.coreServer),
        apiRoute('GET', '/tribes/:tribe', source.coreServer),
        apiRoute('GET', '/tribes/lgbt', source.coreServer),
        apiRoute('GET', '/tribes/vegans-vegetarians', source.coreServer),
        apiRoute('GET', '/faq/tribes', source.coreServer),
      ],
    },
    requiredScenarios: [
      'Legacy /tribes route redirects to /circles.',
      'Legacy tribe detail route redirects to /circles/:circle.',
      'Known renamed legacy tribes redirect to their new circle slugs.',
      'Legacy /faq/tribes redirects to /faq/circles.',
    ],
    relatedSpecs: [],
  },
  {
    id: 'public.contact-legacy',
    area: AREA.publicCore,
    status: STATUS.excluded,
    description: 'Deprecated /contact alias for the support page.',
    roles: ['visitor', 'member'],
    references: {
      clientRoutes: [clientRoute('contact', '/contact', source.supportClient)],
      apiRoutes: [],
    },
    exclusionReason:
      'Deprecated since 2016; support page is the maintained feature surface.',
    replacedBy: 'public.support-page',
    requiredScenarios: [],
    relatedSpecs: [
      spec('public-pages.spec.js', 'public marketing page /contact loads'),
    ],
  },
  {
    id: 'auth.signup',
    area: AREA.authAccount,
    status: STATUS.active,
    description:
      'Visitors can create an account through the signup UI and signup API.',
    roles: ['visitor'],
    references: {
      clientRoutes: [
        clientRoute('signup', '/signup?tribe', source.usersClient),
      ],
      apiRoutes: [apiRoute('POST', '/api/auth/signup', source.usersAuthServer)],
    },
    requiredScenarios: [
      'Signup form validates required fields.',
      'Signup succeeds for a unique user.',
      'Signup succeeds when the optional last name is empty.',
      'A member without a surname has a clean display name.',
      'Signup requires explicit adult confirmation.',
      'Signup can preload suggested circles from the tribe query parameter.',
    ],
    relatedSpecs: [
      spec('auth-smoke.spec.js', 'signup submits a unique user through the UI'),
      spec(
        'auth-smoke.spec.js',
        'signup succeeds without a surname and shows a clean profile name',
      ),
      spec(
        'auth-smoke.spec.js',
        'signup requires adult confirmation before creating an account',
      ),
    ],
  },
  {
    id: 'auth.signup-validation',
    area: AREA.authAccount,
    status: STATUS.active,
    description: 'Signup validation API reports username/email availability.',
    roles: ['visitor'],
    references: {
      clientRoutes: [
        clientRoute('signup', '/signup?tribe', source.usersClient),
      ],
      apiRoutes: [
        apiRoute('POST', '/api/auth/signup/validate', source.usersAuthServer),
      ],
    },
    requiredScenarios: [
      'Available username/email combination passes validation.',
      'Duplicate or invalid username/email shows a validation error.',
    ],
    relatedSpecs: [],
  },
  {
    id: 'auth.signin',
    area: AREA.authAccount,
    status: STATUS.active,
    description:
      'Existing members can sign in with username or email and reach the app.',
    roles: ['visitor'],
    references: {
      clientRoutes: [
        clientRoute('signin', '/signin?continue', source.usersClient),
      ],
      apiRoutes: [apiRoute('POST', '/api/auth/signin', source.usersAuthServer)],
    },
    requiredScenarios: [
      'Sign in page links to signup.',
      'Username sign in succeeds.',
      'Combined proof and second-factor responses do not establish an intermediate session.',
      'Password recovery keeps second-factor verification required.',
      'Elevated account activity requires a proof before sign-in succeeds.',
      'Email sign in succeeds.',
      'Continue query redirects to the original protected destination.',
    ],
    relatedSpecs: [
      spec(
        'public-pages.spec.js',
        'sign in and sign up pages link to each other',
      ),
      spec('auth-smoke.spec.js', 'signed out user can sign in with username'),
      spec(
        'integrated-account-access.spec.js',
        'combined account checks establish one session and sign out everywhere',
      ),
      spec(
        'integrated-account-access.spec.js',
        'password recovery leaves an MFA member signed out until a fresh second factor',
      ),
      spec(
        'signin-challenge.spec.js',
        'a member signs in through the browser after an account-wide challenge',
      ),
      spec('auth-smoke.spec.js', 'signed out user can sign in with email'),
    ],
  },
  {
    id: 'auth.invalid-credentials',
    area: AREA.authAccount,
    status: STATUS.active,
    description:
      'Invalid credentials show an error without signing the user in.',
    roles: ['visitor'],
    references: {
      clientRoutes: [
        clientRoute('signin', '/signin?continue', source.usersClient),
      ],
      apiRoutes: [apiRoute('POST', '/api/auth/signin', source.usersAuthServer)],
    },
    requiredScenarios: [
      'Invalid username/password response is surfaced to the user.',
      'User remains on the sign in page.',
    ],
    relatedSpecs: [
      spec(
        'public-pages.spec.js',
        'signing in with invalid credentials shows an error and stays on the sign in page',
      ),
    ],
  },
  {
    id: 'auth.protected-route-redirect',
    area: AREA.authAccount,
    status: STATUS.active,
    description: 'Visitors are redirected to sign in before protected routes.',
    roles: ['visitor'],
    references: {
      clientRoutes: [
        clientRoute('inbox', '/messages', source.messagesClient, {
          requiresAuth: true,
        }),
        clientRoute('search.map', '/search', source.searchClient, {
          requiresAuth: true,
        }),
      ],
      apiRoutes: [],
    },
    requiredScenarios: [
      'Visiting a protected member route while signed out redirects to /signin.',
    ],
    relatedSpecs: [
      spec(
        'public-pages.spec.js',
        'visiting an authenticated route while signed out redirects to sign in',
      ),
    ],
  },
  {
    id: 'auth.signout',
    area: AREA.authAccount,
    status: STATUS.active,
    description: 'Members can sign out and clear their authenticated session.',
    roles: ['member'],
    references: {
      clientRoutes: [
        clientRoute('navigation', '/navigation', source.pagesClient, {
          requiresAuth: true,
        }),
      ],
      apiRoutes: [
        apiRoute('POST', '/api/auth/signout', source.usersAuthServer),
      ],
    },
    requiredScenarios: [
      'Sign out endpoint clears the session.',
      'Browser lands on the homepage after sign out.',
    ],
    relatedSpecs: [spec('authenticated.spec.js', 'member can sign out')],
  },
  {
    id: 'auth.email-confirm',
    area: AREA.authAccount,
    status: STATUS.active,
    description: 'Members can confirm their email with a valid token.',
    roles: ['visitor', 'member'],
    references: {
      clientRoutes: [
        clientRoute(
          'confirm-email',
          '/confirm-email/:token?signup',
          source.usersClient,
        ),
      ],
      apiRoutes: [
        apiRoute(
          'GET',
          '/api/auth/confirm-email/:token',
          source.usersAuthServer,
        ),
        apiRoute(
          'POST',
          '/api/auth/confirm-email/:token',
          source.usersAuthServer,
        ),
      ],
    },
    requiredScenarios: [
      'Valid confirmation token can be validated.',
      'Confirming the token activates the member profile.',
      'Signup-specific confirmation messaging is shown when appropriate.',
    ],
    relatedSpecs: [],
  },
  {
    id: 'auth.email-confirm-invalid',
    area: AREA.authAccount,
    status: STATUS.active,
    description: 'Invalid or expired email confirmation links show guidance.',
    roles: ['visitor', 'member'],
    references: {
      clientRoutes: [
        clientRoute(
          'confirm-email-invalid',
          '/confirm-email-invalid',
          source.usersClient,
        ),
      ],
      apiRoutes: [
        apiRoute(
          'GET',
          '/api/auth/confirm-email/:token',
          source.usersAuthServer,
        ),
      ],
    },
    requiredScenarios: [
      'Invalid confirmation token routes to the invalid confirmation page.',
      'Invalid confirmation page offers a recovery path.',
    ],
    relatedSpecs: [],
  },
  {
    id: 'auth.suspended-member',
    area: AREA.authAccount,
    status: STATUS.active,
    description:
      'Suspended members are signed out and told their account is suspended.',
    roles: ['member'],
    references: {
      clientRoutes: [
        clientRoute('suspended', '/suspended', source.usersClient),
      ],
      apiRoutes: [apiRoute('GET', '/api/users/:username', source.usersServer)],
    },
    requiredScenarios: [
      'Suspended members opening a page are sent to the suspended page.',
      'Suspended members calling the API get a 403 with the suspension message.',
    ],
    relatedSpecs: [
      spec(
        'features/auth-account/suspended-member.spec.ts',
        'suspended members are signed out and shown the suspended page',
      ),
    ],
  },
  {
    id: 'auth.email-resend',
    area: AREA.authAccount,
    status: STATUS.active,
    description: 'Unconfirmed members can request a new confirmation email.',
    roles: ['unconfirmed-member'],
    references: {
      clientRoutes: [],
      apiRoutes: [
        apiRoute(
          'POST',
          '/api/auth/resend-confirmation',
          source.usersAuthServer,
        ),
      ],
    },
    requiredScenarios: [
      'Resend confirmation succeeds for an unconfirmed member.',
      'Resend confirmation handles already-confirmed or invalid accounts.',
    ],
    relatedSpecs: [],
  },
  {
    id: 'auth.password-forgot',
    area: AREA.authAccount,
    status: STATUS.active,
    description: 'Visitors can request a password reset.',
    roles: ['visitor'],
    references: {
      clientRoutes: [
        clientRoute(
          'forgot',
          '/password/forgot?userhandle=',
          source.usersClient,
        ),
      ],
      apiRoutes: [apiRoute('POST', '/api/auth/forgot', source.usersAuthServer)],
    },
    requiredScenarios: [
      'Forgot password page renders.',
      'Valid reset request sends a deterministic reset email/stub.',
      'Invalid or unknown account request does not leak account existence.',
      'Recovery transport failures show guidance without automatic retries.',
    ],
    relatedSpecs: [
      spec(
        'public-pages.spec.js',
        'forgot password page renders the recovery form',
      ),
    ],
  },
  {
    id: 'auth.password-reset',
    area: AREA.authAccount,
    status: STATUS.active,
    description: 'Visitors can reset their password with a valid token.',
    roles: ['visitor'],
    references: {
      clientRoutes: [
        clientRoute('reset', '/password/reset/:token', source.usersClient),
        clientRoute(
          'reset-success',
          '/password/reset/success',
          source.usersClient,
        ),
      ],
      apiRoutes: [
        apiRoute('GET', '/api/auth/reset/:token', source.usersAuthServer),
        apiRoute('POST', '/api/auth/reset/:token', source.usersAuthServer),
      ],
    },
    requiredScenarios: [
      'Valid reset token opens reset form.',
      'Password reset succeeds with matching valid passwords.',
      'Success page is shown after reset.',
      'Member can sign in with the new password.',
      'Reset transport failures show guidance without automatic retries.',
    ],
    relatedSpecs: [],
  },
  {
    id: 'auth.password-reset-invalid',
    area: AREA.authAccount,
    status: STATUS.active,
    description: 'Invalid password reset links show recovery guidance.',
    roles: ['visitor'],
    references: {
      clientRoutes: [
        clientRoute(
          'reset-invalid',
          '/password/reset/invalid',
          source.usersClient,
        ),
      ],
      apiRoutes: [
        apiRoute('GET', '/api/auth/reset/:token', source.usersAuthServer),
      ],
    },
    requiredScenarios: [
      'Invalid reset page explains that the link is no longer valid.',
      'Invalid reset page links back to password recovery.',
    ],
    relatedSpecs: [
      spec(
        'public-pages.spec.js',
        'invalid password reset page explains the link is no longer valid',
      ),
    ],
  },
  {
    id: 'account.password-change',
    area: AREA.authAccount,
    status: STATUS.active,
    description: 'Authenticated members can change their password.',
    roles: ['member'],
    references: {
      clientRoutes: [
        clientRoute(
          'profile-edit.account',
          '/profile/edit/account',
          source.usersClient,
          {
            requiresAuth: true,
          },
        ),
      ],
      apiRoutes: [apiRoute('POST', '/api/users/password', source.usersServer)],
    },
    requiredScenarios: [
      'Current password is required.',
      'Password change succeeds with valid current and new password.',
      'Validation errors are visible for invalid data.',
    ],
    relatedSpecs: [],
  },
  {
    id: 'account.staff-passkeys',
    area: AREA.authAccount,
    status: STATUS.active,
    description:
      'Administrators can use registered passkeys for second-factor sign-in and admin confirmation.',
    roles: ['admin'],
    references: {
      clientRoutes: [
        clientRoute(
          'profile-edit.account',
          '/profile/edit/account',
          source.usersClient,
          { requiresAuth: true },
        ),
      ],
      apiRoutes: [
        apiRoute(
          'GET',
          '/api/users/passkeys',
          'modules/users/server/routes/passkeys.server.routes.mjs',
        ),
        apiRoute(
          'POST',
          '/api/users/passkeys/register/options',
          'modules/users/server/routes/passkeys.server.routes.mjs',
        ),
        apiRoute(
          'POST',
          '/api/users/passkeys/register/verify',
          'modules/users/server/routes/passkeys.server.routes.mjs',
        ),
        apiRoute(
          'DELETE',
          '/api/users/passkeys/:id',
          'modules/users/server/routes/passkeys.server.routes.mjs',
        ),
        apiRoute(
          'POST',
          '/api/auth/passkeys/options',
          'modules/users/server/routes/passkeys.server.routes.mjs',
        ),
        apiRoute(
          'POST',
          '/api/auth/passkeys/verify',
          'modules/users/server/routes/passkeys.server.routes.mjs',
        ),
        apiRoute(
          'POST',
          '/api/admin/elevate/passkey/options',
          source.adminServer,
        ),
        apiRoute(
          'POST',
          '/api/admin/elevate/passkey/verify',
          source.adminServer,
        ),
      ],
    },
    requiredScenarios: [
      'A staff member can use a registered passkey after password sign-in.',
      'Recent MFA sign-in opens admin tools without another prompt.',
      'A registered passkey renews expired admin access.',
    ],
    relatedSpecs: [
      spec(
        'staff-passkeys.spec.js',
        'staff register, use and remove an optional device passkey',
      ),
      spec(
        'staff-passkeys.spec.js',
        'recent MFA sign-in opens admin tools without another prompt',
      ),
    ],
  },
  {
    id: 'account.mfa',
    area: AREA.authAccount,
    status: STATUS.active,
    description:
      'Administrators can enrol authenticator MFA, protect sign-in, and recover with single-use codes.',
    roles: ['member', 'visitor'],
    references: {
      clientRoutes: [
        clientRoute(
          'profile-edit.account',
          '/profile/edit/account',
          source.usersClient,
          { requiresAuth: true },
        ),
        clientRoute('signin', '/signin', source.usersClient),
      ],
      apiRoutes: [
        apiRoute('GET', '/api/users/mfa', source.usersServer),
        apiRoute('POST', '/api/users/mfa/enrol', source.usersServer),
        apiRoute('POST', '/api/users/mfa/enrol/verify', source.usersServer),
        apiRoute('POST', '/api/users/mfa/recovery-codes', source.usersServer),
        apiRoute('POST', '/api/users/mfa/disable', source.usersServer),
        apiRoute('POST', '/api/auth/mfa/verify', source.usersAuthServer),
      ],
    },
    requiredScenarios: [
      'Member confirms their password before enrolling an authenticator.',
      'Authenticator enrolment returns recovery codes only once.',
      'MFA-enabled sign-in requires a second factor before establishing a session.',
      'Profile API responses do not expose MFA secrets or recovery hashes.',
    ],
    relatedSpecs: [
      spec(
        'account-settings.spec.js',
        'administrators can enrol an authenticator and use it at sign-in',
      ),
    ],
  },
  {
    id: 'account.details-update',
    area: AREA.authAccount,
    status: STATUS.active,
    description: 'Authenticated members can update account details.',
    roles: ['member'],
    references: {
      clientRoutes: [
        clientRoute(
          'profile-edit.account',
          '/profile/edit/account',
          source.usersClient,
          {
            requiresAuth: true,
          },
        ),
      ],
      apiRoutes: [apiRoute('PUT', '/api/users', source.usersServer)],
    },
    requiredScenarios: [
      'Account edit page is reachable.',
      'Valid account details update persists.',
      'Invalid account details show validation errors.',
      'The community newsletter checkbox has space before its label.',
      'Username change rules are visible in account settings.',
    ],
    relatedSpecs: [
      spec('authenticated.spec.js', 'profile edit account page is reachable'),
      spec(
        'bootstrap-ui-regressions.spec.js',
        'place borders and account checkbox spacing survive Bootstrap 5',
      ),
    ],
  },
  {
    id: 'account.data-export',
    area: AREA.authAccount,
    status: STATUS.active,
    description:
      'Authenticated members can download their profile, circles, contacts, offers, written messages, and written experiences in one versioned, signed JSON file.',
    roles: ['member'],
    references: {
      clientRoutes: [
        clientRoute(
          'profile-edit.account',
          '/profile/edit/account',
          source.usersClient,
          {
            requiresAuth: true,
          },
        ),
      ],
      apiRoutes: [apiRoute('GET', '/api/users/export', source.usersServer)],
    },
    requiredScenarios: [
      'The combined export is an attachment with the documented filename.',
      'Account settings explains which data the download includes and leaves out.',
      'The export has format and version metadata plus profile, circles, contacts, hosting offer, message, and experience sections.',
      'Two exports of unchanged data attest the same content, because the request timestamp is not signed.',
      'The export carries a signature that verifies against the configured signing key.',
    ],
    relatedSpecs: [
      spec(
        'authenticated.spec.js',
        'member can download their combined data export',
      ),
    ],
  },
  {
    id: 'account.session-controls',
    area: AREA.authAccount,
    status: STATUS.active,
    description:
      'Members can inspect active sessions and revoke one session or all sessions after confirming their password.',
    roles: ['member'],
    references: {
      clientRoutes: [
        clientRoute(
          'profile-edit.account',
          '/profile/edit/account',
          source.usersClient,
          { requiresAuth: true },
        ),
      ],
      apiRoutes: [
        apiRoute('GET', '/api/auth/sessions', source.usersSessionsServer),
        apiRoute('DELETE', '/api/auth/sessions', source.usersSessionsServer),
        apiRoute(
          'DELETE',
          '/api/auth/sessions/:id',
          source.usersSessionsServer,
        ),
      ],
    },
    requiredScenarios: [
      'Members can identify the current session and see another active session.',
      'A member can revoke another session after confirming their password.',
      'A revoked session can no longer access authenticated APIs.',
    ],
    relatedSpecs: [
      spec(
        'account-settings.spec.js',
        'members can revoke another active session from account settings',
      ),
    ],
  },
  {
    id: 'account.activity',
    area: AREA.authAccount,
    status: STATUS.active,
    description:
      'Members can review a private, recent history of sign-ins and account changes.',
    roles: ['member'],
    references: {
      clientRoutes: [
        clientRoute(
          'profile-edit.account',
          '/profile/edit/account',
          source.usersClient,
          { requiresAuth: true },
        ),
      ],
      apiRoutes: [apiRoute('GET', '/api/users/activity', source.usersServer)],
    },
    requiredScenarios: [
      'Members can see a credential change in account activity.',
    ],
    relatedSpecs: [
      spec(
        'account-settings.spec.js',
        'members can review credential activity from account settings',
      ),
    ],
  },
  {
    id: 'account.profile-removal',
    area: AREA.authAccount,
    status: STATUS.active,
    description: 'Members can request, cancel and confirm profile removal.',
    roles: ['member'],
    references: {
      clientRoutes: [
        clientRoute('remove', '/remove/:token', source.usersClient, {
          requiresAuth: true,
        }),
      ],
      apiRoutes: [
        apiRoute('DELETE', '/api/users', source.usersServer),
        apiRoute('DELETE', '/api/users/remove/:token', source.usersServer),
        apiRoute('GET', '/api/users/removal/pending', source.usersServer),
        apiRoute('DELETE', '/api/users/removal/pending', source.usersServer),
      ],
    },
    requiredScenarios: [
      'Removal request sends a deterministic confirmation email/stub.',
      'Valid removal token removes the profile.',
      'Invalid removal token is rejected.',
      'Pending removal is visible after reloading Account settings.',
      'Cancellation invalidates the old removal link and allows a fresh request.',
    ],
    relatedSpecs: [],
  },
  {
    id: 'account.oauth-providers',
    area: AREA.authAccount,
    status: STATUS.active,
    description:
      'Members can disconnect legacy Facebook, GitHub, and Twitter provider data; new social OAuth connections are unavailable.',
    roles: ['member'],
    references: {
      clientRoutes: [
        clientRoute(
          'profile-edit.networks',
          '/profile/edit/networks',
          source.usersClient,
          {
            requiresAuth: true,
          },
        ),
      ],
      apiRoutes: [
        apiRoute('DELETE', '/api/users/accounts/:provider', source.usersServer),
      ],
    },
    requiredScenarios: [
      'Stored OAuth provider data can be disconnected.',
      'Social OAuth providers are not offered as new connections.',
      'Legacy social connections are shown below Save with delete controls.',
    ],
    relatedSpecs: [],
  },
  {
    id: 'account.push-registrations',
    area: AREA.authAccount,
    status: STATUS.active,
    description:
      'Push registration is retired; historical tokens can still be removed.',
    roles: ['member'],
    references: {
      clientRoutes: [],
      apiRoutes: [
        apiRoute('POST', '/api/users/push/registrations', source.usersServer),
        apiRoute(
          'DELETE',
          '/api/users/push/registrations/:token',
          source.usersServer,
        ),
      ],
    },
    requiredScenarios: [
      'New push registrations are rejected.',
      'Historical push registrations can still be removed.',
    ],
    relatedSpecs: [],
  },
  {
    id: 'profile.welcome-onboarding',
    area: AREA.profileOnboarding,
    status: STATUS.active,
    description:
      'Authenticated members can see the welcome/onboarding surface.',
    roles: ['member'],
    references: {
      clientRoutes: [
        clientRoute('welcome', '/welcome', source.usersClient, {
          requiresAuth: true,
        }),
      ],
      apiRoutes: [],
    },
    requiredScenarios: [
      'Welcome page loads for a newly authenticated member.',
      'Welcome/onboarding links guide the member to profile completion.',
    ],
    relatedSpecs: [],
  },
  {
    id: 'profile.signed-out-redirect',
    area: AREA.profileOnboarding,
    status: STATUS.active,
    description:
      'Visitors attempting to view member profiles are redirected to sign in.',
    roles: ['visitor'],
    references: {
      clientRoutes: [
        clientRoute('profile.about', '/profile/:username', source.usersClient, {
          requiresAuth: true,
        }),
      ],
      apiRoutes: [],
    },
    requiredScenarios: [
      'Signed-out profile access redirects to sign in.',
      'Redirect preserves enough context to continue after authentication when supported.',
    ],
    relatedSpecs: [
      spec(
        'seeded-content.spec.js',
        'viewing a host profile while signed out redirects to sign in',
      ),
    ],
  },
  {
    id: 'profile.signup-splash',
    area: AREA.profileOnboarding,
    status: STATUS.active,
    description:
      'Visitors can see the profile-signup splash page when that route is used.',
    roles: ['visitor'],
    references: {
      clientRoutes: [
        clientRoute('profile-signup', '/profile-signup', source.usersClient),
      ],
      apiRoutes: [],
    },
    requiredScenarios: [
      'Profile signup splash page loads for visitors.',
      'Splash page offers clear sign up and sign in actions.',
    ],
    relatedSpecs: [],
  },
  {
    id: 'profile.edit-about',
    area: AREA.profileOnboarding,
    status: STATUS.active,
    description: 'Members can edit profile basics/about content.',
    roles: ['member'],
    references: {
      clientRoutes: [
        clientRoute('profile-edit.about', '/profile/edit', source.usersClient, {
          requiresAuth: true,
        }),
      ],
      apiRoutes: [apiRoute('PUT', '/api/users', source.usersServer)],
    },
    requiredScenarios: [
      'About edit form is reachable.',
      'Valid profile changes persist and are visible on profile view.',
      'Validation errors are visible for invalid content.',
      'Deprecated languages cannot be added to a profile.',
      'Members can clear an existing surname.',
      'A cleared surname is saved and omitted from the display name.',
    ],
    relatedSpecs: [
      spec('authenticated.spec.js', 'profile edit "about" form is reachable'),
      spec(
        'authenticated.spec.js',
        'deprecated languages cannot be added to a profile',
      ),
      spec(
        'auth-smoke.spec.js',
        'member can clear their surname and keep a clean profile name',
      ),
    ],
  },
  {
    id: 'profile.edit-locations',
    area: AREA.profileOnboarding,
    status: STATUS.active,
    description: 'Members can edit location information used by maps/search.',
    roles: ['member'],
    references: {
      clientRoutes: [
        clientRoute(
          'profile-edit.locations',
          '/profile/edit/locations',
          source.usersClient,
          { requiresAuth: true },
        ),
      ],
      apiRoutes: [apiRoute('PUT', '/api/users', source.usersServer)],
    },
    requiredScenarios: [
      'Locations edit form is reachable.',
      'Geocoding/map interactions are stubbed deterministically.',
      'Valid location changes persist.',
    ],
    relatedSpecs: [
      spec('authenticated.spec.js', 'profile edit locations page is reachable'),
    ],
  },
  {
    id: 'profile.edit-photo',
    area: AREA.profileOnboarding,
    status: STATUS.active,
    description: 'Members can upload, crop, view, and fall back from avatars.',
    roles: ['member'],
    references: {
      clientRoutes: [
        clientRoute(
          'profile-edit.photo',
          '/profile/edit/photo',
          source.usersClient,
          {
            requiresAuth: true,
          },
        ),
      ],
      apiRoutes: [
        apiRoute('POST', '/api/users-avatar', source.usersServer),
        apiRoute('GET', '/api/users/:avatarUserId/avatar', source.usersServer),
      ],
    },
    requiredScenarios: [
      'Members without a photo can reach the photo editor from home.',
      'Members cannot select Gravatar through photo settings or the profile API.',
      'Existing Gravatar members retain their images until switching away permanently.',
      'Photo upload guidance shows the configured limit before selection.',
      'Oversized photo selections are rejected before upload.',
      'Valid upload succeeds through deterministic file processing.',
      'Photo upload controls show keyboard focus.',
      'Visible photo control opens the file chooser.',
      'Valid images upload when the browser omits their MIME type.',
      'Invalid upload shows an error.',
      'Avatar endpoint returns uploaded or fallback image.',
    ],
    relatedSpecs: [
      spec(
        'authenticated.spec.js',
        'a member without a photo can open the photo editor from home',
      ),
      spec('authenticated.spec.js', 'members cannot start using Gravatar'),
      spec(
        'authenticated.spec.js',
        'existing Gravatar members can switch away but cannot resume',
      ),
      spec(
        'authenticated.spec.js',
        'photo upload explains its limit before selection and rejects oversized files',
      ),
      spec('authenticated.spec.js', 'member can upload a valid profile photo'),
      spec(
        'authenticated.spec.js',
        'invalid profile photo upload shows an error',
      ),
      spec(
        'authenticated.spec.js',
        'avatar endpoint returns uploaded or fallback image',
      ),
    ],
  },
  {
    id: 'profile.edit-networks',
    area: AREA.profileOnboarding,
    status: STATUS.active,
    description:
      'Members can edit profile network links and publish their Trustroots Nostr address.',
    roles: ['member'],
    references: {
      clientRoutes: [
        clientRoute(
          'profile-edit.networks',
          '/profile/edit/networks',
          source.usersClient,
          { requiresAuth: true },
        ),
      ],
      apiRoutes: [
        apiRoute('PUT', '/api/users', source.usersServer),
        apiRoute('POST', '/api/users/nostr/challenge', source.usersServer),
      ],
    },
    requiredScenarios: [
      'Networks edit form is reachable.',
      'Invalid Nostr secret key is rejected.',
      'Valid npub is saved and shown on profile view.',
      'A linked Nostr address is published after retrying a rejected relay write.',
      'Members can prove ownership of a new key using a browser signer when saving the profile.',
      'Members can import a public key from a NIP-46 bunker.',
      'Members can pair with a signer through a generated Nostr Connect URI.',
      'Members can import a public key through a correlated NIP-55 callback.',
      'Members can prove ownership of a new key using a NIP-46 signer when saving the profile.',
      'Members can prove ownership of a new key using a NIP-55 signer when saving the profile.',
    ],
    relatedSpecs: [
      spec('authenticated.spec.js', 'profile edit networks page is reachable'),
      spec('member.spec.js', 'profile edit networks page is reachable'),
      spec(
        'nostr.spec.js',
        'shows a validation error when a secret key is entered',
      ),
      spec(
        'nostr.spec.js',
        'saves a valid npub and persists it across reloads',
      ),
      spec(
        'nostr.spec.js',
        'shows the saved Nostr address and public key on the profile',
      ),
      spec(
        'nostr.spec.js',
        'publishes a linked Trustroots address through the authenticated relay and retries a rejected write',
      ),
      spec(
        'nostr.spec.js',
        'imports and saves the public key returned by a NIP-46 bunker',
      ),
      spec(
        'nostr.spec.js',
        'completes generated Nostr Connect pairing through the local encrypted relay',
      ),
      spec(
        'nostr.spec.js',
        'imports a NIP-55 key and saves it with a signed profile challenge',
      ),
      spec(
        'nostr.spec.js',
        'rejects a mismatched NIP-07 signer before updating the profile',
      ),
      spec(
        'nostr.spec.js',
        'saves a new npub through a browser signer and rejects unsigned API changes',
      ),
    ],
  },
  {
    id: 'profile.view-about',
    area: AREA.profileOnboarding,
    status: STATUS.active,
    description:
      'Members can view their own and another member profile about tab.',
    roles: ['member'],
    references: {
      clientRoutes: [
        clientRoute('profile.about', '/profile/:username', source.usersClient, {
          requiresAuth: true,
        }),
      ],
      apiRoutes: [apiRoute('GET', '/api/users/:username', source.usersServer)],
    },
    requiredScenarios: [
      'Own profile about tab loads.',
      'Other member profile about tab loads.',
      'Profile API returns public profile data.',
    ],
    relatedSpecs: [
      spec('authenticated.spec.js', 'member can view their own profile'),
      spec('authenticated.spec.js', 'member can view a seeded host profile'),
      spec(
        'member.spec.js',
        'another host profile shows their about description',
      ),
      spec('member.spec.js', 'seeded host profile API returns profile data'),
    ],
  },
  {
    id: 'profile.view-overview',
    area: AREA.profileOnboarding,
    status: STATUS.active,
    description: 'Members can view profile overview/basics.',
    roles: ['member'],
    references: {
      clientRoutes: [
        clientRoute(
          'profile.overview',
          '/profile/:username/overview',
          source.usersClient,
          { requiresAuth: true },
        ),
      ],
      apiRoutes: [apiRoute('GET', '/api/users/:username', source.usersServer)],
    },
    requiredScenarios: [
      'Own overview tab loads.',
      'Other member overview tab loads.',
    ],
    relatedSpecs: [
      spec(
        'member.spec.js',
        'third seeded host profile is visible to signed-in members',
      ),
    ],
  },
  {
    id: 'profile.view-accommodation',
    area: AREA.profileOnboarding,
    status: STATUS.active,
    description: 'Members can view accommodation/hosting details on profiles.',
    roles: ['member'],
    references: {
      clientRoutes: [
        clientRoute(
          'profile.accommodation',
          '/profile/:username/accommodation',
          source.usersClient,
          { requiresAuth: true },
        ),
      ],
      apiRoutes: [apiRoute('GET', '/api/users/:username', source.usersServer)],
    },
    requiredScenarios: [
      'Accommodation tab loads for a host.',
      'Hosting details from seeded offer/profile are visible.',
    ],
    relatedSpecs: [
      spec(
        'member.spec.js',
        'another host accommodation page shows hosting details',
      ),
    ],
  },
  {
    id: 'profile.view-contacts',
    area: AREA.profileOnboarding,
    status: STATUS.active,
    description: 'Members can view contacts on profile tabs.',
    roles: ['member'],
    references: {
      clientRoutes: [
        clientRoute(
          'profile.contacts',
          '/profile/:username/contacts',
          source.usersClient,
          { requiresAuth: true },
        ),
      ],
      apiRoutes: [
        apiRoute('GET', '/api/contacts/:listUserId', source.contactsServer),
      ],
    },
    requiredScenarios: [
      'Own contacts tab can show empty state.',
      'Other member contacts tab can list contacts when present.',
    ],
    relatedSpecs: [
      spec('member.spec.js', 'own contacts page shows the empty state'),
    ],
  },
  {
    id: 'profile.view-circles',
    area: AREA.profileOnboarding,
    status: STATUS.active,
    description: 'Members can view joined circles on profile tabs.',
    roles: ['member'],
    references: {
      clientRoutes: [
        clientRoute(
          'profile.tribes',
          '/profile/:username/tribes',
          source.usersClient,
          {
            requiresAuth: true,
          },
        ),
      ],
      apiRoutes: [
        apiRoute('GET', '/api/users/memberships', source.usersServer),
      ],
    },
    requiredScenarios: [
      'Own profile lists joined circles.',
      'Profile circles tab lists joined circles.',
    ],
    relatedSpecs: [
      spec('member.spec.js', 'own profile lists joined circles'),
      spec('member.spec.js', 'profile tribes tab lists joined circles'),
    ],
  },
  {
    id: 'profile.visibility-hidden-users',
    area: AREA.profileOnboarding,
    status: STATUS.active,
    description:
      'Missing, suspended, shadowbanned, or otherwise hidden profiles are not exposed to regular members.',
    roles: ['member', 'shadowbanned-member'],
    references: {
      clientRoutes: [
        clientRoute('profile.about', '/profile/:username', source.usersClient, {
          requiresAuth: true,
        }),
      ],
      apiRoutes: [apiRoute('GET', '/api/users/:username', source.usersServer)],
    },
    requiredScenarios: [
      'Missing profile shows user-not-found UI.',
      'Shadowbanned profile is hidden in browser view.',
      'Shadowbanned profile is hidden through profile API.',
    ],
    relatedSpecs: [
      spec(
        'member.spec.js',
        'shadowbanned member profiles are hidden from other members',
      ),
      spec(
        'member.spec.js',
        'members cannot load a shadowbanned profile through the API',
      ),
    ],
  },
  {
    id: 'search.map',
    area: AREA.searchOffersCircles,
    status: STATUS.active,
    description:
      'Confirmed members can use map search with location, offer, and circle filters.',
    roles: ['confirmed-member'],
    references: {
      clientRoutes: [
        clientRoute(
          'search.map',
          '/search?location?offer?tribe',
          source.searchClient,
          {
            requiresAuth: true,
          },
        ),
      ],
      apiRoutes: [
        apiRoute('GET', '/api/offers', source.offersServer),
        apiRoute('GET', '/api/offers/:offerId', source.offersServer),
        apiRoute('GET', '/api/tribes/:tribe', source.tribesServer),
        apiRoute('GET', '/api/map-default-location', source.coreServer),
      ],
    },
    requiredScenarios: [
      'Search map loads for a signed-in member.',
      'Members can select their profile languages and refine the selection.',
      'Location bounding-box query returns seeded offers.',
      'Map search can show only eligible connections with visible offers.',
      'Offer deep-link query resolves the selected offer.',
      'Circle filter query resolves the selected circle.',
      'Search map renders with deterministic offline style.',
      'Offers awaiting a reply are grey and remain selectable.',
      'Route fixture offers populate the rendered map source.',
      'Mouse-wheel input zooms the rendered map in and out.',
      'Mouse-wheel input works after returning to Search.',
      'Mouse-wheel input works at low zoom.',
      'Page-based wheel events visibly zoom the rendered map.',
      'The place search input and clear button share a bottom border at desktop and mobile widths.',
      'Line-based wheel events zoom the rendered map.',
      'Later camera commands recenter the map after a place search.',
      'A browser without WebGL2 gets a Leaflet map with raster tiles.',
      'Empty map-offers fixture leaves the search map usable.',
      'Rendered map offer deep-link opens deterministic sidebar data.',
      'Trackpad pinch zoom preserves the centre selected by place search.',
      'Fresh search uses an approximate location while recent saved positions take precedence.',
      'Expired and legacy search positions yield to the approximate location.',
      'Failed or late approximate lookups leave member navigation intact.',
    ],
    relatedSpecs: [
      spec('authenticated.spec.js', 'search page loads for a signed in member'),
      spec(
        'bootstrap-ui-regressions.spec.js',
        'place borders and account checkbox spacing survive Bootstrap 5',
      ),
      spec('member.spec.js', 'map offers API returns seeded hosts in Europe'),
      spec(
        'offers-and-circles.spec.js',
        'map search filters by the languages on my profile',
      ),
      spec(
        'search-map-rendered.spec.js',
        'grey pins awaiting a reply still open the offer',
      ),
      spec(
        'search-map-rendered.spec.js',
        'search map renders with offline style and fixture offers',
      ),
      spec(
        'search-map-rendered.spec.js',
        'mouse wheel zooms the rendered search map in and out',
      ),
      spec(
        'search-map-rendered.spec.js',
        'search map recentres after selecting a city on mobile',
      ),
      spec(
        'search-map-rendered.spec.js',
        'search map falls back to Leaflet when only WebGL1 is available',
      ),
      spec(
        'search-map-rendered.spec.js',
        'search map stays usable when offers fixture is empty',
      ),
      spec(
        'search-map-rendered.spec.js',
        'offer deep-link uses fixture offer data in the sidebar',
      ),
      spec(
        'features/search-offers-circles/geoip-map-defaults.spec.ts',
        'fresh search viewport respects approximate location precedence',
      ),
      spec(
        'features/search-offers-circles/geoip-map-defaults.spec.ts',
        'recent search viewport respects approximate location precedence',
      ),
      spec(
        'features/search-offers-circles/geoip-map-defaults.spec.ts',
        'expired search viewport respects approximate location precedence',
      ),
      spec(
        'features/search-offers-circles/geoip-map-defaults.spec.ts',
        'legacy search viewport respects approximate location precedence',
      ),
      spec(
        'features/search-offers-circles/geoip-map-defaults.spec.ts',
        'failed approximate lookup leaves search usable',
      ),
      spec(
        'features/search-offers-circles/geoip-map-defaults.spec.ts',
        'late approximate lookup cannot undo a member zoom',
      ),
    ],
  },
  {
    id: 'search.members',
    area: AREA.searchOffersCircles,
    status: STATUS.active,
    description: 'Members can search other members by text.',
    roles: ['member'],
    references: {
      clientRoutes: [
        clientRoute('search-users', '/search/members', source.searchClient, {
          requiresAuth: true,
        }),
      ],
      apiRoutes: [apiRoute('GET', '/api/users', source.usersServer)],
    },
    requiredScenarios: [
      'Search members page loads.',
      'Map search links to a keyboard-accessible member search.',
      'Search matches public home locations and shows their context.',
      'Search returns seeded hosts.',
      'Member search can find eligible connections without offers.',
      'Member search returns anyone who shares a profile language.',
      'Search handles empty or no-result states.',
    ],
    relatedSpecs: [
      spec('authenticated.spec.js', 'search members page loads'),
      spec('authenticated.spec.js', 'search members page finds seeded hosts'),
      spec(
        'offers-and-circles.spec.js',
        'member search matches any of my profile languages',
      ),
    ],
  },
  {
    id: 'offers.host',
    area: AREA.searchOffersCircles,
    status: STATUS.active,
    description:
      'Confirmed members can create, edit, publish, and remove host offers.',
    roles: ['confirmed-member'],
    references: {
      clientRoutes: [
        clientRoute(
          'offer.host.edit',
          '/offer/host?status',
          source.offersClient,
          {
            requiresAuth: true,
          },
        ),
      ],
      apiRoutes: [
        apiRoute('GET', '/api/offers-by/:offerUserId', source.offersServer),
        apiRoute('POST', '/api/offers', source.offersServer),
        apiRoute('PUT', '/api/offers/:offerId', source.offersServer),
        apiRoute('DELETE', '/api/offers/:offerId', source.offersServer),
      ],
    },
    requiredScenarios: [
      'Host offer edit page loads.',
      'Member can create/update a host offer.',
      'Host offer visibility appears in profile/search.',
      'Host can limit search visibility to members sharing a circle.',
      'Member can remove or disable a host offer.',
    ],
    relatedSpecs: [
      spec(
        'member.spec.js',
        'host offer edit page loads for a confirmed member',
      ),
      spec(
        'offers-and-circles.spec.js',
        'hosts can limit search visibility to members in their circles',
      ),
    ],
  },
  {
    id: 'offers.meet-list',
    area: AREA.searchOffersCircles,
    status: STATUS.active,
    description: 'Members can list their meet offers and see empty state.',
    roles: ['member'],
    references: {
      clientRoutes: [
        clientRoute('offer.meet.list', '/offer/meet', source.offersClient, {
          requiresAuth: true,
        }),
      ],
      apiRoutes: [
        apiRoute('GET', '/api/offers-by/:offerUserId', source.offersServer),
      ],
    },
    requiredScenarios: [
      'Meet offers list page loads.',
      'Empty state is shown when member has no meet offers.',
      'Existing meet offers are listed with edit links.',
    ],
    relatedSpecs: [
      spec('member.spec.js', 'meet offers list page shows the empty state'),
    ],
  },
  {
    id: 'offers.meet-create-edit-delete',
    area: AREA.searchOffersCircles,
    status: STATUS.active,
    description: 'Members can add, edit, expire, and delete meet offers.',
    roles: ['member'],
    references: {
      clientRoutes: [
        clientRoute('offer.meet.add', '/offer/meet/add', source.offersClient, {
          requiresAuth: true,
        }),
        clientRoute(
          'offer.meet.edit',
          '/offer/meet/:offerId',
          source.offersClient,
          {
            requiresAuth: true,
          },
        ),
      ],
      apiRoutes: [
        apiRoute('POST', '/api/offers', source.offersServer),
        apiRoute('GET', '/api/offers/:offerId', source.offersServer),
        apiRoute('PUT', '/api/offers/:offerId', source.offersServer),
        apiRoute('DELETE', '/api/offers/:offerId', source.offersServer),
      ],
    },
    requiredScenarios: [
      'Meet offer add form loads.',
      'Valid meet offer can be created.',
      'Existing meet offer can be edited.',
      'Expired meet offer behavior is visible.',
      'Meet offer can be deleted.',
    ],
    relatedSpecs: [],
  },
  {
    id: 'offers.legacy-parent-redirect',
    area: AREA.searchOffersCircles,
    status: STATUS.active,
    description:
      'Abstract /offer parent route redirects to host offer editing.',
    roles: ['member'],
    references: {
      clientRoutes: [
        clientRoute('offer', '/offer', source.offersClient, {
          requiresAuth: true,
          redirectTo: '/offer/host',
        }),
      ],
      apiRoutes: [],
    },
    requiredScenarios: ['/offer redirects to /offer/host.'],
    relatedSpecs: [],
  },
  {
    id: 'circles.list',
    area: AREA.searchOffersCircles,
    status: STATUS.active,
    description: 'Visitors and members can browse public circles.',
    roles: ['visitor', 'member'],
    references: {
      clientRoutes: [
        clientRoute('circles.list', '/circles', source.tribesClient),
      ],
      apiRoutes: [apiRoute('GET', '/api/tribes', source.tribesServer)],
    },
    requiredScenarios: [
      'Circles list loads for visitors.',
      'Circles list loads for signed-in members.',
      'Tribes API returns seeded circles.',
    ],
    relatedSpecs: [
      spec('public-pages.spec.js', 'circles page lists seeded tribes'),
      spec(
        'authenticated.spec.js',
        'logged in member can browse circles while unconfirmed',
      ),
      spec('seeded-content.spec.js', 'tribes API returns seeded circles'),
    ],
  },
  {
    id: 'circles.detail',
    area: AREA.searchOffersCircles,
    status: STATUS.active,
    description: 'Visitors and members can view a circle detail page.',
    roles: ['visitor', 'member'],
    references: {
      clientRoutes: [
        clientRoute('circles.circle', '/circles/:circle', source.tribesClient),
      ],
      apiRoutes: [apiRoute('GET', '/api/tribes/:tribe', source.tribesServer)],
    },
    requiredScenarios: [
      'Seeded circle detail page loads.',
      'Unknown circle shows a user-facing error or not found state.',
    ],
    relatedSpecs: [
      spec(
        'seeded-content.spec.js',
        'circle detail page loads for a seeded tribe',
      ),
    ],
  },
  {
    id: 'circles.radio',
    area: AREA.searchOffersCircles,
    status: STATUS.active,
    description:
      'The Radio circle provides public playback, shared listener counts and member chat.',
    roles: ['visitor', 'member'],
    references: {
      clientRoutes: [
        clientRoute('circles.circle', '/circles/:circle', source.tribesClient),
      ],
    },
    requiredScenarios: [
      'Visitors can listen, save favourites and see shared listener counts.',
      'Chat and listener identities require login.',
      'A linked member can post with their Trustroots account.',
      'Playback survives relay failures and stops when leaving the circle.',
      'Playback and local favourites work without browser-extension calls or public relay writes.',
      'Local playback contributes to the listener count immediately.',
    ],
    relatedSpecs: [
      spec(
        'features/public-core/radio-circle.spec.ts',
        'visitors can play radio, save favourites and see a deduplicated count without social identities',
      ),
      spec(
        'features/public-core/radio-circle.spec.ts',
        'logged-in members can read and post in Radio without a Nostr key',
      ),
      spec(
        'features/public-core/radio-circle.spec.ts',
        'a linked member can chat, listen and save favourites without the extension',
      ),
      spec(
        'features/public-core/radio-circle.spec.ts',
        'radio remains playable when the shared room is unavailable and stops on navigation',
      ),
    ],
  },
  {
    id: 'circles.hackers-chat',
    area: AREA.searchOffersCircles,
    status: STATUS.active,
    description:
      'Hackers circle members can read and post in a dedicated chat.',
    roles: ['visitor', 'member'],
    references: {
      clientRoutes: [
        clientRoute('circles.circle', '/circles/:circle', source.tribesClient),
      ],
    },
    requiredScenarios: [
      'Visitors see a sign-in link, and signed-in accounts must join to read chat.',
      'Trustroots signs a linked member’s post on the Hackers topic.',
    ],
    relatedSpecs: [
      spec(
        'features/public-core/radio-circle.spec.ts',
        'Hackers chat requires sign-in and publishes separately from Radio',
      ),
    ],
  },
  {
    id: 'circles.member-only',
    area: AREA.searchOffersCircles,
    status: STATUS.active,
    description:
      'The Naturists circle is discoverable only by signed-in members.',
    roles: ['visitor', 'member'],
    references: {
      clientRoutes: [
        clientRoute('circles.circle', '/circles/:circle', source.tribesClient, {
          conditionalAuth: 'circle=naturists',
        }),
      ],
      apiRoutes: [
        apiRoute('GET', '/api/tribes', source.tribesServer),
        apiRoute('GET', '/api/tribes/:tribe', source.tribesServer),
      ],
    },
    requiredScenarios: [
      'Visitor cannot discover or open the Naturists circle.',
      'Signed-in member can discover and open the Naturists circle.',
    ],
    relatedSpecs: [
      spec('seeded-content.spec.js', 'Naturists circle requires sign-in'),
      spec(
        'offers-and-circles.spec.js',
        'signed-in members can open the Naturists circle',
      ),
    ],
  },
  {
    id: 'circles.join-leave',
    area: AREA.searchOffersCircles,
    status: STATUS.active,
    description: 'Members can join and leave circles.',
    roles: ['member'],
    references: {
      clientRoutes: [
        clientRoute('circles.list', '/circles', source.tribesClient),
        clientRoute('circles.circle', '/circles/:circle', source.tribesClient),
      ],
      apiRoutes: [
        apiRoute('GET', '/api/users/memberships', source.usersServer),
        apiRoute('POST', '/api/users/memberships/:tribeId', source.usersServer),
        apiRoute(
          'DELETE',
          '/api/users/memberships/:tribeId',
          source.usersServer,
        ),
      ],
    },
    requiredScenarios: [
      'Member can join an additional circle.',
      'Member can leave a joined circle.',
      'Membership updates are reflected on profile and circle list.',
    ],
    relatedSpecs: [
      spec(
        'member.spec.js',
        'member can join an additional circle from the circles page',
      ),
    ],
  },
  {
    id: 'circles.signup-suggestions',
    area: AREA.searchOffersCircles,
    status: STATUS.active,
    description: 'Signup can suggest circles using the tribe query parameter.',
    roles: ['visitor'],
    references: {
      clientRoutes: [
        clientRoute('signup', '/signup?tribe', source.usersClient),
      ],
      apiRoutes: [
        apiRoute('GET', '/api/tribes', source.tribesServer),
        apiRoute('GET', '/api/tribes/:tribe', source.tribesServer),
      ],
    },
    requiredScenarios: [
      'Signup with tribe query preloads the suggested circle.',
      'Invalid tribe query falls back gracefully.',
    ],
    relatedSpecs: [],
  },
  {
    id: 'contacts.add',
    area: AREA.relationshipsSafety,
    status: STATUS.active,
    description: 'Members can add another member as a contact.',
    roles: ['member'],
    references: {
      clientRoutes: [
        clientRoute(
          'contactAdd',
          '/contact-add/:userId',
          source.contactsClient,
          {
            requiresAuth: true,
          },
        ),
      ],
      apiRoutes: [
        apiRoute('POST', '/api/contact', source.contactsServer),
        apiRoute(
          'GET',
          '/api/contact-by/:contactUserId',
          source.contactsServer,
        ),
        apiRoute('GET', '/api/users/mini/:userId', source.usersServer),
      ],
    },
    requiredScenarios: [
      'Add contact page loads for an eligible member.',
      'Adding a new contact creates a pending relationship.',
      'Already-added contact state is handled.',
    ],
    relatedSpecs: [],
  },
  {
    id: 'contacts.confirm',
    area: AREA.relationshipsSafety,
    status: STATUS.active,
    description: 'Members can confirm a pending contact request.',
    roles: ['member'],
    references: {
      clientRoutes: [
        clientRoute(
          'contactConfirm',
          '/contact-confirm/:contactId',
          source.contactsClient,
          { requiresAuth: true },
        ),
      ],
      apiRoutes: [
        apiRoute('GET', '/api/contact/:contactId', source.contactsServer),
        apiRoute('PUT', '/api/contact/:contactId', source.contactsServer),
      ],
    },
    requiredScenarios: [
      'Confirm contact page loads for a pending contact.',
      'Confirming the contact makes the relationship mutual/confirmed.',
      'Invalid or unauthorized contact confirmation is denied.',
    ],
    relatedSpecs: [],
  },
  {
    id: 'contacts.remove',
    area: AREA.relationshipsSafety,
    status: STATUS.active,
    description: 'Members can remove contacts.',
    roles: ['member'],
    references: {
      clientRoutes: [
        clientRoute(
          'profile.contacts',
          '/profile/:username/contacts',
          source.usersClient,
          {
            requiresAuth: true,
          },
        ),
      ],
      apiRoutes: [
        apiRoute('DELETE', '/api/contact/:contactId', source.contactsServer),
      ],
    },
    requiredScenarios: [
      'Confirmed contact can be removed.',
      'Removed contact no longer appears in contact lists.',
    ],
    relatedSpecs: [],
  },
  {
    id: 'contacts.lists-and-common',
    area: AREA.relationshipsSafety,
    status: STATUS.active,
    description: 'Members can view contact lists and common contacts.',
    roles: ['member'],
    references: {
      clientRoutes: [
        clientRoute(
          'profile.contacts',
          '/profile/:username/contacts',
          source.usersClient,
          {
            requiresAuth: true,
          },
        ),
      ],
      apiRoutes: [
        apiRoute('GET', '/api/contacts/:listUserId', source.contactsServer),
        apiRoute(
          'GET',
          '/api/contacts/:listUserId/common',
          source.contactsServer,
        ),
      ],
    },
    requiredScenarios: [
      'Contact list empty state is visible.',
      'Contact list shows confirmed contacts.',
      'Common contacts endpoint filters to shared contacts.',
    ],
    relatedSpecs: [
      spec('member.spec.js', 'own contacts page shows the empty state'),
    ],
  },
  {
    id: 'safety.block-users',
    area: AREA.relationshipsSafety,
    status: STATUS.active,
    description: 'Members can list, block, and unblock other users.',
    roles: ['member'],
    references: {
      clientRoutes: [
        clientRoute('profile.about', '/profile/:username', source.usersClient, {
          requiresAuth: true,
        }),
      ],
      apiRoutes: [
        apiRoute('GET', '/api/blocked-users', source.usersBlockServer),
        apiRoute(
          'PUT',
          '/api/blocked-users/:username',
          source.usersBlockServer,
        ),
        apiRoute(
          'DELETE',
          '/api/blocked-users/:username',
          source.usersBlockServer,
        ),
      ],
    },
    requiredScenarios: [
      'Blocked users list loads.',
      'Member can block another user from profile/safety UI.',
      'Member can unblock a blocked user.',
    ],
    relatedSpecs: [],
  },
  {
    id: 'safety.block-effects',
    area: AREA.relationshipsSafety,
    status: STATUS.active,
    description:
      'Blocking changes profile, messaging, and contact actions as users expect.',
    roles: ['member'],
    references: {
      clientRoutes: [
        clientRoute('profile.about', '/profile/:username', source.usersClient, {
          requiresAuth: true,
        }),
        clientRoute(
          'messageThread',
          '/messages/:username',
          source.messagesClient,
          {
            requiresAuth: true,
          },
        ),
      ],
      apiRoutes: [
        apiRoute(
          'PUT',
          '/api/blocked-users/:username',
          source.usersBlockServer,
        ),
        apiRoute('POST', '/api/messages', source.messagesServer),
        apiRoute('POST', '/api/contact', source.contactsServer),
      ],
    },
    requiredScenarios: [
      'Blocked profile actions are hidden or disabled.',
      'Blocked users cannot start or continue conversations where prohibited.',
      'Blocked members receive default avatars while blockers can still unblock.',
    ],
    relatedSpecs: [],
  },
  {
    id: 'safety.shadowban-hiding',
    area: AREA.relationshipsSafety,
    status: STATUS.active,
    description:
      'Shadowbanned members are hidden from public/member-facing profile, search, and message surfaces.',
    roles: ['member', 'shadowbanned-member', 'admin'],
    references: {
      clientRoutes: [
        clientRoute('profile.about', '/profile/:username', source.usersClient, {
          requiresAuth: true,
        }),
        clientRoute('inbox', '/messages', source.messagesClient, {
          requiresAuth: true,
        }),
      ],
      apiRoutes: [
        apiRoute('GET', '/api/users/:username', source.usersServer),
        apiRoute('GET', '/api/messages', source.messagesServer),
        apiRoute('GET', '/api/messages/:messageUserId', source.messagesServer),
      ],
    },
    requiredScenarios: [
      'Shadowbanned profile is hidden from members.',
      'Shadow-hidden messages are not visible to regular recipients.',
      'Admin tools can still inspect shadow-hidden content.',
      'Shadowbanned viewers cannot see external profile links or contact details.',
      'Shadowbanned viewers cannot see contact details in other members offers.',
    ],
    relatedSpecs: [
      spec(
        'member.spec.js',
        'shadowbanned member profiles are hidden from other members',
      ),
      spec('messages.spec.js', 'inbox does not list the shadowbanned sender'),
      spec(
        'messages-api.spec.js',
        'member thread API hides shadow-hidden messages from the recipient',
      ),
      spec(
        'admin-inspection.spec.js',
        'admin messages tool shows shadow-hidden messages between members',
      ),
    ],
  },
  {
    id: 'messages.inbox',
    area: AREA.messages,
    status: STATUS.active,
    description: 'Members can open the inbox and see conversations.',
    roles: ['member'],
    references: {
      clientRoutes: [
        clientRoute('inbox', '/messages', source.messagesClient, {
          requiresAuth: true,
        }),
      ],
      apiRoutes: [apiRoute('GET', '/api/messages', source.messagesServer)],
    },
    requiredScenarios: [
      'Inbox lists seeded conversation.',
      'Inbox empty state is visible when there are no conversations.',
      'Inbox excludes shadow-hidden conversations.',
      'Unread conversations beyond the first page can be opened.',
      'Conversation text filter finds older names and previews.',
    ],
    relatedSpecs: [
      spec(
        'messages.spec.js',
        'inbox lists the seeded conversation with Portland Host',
      ),
      spec(
        'messages-api.spec.js',
        'inbox API returns sanitized thread excerpts',
      ),
      spec('messages.spec.js', 'inbox does not list the shadowbanned sender'),
      spec(
        'messages.spec.js',
        'older unread conversations can be filtered and opened',
      ),
    ],
  },
  {
    id: 'messages.thread-open',
    area: AREA.messages,
    status: STATUS.active,
    description: 'Members can open existing conversation threads.',
    roles: ['member'],
    references: {
      clientRoutes: [
        clientRoute(
          'messageThread',
          '/messages/:username?userId',
          source.messagesClient,
          {
            requiresAuth: true,
          },
        ),
      ],
      apiRoutes: [
        apiRoute('GET', '/api/messages/:messageUserId', source.messagesServer),
      ],
    },
    requiredScenarios: [
      'Thread view opens from inbox.',
      'Thread view shows seeded replies.',
      'Both participants can read and report after a block without resuming contact.',
      'Thread can be opened by username or userId route/query.',
      'The conversation summary shows the other member’s living location.',
      'The conversation summary displays the other member’s approximate offer map.',
    ],
    relatedSpecs: [
      spec('messages.spec.js', 'thread view shows the seeded reply'),
      spec('member.spec.js', 'inbox thread opens the conversation view'),
    ],
  },
  {
    id: 'messages.new-conversation',
    area: AREA.messages,
    status: STATUS.active,
    description:
      'Members can start a new conversation from profile/message actions.',
    roles: ['member'],
    references: {
      clientRoutes: [
        clientRoute(
          'messageThread',
          '/messages/:username?userId',
          source.messagesClient,
          {
            requiresAuth: true,
          },
        ),
        clientRoute('profile.about', '/profile/:username', source.usersClient, {
          requiresAuth: true,
        }),
      ],
      apiRoutes: [
        apiRoute('POST', '/api/messages', source.messagesServer),
        apiRoute('GET', '/api/messages-hosting', source.messagesServer),
      ],
    },
    requiredScenarios: [
      'Profile action links to a new message thread.',
      'New thread empty state is visible.',
      'New thread empty state links to safety guidance.',
      'Sending an opening message creates the conversation.',
      'Opted-in hosts require acknowledgement for a first hosting message, even after ordinary messages.',
    ],
    relatedSpecs: [
      spec(
        'member.spec.js',
        'profile actions link to messaging and experiences',
      ),
      spec(
        'member.spec.js',
        'new message thread shows the empty conversation state',
      ),
    ],
  },
  {
    id: 'messages.reply-send',
    area: AREA.messages,
    status: STATUS.active,
    description: 'Members can reply in existing threads.',
    roles: ['member'],
    references: {
      clientRoutes: [
        clientRoute(
          'messageThread',
          '/messages/:username?userId',
          source.messagesClient,
          {
            requiresAuth: true,
          },
        ),
      ],
      apiRoutes: [apiRoute('POST', '/api/messages', source.messagesServer)],
    },
    requiredScenarios: [
      'Reply composer is visible in an existing thread.',
      'Sending a reply appends it to the thread.',
      'Validation prevents empty or forbidden replies.',
    ],
    relatedSpecs: [
      spec(
        'messages-api.spec.js',
        'message send API rejects invalid recipients',
      ),
    ],
  },
  {
    id: 'messages.draft-preview',
    area: AREA.messages,
    status: STATUS.active,
    description: 'Members can preview formatted drafts before sending.',
    roles: ['confirmed-member'],
    references: {
      apiRoutes: [
        apiRoute('POST', '/api/messages-preview', source.messagesServer),
      ],
    },
    requiredScenarios: [
      'Members can preview and edit a formatted draft without sending it.',
      'Sending from preview sends the original draft and returns to editing.',
      'Preview follows message link rules on desktop and mobile.',
      'Typed and pasted lines keep their spacing through Preview, Send and reload.',
    ],
    relatedSpecs: [
      spec(
        'message-actions.spec.js',
        'desktop members can preview, edit and send a formatted draft',
      ),
      spec(
        'message-actions.spec.js',
        'mobile members can preview, edit and send a formatted draft',
      ),
      spec(
        'message-line-breaks.spec.js',
        'line breaks survive draft, preview, send and reload',
      ),
    ],
  },
  {
    id: 'messages.reply-statistics',
    area: AREA.messages,
    status: STATUS.active,
    description:
      'Profile reply statistics use eligible member conversations and a minimum sample.',
    roles: ['confirmed-member'],
    references: {
      apiRoutes: [apiRoute('GET', '/api/users/:username', source.usersServer)],
    },
    requiredScenarios: [
      'Profile reply statistics exclude current greeters and require three eligible conversations.',
    ],
    relatedSpecs: [
      spec(
        'reply-statistics.spec.js',
        'reply statistics exclude current greeter conversations before the minimum sample',
      ),
    ],
  },
  {
    id: 'messages.reply-focus',
    area: AREA.messages,
    status: STATUS.active,
    description:
      'The desktop reply editor stays ready for consecutive replies.',
    roles: ['member'],
    references: {
      clientRoutes: [
        clientRoute(
          'messageThread',
          '/messages/:username?userId',
          source.messagesClient,
          { requiresAuth: true },
        ),
      ],
    },
    requiredScenarios: [
      'The desktop reply editor receives focus when a conversation opens.',
      'The recreated reply editor receives focus after sending.',
    ],
    relatedSpecs: [],
  },
  {
    id: 'messages.read-count-sync',
    area: AREA.messages,
    status: STATUS.active,
    description: 'Unread counts, mark-read, and message sync stay consistent.',
    roles: ['member'],
    references: {
      clientRoutes: [
        clientRoute('inbox', '/messages', source.messagesClient, {
          requiresAuth: true,
        }),
        clientRoute(
          'messageThread',
          '/messages/:username?userId',
          source.messagesClient,
          {
            requiresAuth: true,
          },
        ),
      ],
      apiRoutes: [
        apiRoute('POST', '/api/messages-read', source.messagesServer),
        apiRoute('GET', '/api/messages-count', source.messagesServer),
        apiRoute('GET', '/api/messages-sync', source.messagesServer),
      ],
    },
    requiredScenarios: [
      'Unread count changes after opening or marking a thread read.',
      'Message sync endpoint returns deterministic updates.',
      'Sync handles no-new-message state.',
    ],
    relatedSpecs: [
      spec(
        'messages-api.spec.js',
        'message status APIs expose unread and sync payloads',
      ),
      spec(
        'messages-api.spec.js',
        'message read and sync APIs validate request payloads',
      ),
    ],
  },
  {
    id: 'messages.unconfirmed-restrictions',
    area: AREA.messages,
    status: STATUS.active,
    description:
      'Unconfirmed members see activation restrictions for messaging.',
    roles: ['unconfirmed-member'],
    references: {
      clientRoutes: [
        clientRoute('inbox', '/messages', source.messagesClient, {
          requiresAuth: true,
        }),
      ],
      apiRoutes: [apiRoute('GET', '/api/messages', source.messagesServer)],
    },
    requiredScenarios: [
      'Unconfirmed member opening inbox is prompted to activate profile.',
      'Restricted message actions are unavailable until confirmation.',
    ],
    relatedSpecs: [
      spec(
        'authenticated.spec.js',
        'inbox prompts an unconfirmed member to activate their profile',
      ),
    ],
  },
  {
    id: 'experiences.change-requests',
    area: AREA.experiencesReferences,
    status: STATUS.active,
    description:
      'Support-issued links let members request Experience edits or removal for admin review.',
    roles: ['member', 'admin'],
    references: {
      clientRoutes: [
        clientRoute(
          'experience.change',
          '/experiences/:id/change',
          source.coreClient,
          { requiresAuth: true },
        ),
        clientRoute(
          'admin.experience-changes',
          '/admin/experience-changes',
          source.adminClient,
          { requiresAuth: true, requiresRole: 'admin' },
        ),
      ],
      apiRoutes: [
        apiRoute(
          'GET',
          '/api/experiences/:id/change-access',
          source.experiencesServer,
        ),
        apiRoute(
          'GET',
          '/api/experiences/:id/change-requests/mine',
          source.experiencesServer,
        ),
        apiRoute(
          'POST',
          '/api/experiences/:id/change-requests',
          source.experiencesServer,
        ),
        apiRoute('GET', '/api/admin/experiences', source.adminServer),
        apiRoute(
          'POST',
          '/api/admin/experiences/:id/change-links',
          source.adminServer,
        ),
        apiRoute(
          'GET',
          '/api/admin/experience-change-requests',
          source.adminServer,
        ),
        apiRoute(
          'POST',
          '/api/admin/experience-change-requests/:id/decision',
          source.adminServer,
        ),
      ],
    },
    requiredScenarios: [
      'Admin generates a scoped support link.',
      'Author proposes an edit that stays pending until approval.',
      'Approved edit appears on the profile.',
      'Approved edit remains in admin search.',
      'Approved edit stays on the review page with profile links.',
      'Approved removal hides the Experience.',
      'Approved removal leaves the reciprocal Experience.',
      'Support member cannot change an Experience on their own profile.',
    ],
    relatedSpecs: [
      spec(
        'experience-changes.spec.js',
        'support link lets an author request an edit and removal for admin review',
      ),
    ],
  },
  {
    id: 'experiences.profile-list',
    area: AREA.experiencesReferences,
    status: STATUS.active,
    description: 'Members can view public experiences on profile tabs.',
    roles: ['member'],
    references: {
      clientRoutes: [
        clientRoute(
          'profile.experiences.list',
          '/profile/:username/experiences',
          source.usersClient,
          { requiresAuth: true, featureFlag: 'referencesEnabled' },
        ),
      ],
      apiRoutes: [
        apiRoute('GET', '/api/experiences', source.experiencesServer, {
          featureFlag: 'reference',
        }),
      ],
    },
    requiredScenarios: [
      'Profile experiences tab is reachable.',
      'Seeded public experience is displayed.',
      'Experiences API returns public experiences for a member.',
    ],
    relatedSpecs: [
      spec(
        'member.spec.js',
        'profile experiences tab is reachable from another member profile',
      ),
      spec(
        'experiences.spec.js',
        'profile experiences tab shows the seeded public experience',
      ),
      spec(
        'experiences.spec.js',
        'experiences API returns the seeded public experience',
      ),
    ],
  },
  {
    id: 'experiences.create',
    area: AREA.experiencesReferences,
    status: STATUS.active,
    description: 'Members can create experiences for other members.',
    roles: ['member'],
    references: {
      clientRoutes: [
        clientRoute(
          'profile.experiences.new',
          '/profile/:username/experiences/new',
          source.usersClient,
          { requiresAuth: true, featureFlag: 'referencesEnabled' },
        ),
      ],
      apiRoutes: [
        apiRoute('POST', '/api/experiences', source.experiencesServer, {
          featureFlag: 'reference',
        }),
      ],
    },
    requiredScenarios: [
      'Experience form opens from profile actions.',
      'Valid public experience can be submitted.',
      'Valid private experience can be submitted when supported.',
      'Validation errors are shown for invalid submissions.',
    ],
    relatedSpecs: [
      spec(
        'member.spec.js',
        'profile actions link to messaging and experiences',
      ),
    ],
  },
  {
    id: 'experiences.duplicate-prevention',
    area: AREA.experiencesReferences,
    status: STATUS.active,
    description:
      'Members cannot create duplicate experiences for the same member.',
    roles: ['member'],
    references: {
      clientRoutes: [
        clientRoute(
          'profile.experiences.new',
          '/profile/:username/experiences/new',
          source.usersClient,
          { requiresAuth: true, featureFlag: 'referencesEnabled' },
        ),
      ],
      apiRoutes: [
        apiRoute('GET', '/api/my-experience', source.experiencesServer, {
          featureFlag: 'reference',
        }),
      ],
    },
    requiredScenarios: [
      'Existing experience is detected.',
      'Duplicate create form shows the already-shared state.',
    ],
    relatedSpecs: [
      spec(
        'member.spec.js',
        'experience form shows duplicate when already shared',
      ),
    ],
  },
  {
    id: 'experiences.counts-and-details',
    area: AREA.experiencesReferences,
    status: STATUS.active,
    description: 'Experience count and detail APIs support profile summaries.',
    roles: ['member'],
    references: {
      clientRoutes: [
        clientRoute(
          'profile.experiences.list',
          '/profile/:username/experiences',
          source.usersClient,
          { requiresAuth: true, featureFlag: 'referencesEnabled' },
        ),
      ],
      apiRoutes: [
        apiRoute('GET', '/api/experiences/count', source.experiencesServer, {
          featureFlag: 'reference',
        }),
        apiRoute(
          'GET',
          '/api/experiences/:experienceId',
          source.experiencesServer,
          { featureFlag: 'reference' },
        ),
      ],
    },
    requiredScenarios: [
      'Experience counts match seeded public/private visibility.',
      'Experience detail API returns an authorized experience.',
      'Unauthorized or hidden experience detail is denied.',
    ],
    relatedSpecs: [],
  },
  {
    id: 'references.thread-create-read',
    area: AREA.experiencesReferences,
    status: STATUS.active,
    description:
      'Legacy reference thread APIs can create and read supported threads.',
    roles: ['member'],
    references: {
      clientRoutes: [],
      apiRoutes: [
        apiRoute(
          'GET',
          '/api/references-thread/:referenceThreadUserToId',
          source.referencesThreadServer,
        ),
        apiRoute(
          'POST',
          '/api/references-thread',
          source.referencesThreadServer,
        ),
      ],
    },
    requiredScenarios: [
      'Supported reference thread can be created.',
      'Supported reference thread can be read by an authorized member.',
      'Unauthorized reference thread access is denied.',
    ],
    relatedSpecs: [],
  },
  {
    id: 'experiences.disabled-state',
    area: AREA.experiencesReferences,
    status: STATUS.active,
    description:
      'Experience UI handles the references feature flag being disabled.',
    roles: ['member'],
    references: {
      clientRoutes: [
        clientRoute(
          'profile.experiences.list',
          '/profile/:username/experiences',
          source.usersClient,
          { requiresAuth: true, featureFlag: 'referencesEnabled' },
        ),
        clientRoute(
          'profile.experiences.new',
          '/profile/:username/experiences/new',
          source.usersClient,
          { requiresAuth: true, featureFlag: 'referencesEnabled' },
        ),
      ],
      apiRoutes: [],
    },
    requiredScenarios: [
      'Experiences tab hides or degrades safely when references are disabled.',
      'Create experience entry point is unavailable when references are disabled.',
    ],
    relatedSpecs: [],
  },
  {
    id: 'admin.dashboard',
    area: AREA.adminModeration,
    status: STATUS.active,
    description:
      'Administrators and support team members can load the admin dashboard.',
    roles: ['admin', 'support-team', 'member'],
    references: {
      clientRoutes: [
        clientRoute('admin', '/admin', source.adminClient, {
          requiresAuth: true,
          requiresRole: ['admin', 'support-team'],
        }),
      ],
      apiRoutes: [],
    },
    requiredScenarios: [
      'Admin dashboard loads for admin.',
      'Support team can open the dashboard and read all three activity panes.',
      'Dashboard search shows all matching members.',
      'The historical spam cleanup page and API are unavailable.',
      'Regular member is denied access to admin tools.',
      'Guest direct loads of React-owned admin pages redirect to sign in.',
      'Authenticated non-admin direct loads of React-owned admin pages redirect away.',
      'Dashboard shows ten most recent negative thread votes.',
      'Dashboard shows ten most recent negative experiences.',
      'Dashboard previews negative-experience feedback.',
    ],
    relatedSpecs: [
      spec(
        'admin-search.spec.js',
        'dashboard search includes suspended matches without a spam filter',
      ),
      spec(
        'admin-pages.spec.js',
        'retired historical spam cleanup is unavailable',
      ),
      spec(
        'admin-pages.spec.js',
        'admin dashboard welcomes the signed in admin',
      ),
      spec(
        'admin-pages.spec.js',
        'admin dashboard previews negative experience feedback',
      ),
      spec('admin-pages.spec.js', 'support team can view dashboard activity'),
      spec(
        'authenticated.spec.js',
        'regular members are turned away from admin tools',
      ),
    ],
  },
  {
    id: 'admin.nostr',
    area: AREA.adminModeration,
    status: STATUS.active,
    description:
      'Administrators publish and curate Nostr notes for the homepage.',
    roles: ['admin', 'visitor', 'member'],
    references: {
      clientRoutes: [
        clientRoute('admin.nostr', '/admin/nostr', source.adminClient, {
          requiresAuth: true,
        }),
      ],
      apiRoutes: [
        apiRoute(
          'GET',
          '/api/nostr/featured-notes',
          'modules/core/server/routes/core.server.routes.mts',
        ),
        apiRoute('POST', '/api/admin/nostr/featured-notes', source.adminServer),
        apiRoute('GET', '/api/admin/nostr/chat-activity', source.adminServer),
        apiRoute('GET', '/api/admin/nostr/service-profile', source.adminServer),
        apiRoute(
          'POST',
          '/api/admin/nostr/service-profile',
          source.adminServer,
        ),
        apiRoute(
          'PUT',
          '/api/admin/nostr/featured-notes/:id',
          source.adminServer,
        ),
        apiRoute(
          'DELETE',
          '/api/admin/nostr/featured-notes/:id',
          source.adminServer,
        ),
        apiRoute(
          'POST',
          '/api/admin/nostr/featured-notes/:id/deletion',
          source.adminServer,
        ),
      ],
    },
    requiredScenarios: [
      'Administrators can feature and remove a published note on the homepage.',
      'Visitors can read featured notes and regular members cannot change them.',
      'An author-signed Nostr deletion request removes the note and prevents re-featuring.',
      'Administrators can publish a public note with a NIP-07 signer and feature it on the homepage.',
      'Administrators can insert a link and revise a published note at the same Nostr address.',
      'Administrators can publish the Trustroots service profile.',
      'Administrators can verify and refresh the Nostr service identity.',
      'Administrators can check activity in circle and volunteer chats.',
    ],
    relatedSpecs: [
      spec(
        'features/admin-moderation/admin-nostr.spec.ts',
        'administrators can feature and remove a published Nostr note',
      ),
      spec(
        'features/admin-moderation/admin-nostr.spec.ts',
        'administrators can publish the Trustroots service profile',
      ),
      spec(
        'features/admin-moderation/admin-nostr.spec.ts',
        'administrators can verify and refresh the Nostr service identity',
      ),
      spec(
        'features/admin-moderation/admin-nostr.spec.ts',
        'administrators can check and refresh circle and volunteer chat activity',
      ),
    ],
  },
  {
    id: 'admin.gravatar',
    area: AREA.adminModeration,
    status: STATUS.active,
    description: 'Administrators can inspect remaining Gravatar usage.',
    roles: ['admin'],
    references: {
      clientRoutes: [
        clientRoute('admin.gravatar', '/admin/gravatar', source.adminClient, {
          requiresAuth: true,
        }),
      ],
      apiRoutes: [
        apiRoute('GET', '/api/admin/gravatar', source.adminServer),
        apiRoute('GET', '/api/admin/gravatar/photo-check', source.adminServer),
        apiRoute('POST', '/api/admin/gravatar/photo-check', source.adminServer),
      ],
    },
    requiredScenarios: [
      'Administrators can count current Gravatar accounts and paginate member links.',
      'Gravatar member data is restricted to administrators.',
      'Administrators can view profile pictures and sort Gravatar accounts by last seen.',
      'Administrators can check Gravatar photo availability.',
      'Administrators can start missing Gravatar cleanup.',
    ],
    relatedSpecs: [
      spec(
        'features/admin-moderation/admin-gravatar.spec.ts',
        'administrators can count and inspect Gravatar members',
      ),
      spec(
        'features/admin-moderation/admin-gravatar.spec.ts',
        'administrators can check Gravatar photo availability',
      ),
      spec(
        'features/admin-moderation/admin-gravatar.spec.ts',
        'administrators can start missing Gravatar cleanup without clearing inconclusive accounts',
      ),
    ],
  },
  {
    id: 'admin.flagged-members',
    area: AREA.adminModeration,
    status: STATUS.active,
    description: 'Support can flag profiles for internal moderation follow-up.',
    roles: ['admin', 'support-team'],
    references: {
      clientRoutes: [
        clientRoute(
          'admin.support.flagged',
          '/admin/support/flagged',
          source.adminClient,
          { requiresAuth: true },
        ),
      ],
      apiRoutes: [
        apiRoute(
          'GET',
          '/api/admin/support-flagged-members',
          source.adminServer,
        ),
        apiRoute(
          'PATCH',
          '/api/admin/support-members/:memberId/flag',
          source.adminServer,
        ),
      ],
    },
    requiredScenarios: [
      'Support can flag and unflag members in internal profile views.',
      'Support can find flagged members in a paginated list.',
      'Flags grant no permissions and remain hidden from member-facing data.',
    ],
    relatedSpecs: [
      spec(
        'flagged-members.spec.js',
        'support can flag, find and unflag members without changing their access',
      ),
    ],
  },
  {
    id: 'admin.audit-log',
    area: AREA.adminModeration,
    status: STATUS.active,
    description:
      'Admins can view compact audit history and filter staff activity.',
    roles: ['admin'],
    references: {
      clientRoutes: [
        clientRoute('admin-audit-log', '/admin/audit-log', source.adminClient, {
          requiresAuth: true,
          requiresRole: 'admin',
        }),
      ],
      apiRoutes: [
        apiRoute('GET', '/api/admin/audit-log', source.adminServer),
        apiRoute('GET', '/api/admin/audit-log/actors', source.adminServer),
      ],
    },
    requiredScenarios: [
      'Audit log page loads.',
      'Audit log API returns deterministic entries.',
      'Audit history summarises requests with raw details collapsed.',
      'Actor and team filters select matching staff activity.',
    ],
    relatedSpecs: [
      spec('admin-pages.spec.js', 'admin audit log page loads'),
      spec(
        'features/admin-moderation/admin-audit-filters.spec.js',
        'audit history has compact summaries and staff/team filters',
      ),
    ],
  },
  {
    id: 'admin.support-team',
    area: AREA.adminModeration,
    status: STATUS.active,
    description:
      'Support volunteers triage requests and investigate verified report pairs.',
    roles: ['admin', 'support-team'],
    references: {
      clientRoutes: [
        clientRoute('admin-support', '/admin/support', source.adminClient, {
          requiresAuth: true,
          requiresRole: ['admin', 'support-team'],
        }),
        clientRoute(
          'admin-network-connections',
          '/admin/network-connections',
          source.adminClient,
          { requiresAuth: true, requiresRole: ['admin', 'support-team'] },
        ),
      ],
      apiRoutes: [
        apiRoute('GET', '/api/admin/support', source.adminServer),
        apiRoute(
          'POST',
          '/api/admin/support-members/:memberId/resend-confirmation',
          source.adminServer,
        ),
        apiRoute('POST', '/api/admin/network-connections', source.adminServer),
        apiRoute(
          'GET',
          '/api/admin/network-connections/:memberId',
          source.adminServer,
        ),
      ],
    },
    requiredScenarios: [
      'Support can triage requests and inspect linked conversations and experiences.',
      'Support can search for a member from the top of the inbox.',
      'Member search by email allows Support to resend signup confirmation.',
      'Support can open hidden profiles and see a limited username report.',
      'Support can search external network identifiers and inspect connection history.',
    ],
    relatedSpecs: [
      spec(
        'features/admin-moderation/network-connections.spec.ts',
        'staff can search and inspect external network connections',
      ),
      spec(
        'features/admin-moderation/support-team.spec.ts',
        'Support finds a signup by email and resends confirmation without a story',
      ),
    ],
  },
  {
    id: 'admin.acquisition-stories',
    area: AREA.adminModeration,
    status: STATUS.active,
    description:
      'Admins and Welcome team members can query acquisition stories.',
    roles: ['admin', 'welcome-team'],
    references: {
      clientRoutes: [
        clientRoute(
          'admin-acquisition-stories',
          '/admin/acquisition-stories',
          source.adminClient,
          { requiresAuth: true, requiresRole: ['admin', 'welcome-team'] },
        ),
      ],
      apiRoutes: [
        apiRoute('POST', '/api/admin/acquisition-stories', source.adminServer),
        apiRoute(
          'POST',
          '/api/admin/acquisition-stories/:memberId/resend-confirmation',
          source.adminServer,
        ),
      ],
    },
    requiredScenarios: [
      'Greeters can view stories without other administrator access.',
      'Acquisition stories show whether signup email is confirmed.',
      'Greeters can replace an unconfirmed signup link with a fresh link.',
      'The old link is invalidated and the fresh link activates the account.',
      'Confirmed members have no resend action and regular members are denied.',
      'Greeter acquisition story responses omit email addresses and tokens.',
      'Administrators can see and search account emails and usernames.',
      'Text search combines with the profile visibility filter.',
      'Acquisition stories page loads.',
      'Acquisition stories query returns deterministic rows.',
      'Story rows show available member and hosting locations.',
      'Story rows show matching restricted accounts.',
      'Acquisition stories remain available without Analysis navigation or API.',
    ],
    relatedSpecs: [],
  },
  {
    id: 'admin.location-corrections',
    area: AREA.adminModeration,
    status: STATUS.active,
    description:
      'Welcome team members can review and contact members whose offers may use the former map default.',
    roles: ['admin', 'welcome-team'],
    references: {
      clientRoutes: [
        clientRoute(
          'admin-location-corrections',
          '/admin/location-corrections',
          source.adminClient,
          { requiresAuth: true, requiresRole: ['admin', 'welcome-team'] },
        ),
      ],
      apiRoutes: [
        apiRoute('GET', '/api/admin/location-corrections', source.adminServer),
        apiRoute(
          'POST',
          '/api/admin/location-corrections/send',
          source.adminServer,
        ),
      ],
    },
    requiredScenarios: [
      'Welcome team reviews a default-location candidate.',
      'Welcome team sends a personalised message and the candidate leaves the queue.',
    ],
    relatedSpecs: [],
  },
  {
    id: 'admin.staff-blockers',
    area: AREA.adminModeration,
    status: STATUS.active,
    description:
      'Admins can inspect blockers of all staff, while Welcome team members can inspect their own blockers.',
    roles: ['admin', 'welcome-team'],
    references: {
      clientRoutes: [
        clientRoute(
          'admin-staff-blockers',
          '/admin/staff-blockers',
          source.adminClient,
          {
            requiresAuth: true,
            requiresRole: ['admin', 'welcome-team'],
          },
        ),
      ],
      apiRoutes: [
        apiRoute('GET', '/api/admin/staff-blockers', source.adminServer),
      ],
    },
    requiredScenarios: [
      'Admins can inspect blockers of any administrator or Greeter.',
      'Greeters can inspect only blockers of their own account.',
      'Regular members cannot access staff blocker information.',
    ],
    relatedSpecs: [
      spec(
        'admin-inspection.spec.js',
        'staff blockers are grouped for admins and limited for Greeters',
      ),
    ],
  },
  {
    id: 'admin.messages',
    area: AREA.adminModeration,
    status: STATUS.active,
    description: 'Admins can inspect messages between members.',
    roles: ['admin'],
    references: {
      clientRoutes: [
        clientRoute('admin-messages', '/admin/messages', source.adminClient, {
          requiresAuth: true,
          requiresRole: 'admin',
        }),
      ],
      apiRoutes: [
        apiRoute('POST', '/api/admin/messages', source.adminServer),
        apiRoute(
          'POST',
          '/api/admin/messages/scammer-recipients',
          source.adminServer,
        ),
        apiRoute(
          'POST',
          '/api/admin/messages/scammer-warning',
          source.adminServer,
        ),
      ],
    },
    requiredScenarios: [
      'Admin messages page loads.',
      'Admin can query messages between two users.',
      'Admin can preview recipients contacted by a reported member.',
      'Shadow-hidden messages are visible to admin.',
    ],
    relatedSpecs: [
      spec(
        'admin-inspection.spec.js',
        'admin messages tool shows shadow-hidden messages between members',
      ),
      spec(
        'admin-inspection.spec.js',
        'admin can preview recipients contacted by a reported member',
      ),
    ],
  },
  {
    id: 'admin.threads',
    area: AREA.adminModeration,
    status: STATUS.active,
    description: 'Admins can query message threads.',
    roles: ['admin'],
    references: {
      clientRoutes: [
        clientRoute('admin-threads', '/admin/threads', source.adminClient, {
          requiresAuth: true,
          requiresRole: 'admin',
        }),
      ],
      apiRoutes: [apiRoute('POST', '/api/admin/threads', source.adminServer)],
    },
    requiredScenarios: [
      'Admin threads page loads.',
      'Admin can query threads by username/user id.',
    ],
    relatedSpecs: [spec('admin-pages.spec.js', 'admin threads page loads')],
  },
  {
    id: 'admin.search-users',
    area: AREA.adminModeration,
    status: STATUS.active,
    description: 'Admins can search users and inspect role state.',
    roles: ['admin'],
    references: {
      clientRoutes: [
        clientRoute(
          'admin-search-users',
          '/admin/search-users',
          source.adminClient,
          { requiresAuth: true, requiresRole: 'admin' },
        ),
      ],
      apiRoutes: [
        apiRoute('POST', '/api/admin/users', source.adminServer),
        apiRoute(
          'POST',
          '/api/admin/users/by-last-ip-hash',
          source.adminServer,
        ),
      ],
    },
    requiredScenarios: [
      'Admin search finds a confirmed member.',
      'Admin search finds a shadowbanned member.',
      'Search handles no-result state.',
      'Admin can sort member search results by name.',
      'Admin can inspect members sharing an exact current IP address.',
    ],
    relatedSpecs: [
      spec(
        'admin-search.spec.js',
        'admin search finds a confirmed seeded member',
      ),
      spec(
        'admin-search.spec.js',
        'admin search finds the shadowbanned member',
      ),
      spec(
        'admin-search.spec.js',
        'admin can inspect members sharing an exact current IP address',
      ),
    ],
  },
  {
    id: 'admin.list-users-by-role',
    area: AREA.adminModeration,
    status: STATUS.active,
    description: 'Admins can list users by role.',
    roles: ['admin'],
    references: {
      clientRoutes: [
        clientRoute(
          'admin-search-users',
          '/admin/search-users',
          source.adminClient,
          { requiresAuth: true, requiresRole: 'admin' },
        ),
      ],
      apiRoutes: [
        apiRoute('POST', '/api/admin/users/by-role', source.adminServer),
      ],
    },
    requiredScenarios: [
      'Admin can list members in a selected role.',
      'Admin can paginate a role list.',
      'Role list respects deterministic seeded users.',
    ],
    relatedSpecs: [
      spec(
        'admin-search.spec.js',
        'admin can list members in the shadowban role',
      ),
      spec('admin-search.spec.js', 'admin can paginate a role list'),
    ],
  },
  {
    id: 'admin.user-report',
    area: AREA.adminModeration,
    status: STATUS.active,
    description: 'Admins can view an individual user report card.',
    roles: ['admin'],
    references: {
      clientRoutes: [
        clientRoute('admin-user', '/admin/user', source.adminClient, {
          requiresAuth: true,
          requiresRole: 'admin',
        }),
      ],
      apiRoutes: [apiRoute('POST', '/api/admin/user', source.adminServer)],
    },
    requiredScenarios: [
      'Admin user report card loads for a member id.',
      'Report card includes role and message counts.',
      'Report card shows the current role inventory.',
      'Admin report shows the member public profile below moderation information.',
      'Admin can preview an unconfirmed profile and see why it is hidden.',
      'Regular members cannot read the hidden profile.',
      'Restricted member report shows potential related accounts.',
      'Missing user id shows a usable error state.',
      'Member statistics show received and written experiences with separate unpublished counts.',
      'Removed experiences are excluded and activity cards fit mobile screens.',
    ],
    relatedSpecs: [
      spec(
        'admin-inspection.spec.js',
        'admin can preview an unconfirmed profile by username',
      ),
      spec(
        'admin-inspection.spec.js',
        'admin user report card shows message counts for a shadowbanned member',
      ),
      spec(
        'admin-member-stats.spec.ts',
        'admin member statistics distinguish published, unpublished and removed experiences',
      ),
    ],
  },
  {
    id: 'admin.unsuspend-member',
    area: AREA.adminModeration,
    status: STATUS.active,
    description:
      'Administrators can restore access after reviewing a suspension.',
    roles: ['admin'],
    references: {
      clientRoutes: [
        clientRoute('admin-user', '/admin/user', source.adminClient, {
          requiresAuth: true,
          requiresRole: 'admin',
        }),
      ],
      apiRoutes: [
        apiRoute('POST', '/api/admin/user/unsuspend', source.adminServer),
      ],
    },
    requiredScenarios: [
      'Administrators can confirm unsuspension with a reason and refresh the report.',
      'Audit history records the administrator, member, reason, timestamp and outcome.',
      'Unsuspended members can sign in again with other account settings preserved.',
    ],
    relatedSpecs: [
      spec(
        'features/admin-moderation/admin-unsuspend.spec.ts',
        'administrators can suspend, review and unsuspend a member who can sign in again',
      ),
    ],
  },
  {
    id: 'admin.user-deletion',
    area: AREA.adminModeration,
    status: STATUS.active,
    description:
      'Admins can permanently delete suspended member accounts after confirmation.',
    roles: ['admin'],
    references: {
      clientRoutes: [
        clientRoute('admin-user', '/admin/user', source.adminClient, {
          requiresAuth: true,
          requiresRole: 'admin',
        }),
      ],
      apiRoutes: [
        apiRoute('POST', '/api/admin/user/delete', source.adminServer),
      ],
    },
    requiredScenarios: [
      'Administrators can permanently delete a suspended member after confirming their username and recording a reason.',
      'Deleted members can no longer sign in.',
    ],
    relatedSpecs: [
      spec(
        'admin-user-deletion.spec.js',
        'admins can delete a suspended member after confirming the username',
      ),
    ],
  },
  {
    id: 'admin.notes',
    area: AREA.adminModeration,
    status: STATUS.active,
    description: 'Admins can read and add notes for moderation workflows.',
    roles: ['admin'],
    references: {
      clientRoutes: [
        clientRoute('admin-user', '/admin/user', source.adminClient, {
          requiresAuth: true,
          requiresRole: 'admin',
        }),
      ],
      apiRoutes: [
        apiRoute('GET', '/api/admin/notes', source.adminServer),
        apiRoute('POST', '/api/admin/notes', source.adminServer),
      ],
    },
    requiredScenarios: [
      'Existing admin notes load for a user.',
      'Admin can add a note and see it persisted.',
    ],
    relatedSpecs: [],
  },
  {
    id: 'admin.change-role',
    area: AREA.adminModeration,
    status: STATUS.active,
    description: 'Admins can change user roles, including shadowban workflows.',
    roles: ['admin'],
    references: {
      clientRoutes: [
        clientRoute('admin-user', '/admin/user', source.adminClient, {
          requiresAuth: true,
          requiresRole: 'admin',
        }),
      ],
      apiRoutes: [
        apiRoute('POST', '/api/admin/user/change-role', source.adminServer),
      ],
    },
    requiredScenarios: [
      'Administrator grants and revokes greeter status.',
      'Admin can apply a moderation role change.',
      'Admin can remove a shadowban from a member report.',
      'Role change is recorded in audit log.',
      'Role removal is recorded in audit log.',
      'Past hidden messages stay hidden after unshadowbanning.',
      'Permission errors are shown for invalid role changes.',
    ],
    relatedSpecs: [],
  },
  {
    id: 'admin.signup-watchlist',
    area: AREA.adminModeration,
    status: STATUS.active,
    description:
      'Admins can manage keyword, email, and domain rules that flag signups for review.',
    roles: ['admin'],
    references: {
      clientRoutes: [
        clientRoute(
          'admin-signup-review-rules',
          '/admin/signup-review-rules',
          source.adminClient,
          { requiresAuth: true, requiresRole: 'admin' },
        ),
      ],
      apiRoutes: [
        apiRoute('GET', '/api/admin/signup-review-rules', source.adminServer),
        apiRoute('PUT', '/api/admin/signup-review-rules', source.adminServer),
      ],
    },
    requiredScenarios: [
      'Administrators can manage keyword, email, and domain watchlist rules.',
      'A matching signup is allowed and queues an alert for staff.',
    ],
    relatedSpecs: [
      spec(
        'admin-signup-watchlist.spec.js',
        'admins can manage the signup watchlist and matching signups are flagged but allowed',
      ),
    ],
  },
  {
    id: 'admin.reference-threads',
    area: AREA.adminModeration,
    status: STATUS.active,
    description: 'Admins can inspect reference threads.',
    roles: ['admin'],
    references: {
      clientRoutes: [
        clientRoute(
          'admin-reference-threads',
          '/admin/reference-threads',
          source.adminClient,
          { requiresAuth: true, requiresRole: 'admin' },
        ),
      ],
      apiRoutes: [
        apiRoute('GET', '/api/admin/reference-threads', source.adminServer),
      ],
    },
    requiredScenarios: [
      'Admin reference threads page loads.',
      'Reference thread API returns deterministic rows.',
    ],
    relatedSpecs: [],
  },
  {
    id: 'admin.email-replies',
    area: AREA.adminModeration,
    status: STATUS.active,
    description: 'Administrator preview of the reply mailbox.',
    roles: ['admin'],
    references: {
      clientRoutes: [
        clientRoute(
          'admin-email-replies',
          '/admin/email/replies',
          source.adminClient,
          {
            requiresAuth: true,
            requiresRole: 'admin',
          },
        ),
      ],
      apiRoutes: [
        apiRoute(
          'GET',
          '/api/admin/email-replies',
          'modules/admin/server/routes/admin.email-replies.server.routes.mts',
        ),
      ],
    },
    requiredScenarios: [
      'Admin can check the reply mailbox and see when configuration is missing.',
    ],
    relatedSpecs: [],
  },
  {
    id: 'admin.mongo',
    area: AREA.adminModeration,
    status: STATUS.active,
    description:
      'Administrators inspect MongoDB version, topology, feature compatibility, index maintenance and inventory, collection storage history, and live Agenda job inventory.',
    roles: ['admin'],
    references: {
      clientRoutes: [
        clientRoute('admin-mongo', '/admin/mongo', source.adminClient, {
          requiresAuth: true,
          requiresRole: 'admin',
        }),
      ],
      apiRoutes: [apiRoute('GET', '/api/admin/mongo', source.adminServer)],
    },
    requiredScenarios: [
      'Admin sees the live MongoDB server version, feature compatibility version, and topology.',
      'Admin sees the ordered 4.4 → 5.0 → 6.0 → 7.0 migration path.',
      'Admin sees live collection indexes and circle discovery index status.',
      'Admin compares collection storage and refreshes live job counts.',
      'Admin sees saved daily storage and the size and oldest completed run of each job type.',
      'Non-admin access is rejected.',
    ],
    relatedSpecs: [
      spec('admin-mongo.spec.ts', 'admin inspects MongoDB diagnostics'),
    ],
  },
  {
    id: 'admin.email',
    area: AREA.adminModeration,
    status: STATUS.active,
    description: 'Administrator email queue and worker health overview.',
    roles: ['admin'],
    references: {
      clientRoutes: [
        clientRoute('admin-email', '/admin/email', source.adminClient, {
          requiresAuth: true,
          requiresRole: 'admin',
        }),
      ],
      apiRoutes: [
        apiRoute('GET', '/api/admin/email/queue-health', source.adminServer),
      ],
    },
    requiredScenarios: [
      'Admin sees queue and worker health and opens SparkPost diagnostics.',
      'Non-admin access is rejected.',
    ],
    relatedSpecs: [],
  },
  {
    id: 'admin.sparkpost',
    area: AREA.adminModeration,
    status: STATUS.active,
    description:
      'Read-only SparkPost delivery diagnostics and interruption previews.',
    roles: ['admin'],
    references: {
      clientRoutes: [
        clientRoute(
          'admin-sparkpost',
          '/admin/email/sparkpost',
          source.adminClient,
          {
            requiresAuth: true,
            requiresRole: 'admin',
          },
        ),
      ],
      apiRoutes: [
        apiRoute('GET', '/api/admin/sparkpost/:action', source.adminServer),
        apiRoute('POST', '/api/admin/sparkpost/recovery', source.adminServer),
      ],
    },
    requiredScenarios: [
      'Admin compares daily activity and provider metrics.',
      'Admin inspects bounded provider event details.',
      'Admin previews completed email jobs without mutations.',
      'Admin reviews selected recovery recipients before queueing.',
      'Admin lists unconfirmed accounts behind the preview count.',
      'Non-admin access is rejected.',
    ],
    relatedSpecs: [],
  },
  {
    id: 'admin.newsletter-page',
    area: AREA.adminModeration,
    status: STATUS.active,
    description: 'Admins can build audiences and check recipient files.',
    roles: ['admin'],
    references: {
      clientRoutes: [
        clientRoute(
          'admin-newsletter',
          '/admin/newsletter',
          source.adminClient,
          {
            requiresAuth: true,
            requiresRole: 'admin',
          },
        ),
      ],
      apiRoutes: [],
    },
    requiredScenarios: [
      'Newsletter admin page loads.',
      'Newsletter page includes the recipient upload splitting tool.',
      'Newsletter page includes full and circle subscriber export tools.',
      'Newsletter page includes the targeted audience builder.',
    ],
    relatedSpecs: [spec('admin-pages.spec.js', 'admin newsletter page loads')],
  },
  {
    id: 'admin.newsletter-audiences',
    area: AREA.adminModeration,
    status: STATUS.active,
    description: 'Targeted newsletter audience builder and CSV export.',
    roles: ['admin'],
    references: {
      clientRoutes: [
        clientRoute(
          'admin-newsletter',
          '/admin/newsletter',
          source.adminClient,
          {
            requiresAuth: true,
            requiresRole: 'admin',
          },
        ),
      ],
      apiRoutes: [
        apiRoute(
          'POST',
          '/api/admin/newsletter-subscribers/audience',
          source.adminServer,
        ),
      ],
    },
    requiredScenarios: [
      'Admin can combine selected location sources with selected circles.',
      'Admin can preview and export the eligible targeted audience.',
      'Audience counts refresh automatically after valid filters change.',
    ],
    relatedSpecs: [
      spec(
        'admin-newsletter-api.spec.js',
        'admin can build a location and circle newsletter audience',
      ),
    ],
  },
  {
    id: 'admin.circles',
    area: AREA.adminModeration,
    status: STATUS.active,
    description: 'Admins can create and edit circles.',
    roles: ['admin'],
    references: {
      clientRoutes: [
        clientRoute('admin-circles', '/admin/circles', source.adminClient, {
          requiresAuth: true,
          requiresRole: 'admin',
        }),
      ],
      apiRoutes: [
        apiRoute('GET', '/api/admin/circles', source.adminServer),
        apiRoute('POST', '/api/admin/circles', source.adminServer),
        apiRoute('GET', '/api/admin/circles/:circle', source.adminServer),
        apiRoute('PUT', '/api/admin/circles/:circle', source.adminServer),
      ],
    },
    requiredScenarios: [
      'Admin circles page loads.',
      'Admin can create a circle.',
      'Admin can edit an existing circle.',
    ],
    relatedSpecs: [
      spec('admin-circles.spec.js', 'admin can create and edit a circle'),
    ],
  },
  {
    id: 'admin.newsletter-downloads',
    area: AREA.adminModeration,
    status: STATUS.active,
    description: 'Newsletter recipient-file split and CSV download flow.',
    roles: ['admin'],
    references: {
      clientRoutes: [
        clientRoute(
          'admin-newsletter',
          '/admin/newsletter',
          source.adminClient,
          {
            requiresAuth: true,
            requiresRole: 'admin',
          },
        ),
      ],
      apiRoutes: [
        apiRoute(
          'POST',
          '/api/admin/newsletter-subscribers/split',
          source.adminServer,
        ),
        apiRoute(
          'GET',
          '/api/admin/newsletter-subscribers',
          source.adminServer,
        ),
        apiRoute(
          'GET',
          '/api/admin/newsletter-subscribers/circle',
          source.adminServer,
        ),
      ],
    },
    requiredScenarios: [
      'Admin can upload a newsletter NDJSON file and split recipients by subscription status.',
      'Split downloads preserve the uploaded recipient-list format.',
      'Admin can export all eligible subscribers as CSV.',
      'Admin can export eligible subscribers for a specific circle.',
      'Restricted-role members are excluded from eligible newsletter exports.',
    ],
    relatedSpecs: [
      spec(
        'admin-newsletter-api.spec.js',
        'admin can split newsletter recipients from uploaded NDJSON',
      ),
      spec(
        'admin-newsletter-api.spec.js',
        'admin can export all and circle subscriber CSVs',
      ),
    ],
  },
  {
    id: 'integration.sparkpost-webhook',
    area: AREA.integrationsExcluded,
    status: STATUS.excluded,
    description: 'SparkPost inbound webhook receiver.',
    roles: ['external-service'],
    references: {
      clientRoutes: [],
      apiRoutes: [
        apiRoute('POST', '/api/sparkpost/webhook', source.sparkpostServer),
      ],
    },
    exclusionReason:
      'External email-provider webhook; not a supported user-facing browser feature.',
    requiredScenarios: [],
    relatedSpecs: [],
  },
  {
    id: 'integration.mobile-statistics-telemetry',
    area: AREA.integrationsExcluded,
    status: STATUS.excluded,
    description: 'Mobile/app statistics collection endpoint.',
    roles: ['external-client'],
    references: {
      clientRoutes: [],
      apiRoutes: [apiRoute('POST', '/api/statistics', source.statisticsServer)],
    },
    exclusionReason:
      'Telemetry/mobile-init endpoint; not a normal web UI feature flow.',
    requiredScenarios: [],
    relatedSpecs: [],
  },
  {
    id: 'integration.security-reporting',
    area: AREA.integrationsExcluded,
    status: STATUS.excluded,
    description: 'Browser security report ingestion endpoints.',
    roles: ['browser'],
    references: {
      clientRoutes: [],
      apiRoutes: [
        apiRoute('POST', '/api/report-csp-violation', source.coreServer),
      ],
    },
    exclusionReason:
      'Telemetry/security ingestion endpoints are not user-facing product flows.',
    requiredScenarios: [],
    relatedSpecs: [],
  },
];

const manifest = {
  schemaVersion: 2,
  generatedFrom: {
    clientRouteGlobs: ['modules/*/client/config/*routes*.js'],
    serverRouteGlobs: ['modules/*/server/routes/*.js'],
  },
  coveragePolicy: {
    target:
      '100% of non-excluded user-facing features covered by passing Playwright scenarios.',
    scenarioRequirements:
      'Each requiredScenarios item is a target coverage requirement. A feature should only count as fully covered when every required scenario is covered by a passing e2e test.',
    relatedSpecs:
      'relatedSpecs are existing tests that touch the feature. They are not a coverage signal unless the reporting layer maps them to all required scenarios.',
    diagnosticOnly:
      'Browser/server JavaScript coverage can inform gaps but must not replace this feature matrix.',
    annotationType: 'feature',
    annotationDescription:
      'Use the stable feature id as the Playwright annotation description; add scenario-level annotations before enforcing 100% gates.',
  },
  statuses: STATUS,
  areas: AREA,
  roleDefinitions: ROLE_DEFINITIONS,
  features,
} satisfies FeatureManifest;

export default manifest;
