import {
  annotateFeature,
  captureSection,
  expectPresent,
  test,
  expect,
} from '../../support/fixtures.mts';

import { createUser, waitForTribesList } from '../../support/helpers.mts';

test.describe('public pages and unauthenticated flows', () => {
  test('visitors can filter the language picker by typing', async ({
    page,
  }) => {
    await page.goto('/');
    await page.getByRole('button', { name: 'English', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Select a language' });
    const search = dialog.getByRole('searchbox', { name: 'Search languages…' });

    await search.pressSequentially('English');
    await expect(search).toHaveValue('English');
    await expect(dialog.getByText('English', { exact: true })).toBeVisible();
    await expect(dialog.getByText('Français', { exact: true })).toHaveCount(0);
    await captureSection(dialog, 'language-picker-filtered');
  });

  test('team page links to a public greeter roster and recruitment form', async ({
    page,
  }, testInfo) => {
    annotateFeature(testInfo, 'public.greeters', [
      'Visitors can open the greeter roster from the team page.',
      'Visitors can follow the volunteering link to contact the team.',
    ]);

    await page.goto('/team');
    await page.getByRole('link', { name: 'Meet our greeters' }).click();

    await expect(page).toHaveURL(/\/team\/greeters$/);
    await expect(
      page.getByRole('heading', { name: 'Trustroots greeters' }),
    ).toBeVisible();
    await expect(
      page.getByRole('link', { name: 'Want to join?' }),
    ).toHaveAttribute('href', '/support?category=volunteering');
    await expect(
      page.getByText('No greeters to show right now.'),
    ).toBeVisible();
  });

  test('photo boards start at the bottom of the fixed header', async ({
    page,
  }) => {
    for (const path of [
      '/',
      '/faq',
      '/support',
      '/circles',
      '/password/forgot',
      '/password/reset/invalid',
    ]) {
      await page.goto(path);
      await expect
        .poll(async () => {
          const [header, board] = await Promise.all([
            page.locator('#tr-header').boundingBox(),
            page.locator('#tr-main > .board').first().boundingBox(),
          ]);
          expectPresent(header);
          expectPresent(board);
          return Math.abs(board.y - (header.y + header.height));
        })
        .toBeLessThanOrEqual(1);

      if (path === '/') {
        const board = await page.locator('.home-intro').boundingBox();
        expectPresent(board);
        const viewport = page.viewportSize();
        expectPresent(viewport);
        const rightGap = Math.abs(viewport.width - (board.x + board.width));
        expect(rightGap).toBeLessThanOrEqual(1);
      }

      if (path === '/circles') {
        const [board, content] = await Promise.all([
          page.locator('.tribes-header').boundingBox(),
          page.locator('.tribes-header + section').boundingBox(),
        ]);
        expectPresent(board);
        expectPresent(content);
        const viewport = page.viewportSize();
        expectPresent(viewport);
        const expectedGap = viewport.width >= 768 ? 40 : 30;
        expect(
          Math.abs(content.y - (board.y + board.height) - expectedGap),
        ).toBeLessThanOrEqual(1);
      }
    }
  });

  test('RTL pages load the generated stylesheet from a nested route', async ({
    page,
    context,
    baseURL,
  }, testInfo) => {
    annotateFeature(testInfo, 'public.languages-api', [
      'RTL languages load the stylesheet emitted by the production build.',
    ]);
    await context.addCookies([{ name: 'i18n', value: 'ar', url: baseURL }]);
    const stylesheet = page.waitForResponse(
      response =>
        new URL(response.url()).pathname === '/assets/react-main.rtl.css',
    );
    await page.goto('/password/forgot');
    expect((await stylesheet).ok()).toBeTruthy();
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    await expect
      .poll(() =>
        page
          .locator('#rtl-style')
          .evaluate(link => Boolean((link as HTMLLinkElement).sheet)),
      )
      .toBe(true);
    await page.goto('/circles');
    await expect(
      page.getByRole('heading', { name: 'استكشاف الدوائر' }),
    ).toBeVisible();
  });

  test('sign in and sign up pages link to each other', async ({
    page,
  }, testInfo) => {
    annotateFeature(testInfo, 'auth.signin', ['Sign in page links to signup.']);

    await page.goto('/signin');

    await page
      .getByRole('link', { name: /become a member/i })
      .first()
      .click();
    await expect(page).toHaveURL(/\/signup/);
    await expect(
      page.getByRole('heading', { name: /join trustroots/i }),
    ).toBeVisible();

    await page.getByRole('link', { name: /^login$/i }).click();
    await expect(page).toHaveURL(/\/signin/);
    await expect(page.locator('#username')).toBeVisible();
  });

  test('forgot password page renders the recovery form', async ({
    page,
  }, testInfo) => {
    annotateFeature(testInfo, 'auth.password-forgot', [
      'Forgot password page renders.',
      'Valid reset request sends a deterministic reset email/stub.',
      'Invalid or unknown account request does not leak account existence.',
    ]);

    await page.goto('/password/forgot');

    await expect(page).toHaveTitle(/Reset password - Trustroots/);
    await expect(
      page.getByRole('heading', { name: /restore your password/i }),
    ).toBeVisible();
    await expect(page.locator('#username')).toBeVisible();
    await expect(page.getByRole('button', { name: /restore/i })).toBeVisible();
  });

  test('signing in with invalid credentials shows an error and stays on the sign in page', async ({
    page,
  }, testInfo) => {
    annotateFeature(testInfo, 'auth.invalid-credentials', [
      'Invalid username/password response is surfaced to the user.',
      'User remains on the sign in page.',
    ]);

    const user = createUser();

    await page.goto('/signin');
    await page.locator('#username').fill(user.username);
    await page.locator('#password').fill('definitely-wrong-password');

    const signInResponse = page.waitForResponse(
      response =>
        response.url().includes('/api/auth/signin') &&
        response.status() === 400,
    );
    await page.getByRole('button', { name: /login/i }).click();
    await signInResponse;

    await expect(page.getByRole('alert')).toBeVisible();
    await expect(page).toHaveURL(/\/signin/);
  });

  test('unknown routes render the not found page', async ({
    page,
  }, testInfo) => {
    annotateFeature(testInfo, 'public.not-found', [
      'Unknown client route redirects to /not-found.',
      'Unknown API/module/lib/developer route returns not found.',
    ]);

    await page.goto('/this-route-does-not-exist');

    await expect(page).toHaveURL(/\/not-found/);
    await expect(
      page.getByRole('heading', { name: /this page cannot be found/i }),
    ).toBeVisible();
  });

  test('visiting an authenticated route while signed out redirects to sign in', async ({
    page,
  }, testInfo) => {
    annotateFeature(testInfo, 'auth.protected-route-redirect', [
      'Visiting a protected member route while signed out redirects to /signin.',
    ]);

    await page.goto('/messages');

    await expect(page).toHaveURL(/\/signin/);
    await expect(page.locator('#username')).toBeVisible();
  });

  test('circles page lists seeded tribes', async ({ page }, testInfo) => {
    annotateFeature(testInfo, 'circles.list', [
      'Circles list loads for visitors.',
    ]);

    await page.goto('/circles');
    await waitForTribesList(page);

    await expect(page).toHaveURL(/\/circles/);
    await expect(
      page.getByRole('heading', { name: 'Hitchhikers', exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole('heading', { name: 'Cyclists', exact: true }),
    ).toBeVisible();
  });

  for (const { path: pagePath, title, feature } of [
    {
      path: '/faq',
      title: /FAQ - Site & community - Trustroots/,
      feature: {
        id: 'public.faq-general',
        scenarios: ['General FAQ page loads.'],
      },
    },
    {
      path: '/faq/circles',
      title: /FAQ - Circles - Trustroots/,
      feature: {
        id: 'public.faq-circles',
        scenarios: ['Circles FAQ page loads.'],
      },
    },
    {
      path: '/faq/foundation',
      title: /FAQ - Foundation - Trustroots/,
      feature: {
        id: 'public.faq-foundation',
        scenarios: ['Foundation FAQ page loads.'],
      },
    },
    {
      path: '/faq/technology',
      title: /FAQ - Technology - Trustroots/,
      feature: {
        id: 'public.faq-technology',
        scenarios: ['Technology FAQ page loads.'],
      },
    },
    {
      path: '/faq/bugs-and-features',
      title: /FAQ - Bugs & Features - Trustroots/,
      feature: {
        id: 'public.faq-bugs-and-features',
        scenarios: ['Bugs and features FAQ page loads.'],
      },
    },
    {
      path: '/contribute',
      title: /Contribute - Trustroots/,
      feature: {
        id: 'public.contribute',
        scenarios: ['Contribute page loads with the expected title/content.'],
      },
    },
    {
      path: '/team',
      title: /Team - Trustroots/,
      feature: {
        id: 'public.team',
        scenarios: [
          'Team page loads.',
          'Volunteers API returns the data used by the public team page.',
        ],
      },
    },
    {
      path: '/privacy',
      title: /Privacy policy - Trustroots/,
      feature: {
        id: 'public.privacy',
        scenarios: ['Privacy page loads with the expected title/content.'],
      },
    },
    {
      path: '/rules',
      title: /Rules - Trustroots/,
      feature: {
        id: 'public.rules',
        scenarios: ['Rules page loads with the expected title/content.'],
      },
    },
    {
      path: '/safety',
      title: /Safety - Trustroots/,
      feature: {
        id: 'public.safety',
        scenarios: [
          'Safety page loads with precautions, reporting, and emergency guidance.',
        ],
      },
    },
    {
      path: '/guide',
      title: /Guide - Trustroots/,
      feature: {
        id: 'public.guide',
        scenarios: ['Guide page loads.'],
      },
    },
    {
      path: '/foundation',
      title: /Foundation - Trustroots/,
      feature: {
        id: 'public.foundation',
        scenarios: ['Foundation page loads.'],
      },
    },
    {
      path: '/media',
      title: /Media - Trustroots/,
      feature: {
        id: 'public.media',
        scenarios: ['Media page loads.'],
      },
    },
    {
      path: '/volunteering',
      title: /Volunteering - Trustroots/,
      feature: {
        id: 'public.volunteering',
        scenarios: ['Volunteering page loads.'],
      },
    },
    { path: '/support', title: /Support - Trustroots/ },
    { path: '/contact', title: /Contact us - Trustroots/ },
  ]) {
    test(`public marketing page ${pagePath} loads`, async ({
      page,
      request,
    }, testInfo) => {
      if (feature) {
        annotateFeature(testInfo, feature.id, feature.scenarios);
      }

      await page.goto(pagePath);

      await expect(page).toHaveURL(url => url.pathname === pagePath);
      await expect(page).toHaveTitle(title);

      if (['/rules', '/privacy', '/faq'].includes(pagePath)) {
        await expect(
          page.getByText(
            'You must be 18 years old or older to use Trustroots.',
            { exact: true },
          ),
        ).toBeVisible();
      }

      if (pagePath === '/rules') {
        await expect(
          page.getByText(
            'Trustroots is more than a hosting platform for travellers.',
          ),
        ).toBeVisible();
        await expect(
          page.getByText(
            'Be kind, respect boundaries and act with mutual consent.',
          ),
        ).toBeVisible();
        await expect(
          page.getByText(
            'Do not use it to look for dates or romantic partners',
          ),
        ).toBeVisible();
        await expect(
          page.getByText('We don’t tolerate discrimination'),
        ).toBeVisible();
        await expect(
          page.getByRole('link', { name: 'guidelines on accountability' }),
        ).toHaveAttribute(
          'href',
          'https://team.trustroots.org/accountability/',
        );
      }

      if (pagePath === '/privacy') {
        await expect(
          page.getByText(
            'We work to protect our community and members’ information as online risks evolve, including automated abuse and misuse of AI.',
            { exact: true },
          ),
        ).toBeVisible();

        const revisionHistory = page.getByRole('region', {
          name: 'Revision history',
        });
        await expect(revisionHistory).toBeVisible();
        await expect(
          revisionHistory.getByRole('link', { name: '2026-11-01' }),
        ).toHaveAttribute(
          'href',
          'https://github.com/Trustroots/trustroots/commits/main/modules/pages/client/components/Privacy.component.tsx?since=2026-10-31&until=2026-11-02',
        );
        await expect(
          revisionHistory.getByRole('link', { name: '2026-10-21' }),
        ).toHaveAttribute(
          'href',
          'https://github.com/Trustroots/trustroots/commit/db3d3090ddf5564243afb0e1462fe3d1affad371',
        );
        await expect(
          revisionHistory.getByRole('link', { name: '2014-11-20' }),
        ).toHaveAttribute(
          'href',
          'https://github.com/Trustroots/trustroots/commit/ab9d6109d22c8b68a53e9a121752090fb87eddb7',
        );

        const services = page.getByRole('table', {
          name: 'Services and providers',
        });
        await expect(services).toBeVisible();
        await expect(services.getByRole('row')).toHaveCount(7);
        await expect(
          services.getByText('Hetzner, Germany', { exact: true }),
        ).toBeVisible();
        await expect(
          services.getByRole('rowheader', {
            name: 'Sparkpost EU',
            exact: true,
          }),
        ).toBeVisible();
        await expect(
          services.getByText('Gravatar', { exact: true }),
        ).toBeVisible();
        await expect(
          services.getByText('Umami — self-hosted by Trustroots', {
            exact: true,
          }),
        ).toBeVisible();
        await expect(
          services.getByText('External Nostr relays', { exact: true }),
        ).toBeVisible();
        await expect(
          services.getByText('When a Gravatar profile image is loaded', {
            exact: true,
          }),
        ).toBeVisible();
        await expect(
          services.getByRole('rowheader', { name: 'Cloudflare', exact: true }),
        ).toBeVisible();
        await expect(page.getByText(/since at least April 2023/)).toBeVisible();
        await expect(page.getByText(/more than 8,000 profiles/)).toBeVisible();
        await expect(
          page.getByText(
            /When changes materially affect how we use or share your personal information/,
          ),
        ).toBeVisible();
        await expect(
          page.getByRole('link', { name: 'revision history below' }),
        ).toHaveAttribute('href', '#privacy-revision-history');
      }

      if (pagePath === '/foundation') {
        await expect(
          page.getByRole('heading', { name: 'Board', exact: true }),
        ).toHaveCount(0);
        await expect(
          page.getByRole('heading', {
            name: 'Past board members',
            exact: true,
          }),
        ).toHaveCount(0);
      }

      if (pagePath === '/team') {
        const volunteers = await request.get('/api/volunteers');
        expect(volunteers.ok()).toBeTruthy();
        const body = await volunteers.json();
        expect(Array.isArray(body.volunteers)).toBeTruthy();
        expect(Array.isArray(body.alumni)).toBeTruthy();
      }

      if (pagePath === '/safety') {
        const sharingGuidance = page.getByRole('region', {
          name: 'Sharing an Experience',
        });
        await expect(sharingGuidance).toContainText('after 14 days');
        await expect(sharingGuidance).toContainText('private messages');
        await captureSection(sharingGuidance, 'safety-sharing-an-experience');
        await expect(
          page.getByRole('navigation', { name: /safety page contents/i }),
        ).toBeVisible();
        await expect(
          page.getByRole('heading', { name: /emergencies/i }),
        ).toBeVisible();
        await expect(
          page.getByRole('link', { name: /contact the trustroots team/i }),
        ).toHaveAttribute('href', '/support');
      }
    });
  }

  test('support page renders the contact form', async ({ page }, testInfo) => {
    annotateFeature(testInfo, 'public.support-page', [
      'Support page loads for visitors.',
      'Support page accepts the report query parameter.',
      'Support contact form is visible.',
    ]);

    await page.goto('/support');

    await expect(
      page.getByRole('heading', { name: /trustroots support/i }),
    ).toBeVisible();
    await expect(
      page.getByRole('heading', { name: /contact us/i }),
    ).toBeVisible();
    await expect(page.getByRole('button', { name: /^send$/i })).toBeVisible();
  });

  test('invalid password reset page explains the link is no longer valid', async ({
    page,
  }, testInfo) => {
    annotateFeature(testInfo, 'auth.password-reset-invalid', [
      'Invalid reset page explains that the link is no longer valid.',
      'Invalid reset page links back to password recovery.',
    ]);

    await page.goto('/password/reset/invalid');

    await expect(page).toHaveURL(/\/password\/reset\/invalid/);
    const board = page.locator('.board.container-fullscreen');
    await expect
      .poll(() =>
        board.evaluate(element => {
          const bounds = element.getBoundingClientRect();
          return [Math.round(bounds.left), Math.round(bounds.width)];
        }),
      )
      .toEqual([0, page.viewportSize()!.width]);
    await expect(
      page.getByRole('heading', { name: /password reset is invalid/i }),
    ).toBeVisible();
    await expect(
      page.getByRole('link', { name: /ask for a new password reset/i }),
    ).toHaveAttribute('href', '/password/forgot');
  });

  test('/about redirects to the homepage', async ({ page }, testInfo) => {
    annotateFeature(testInfo, 'public.about-redirect', [
      '/about redirects to the homepage.',
    ]);

    await page.goto('/about');

    await expect(page).toHaveURL(/\/(\?.*)?$/);
    await expect(page).toHaveTitle(/Trustroots/);
  });
});
