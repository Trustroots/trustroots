import path from 'node:path';
import type { Request } from '@playwright/test';
import { getPublicKey, nip19 } from 'nostr-tools';
import { verifyExport } from '../../../../modules/users/server/services/data-export-verification.server.service.mts';
import {
  annotateFeature,
  captureSection,
  test,
  expect,
} from '../../support/fixtures.mts';

import {
  SEEDED_MEMBERS,
  SEEDED_RELATIONSHIP_MEMBERS,
  SEEDED_SHADOW,
  createIsolatedContext,
  createUser,
  registerViaApi,
  signInViaApi,
  waitForTribesList,
} from '../../support/helpers.mts';
import {
  findContactByUsers,
  findUserByUsername,
  insertContact,
  updateUserByUsername,
} from '../../support/db.mts';

test.describe('authenticated member flows', () => {
  let authenticatedMember: ReturnType<typeof createUser> | undefined;

  test.beforeEach(async ({ page, request }) => {
    // Authenticate in the test's own browser context. A storage state created
    // by an earlier project can outlive its server-side session in CI.
    if (!authenticatedMember) {
      authenticatedMember = createUser();
      await registerViaApi(request, authenticatedMember);
    }
    await signInViaApi(page, request, authenticatedMember);
  });

  test('search page loads for a signed in member', async ({
    page,
  }, testInfo) => {
    annotateFeature(testInfo, 'search.map', [
      'Search map loads for a signed-in member.',
      'Location bounding-box query returns seeded offers.',
      'Offer deep-link query resolves the selected offer.',
      'Circle filter query resolves the selected circle.',
      'Search map renders with deterministic offline style.',
      'Route fixture offers populate the rendered map source.',
      'Empty map-offers fixture leaves the search map usable.',
      'Rendered map offer deep-link opens deterministic sidebar data.',
    ]);

    await page.goto('/search');

    await expect(page).toHaveURL(/\/search/);
    await expect(page).toHaveTitle(/Search - Trustroots/);
  });

  test('welcome onboarding page links to profile completion', async ({
    page,
  }, testInfo) => {
    annotateFeature(testInfo, 'profile.welcome-onboarding', [
      'Welcome page loads for a newly authenticated member.',
      'Welcome/onboarding links guide the member to profile completion.',
    ]);

    await page.goto('/welcome');

    await expect(page.getByRole('heading', { name: /welcome/i })).toBeVisible();
    await expect(
      page.getByRole('link', { name: /fill your profile/i }),
    ).toHaveAttribute('href', '/profile/edit');
  });

  test('search members page loads', async ({ page }, testInfo) => {
    annotateFeature(testInfo, 'search.members', [
      'Search members page loads.',
      'Search returns seeded hosts.',
      'Search handles empty or no-result states.',
    ]);

    await page.goto('/search/members');

    await expect(page).toHaveURL(/\/search\/members/);
    await expect(page).toHaveTitle(/Search members - Trustroots/);
  });

  test('search members page finds seeded hosts', async ({ page }, testInfo) => {
    annotateFeature(testInfo, 'search.members', [
      'Search members page loads.',
      'Search returns seeded hosts.',
      'Search handles empty or no-result states.',
    ]);

    await page.goto('/search/members');

    await page
      .getByRole('textbox', { name: 'Search members' })
      .fill(SEEDED_MEMBERS[0].username);
    const searchResponse = page.waitForResponse(
      response =>
        response.url().includes('/api/users?search=') &&
        response.request().method() === 'GET' &&
        response.ok(),
    );
    await page.locator('#search-users-form button[type="submit"]').click();
    await searchResponse;
    await expect(
      page.locator(
        `.member-search-card[href="/profile/${SEEDED_MEMBERS[0].username}"]`,
      ),
    ).toBeVisible();
  });

  test('search members hides shadowbanned profiles', async ({
    page,
  }, testInfo) => {
    annotateFeature(testInfo, 'safety.shadowban-hiding', [
      'Shadowbanned members are hidden from public member search.',
    ]);

    await page.goto('/search/members');
    // MongoDB text search treats hyphens as negation operators, so use the
    // unique display name rather than the fixture's hyphenated username.
    await page
      .getByRole('textbox', { name: 'Search members' })
      .fill(SEEDED_SHADOW.firstName);
    const searchResponse = page.waitForResponse(
      response =>
        response.url().includes('/api/users?search=') &&
        response.request().method() === 'GET' &&
        response.ok(),
    );
    await page.locator('#search-users-form button[type="submit"]').click();
    await searchResponse;

    await expect(page.getByText('No members found.')).toBeVisible();
  });

  test('member can download their combined data export', async ({
    page,
    request,
  }, testInfo) => {
    annotateFeature(testInfo, 'account.data-export', [
      'The combined export is an attachment with the documented filename.',
      'The export has format and version metadata plus profile, circles, contacts, hosting offer, message, and experience sections.',
      'Two exports of unchanged data attest the same content, because the request timestamp is not signed.',
      'The export carries a signature that verifies against the configured signing key.',
      'A profile-only export verifies with the original attestation.',
      'Exported contacts contain relationship details, usernames, and display names.',
    ]);

    if (!authenticatedMember)
      throw new Error('Expected authenticated member fixture');

    const member = await findUserByUsername(authenticatedMember.username);
    if (!member)
      throw new Error('Expected authenticated member in the database');
    const contact = createUser();
    const { _id: contactUserId } = await registerViaApi(request, contact);
    const displayName = 'Contact Example';
    await updateUserByUsername(contact.username, {
      $set: {
        displayName,
        locationFrom: 'Fictional hometown',
        locationLiving: 'Fictional city',
        emailHash: 'fictional-hash',
        facebookId: 'fictional-facebook-id',
      },
    });
    const memberId = member._id.toString();
    const contactId = await insertContact(memberId, contactUserId, true);
    const relationship = await findContactByUsers(memberId, contactUserId);
    if (!relationship) throw new Error('Expected contact relationship');

    const response = await page.request.get('/api/users/export');

    expect(response.ok()).toBe(true);
    expect(response.headers()['content-disposition']).toMatch(
      new RegExp(
        `attachment; filename=trustroots-data-${authenticatedMember.username}-\\d{8}-\\d{4}\\.json`,
      ),
    );
    const data = await response.json();
    expect(data).toMatchObject({
      format: 'trustroots-data-export',
      version: 2,
      profile: expect.any(Object),
      circles: expect.any(Array),
      contacts: expect.any(Array),
      hostingOffers: expect.any(Array),
      messages: expect.any(Array),
      experiences: expect.any(Array),
    });
    expect(new Date(data.exportedAt).toISOString()).toBe(data.exportedAt);
    expect(data.contacts).toEqual([
      {
        _id: contactId.toString(),
        confirmed: true,
        created: relationship.created.toISOString(),
        userFrom: memberId,
        userTo: contactUserId,
        user: { _id: contactUserId, username: contact.username, displayName },
      },
    ]);

    // playwright.config.cts gives the e2e server a throwaway signing key.
    const { data: secretKey } = nip19.decode(
      process.env.TRUSTROOTS_NOSTR_SERVICE_NSEC as `nsec1${string}`,
    );
    const pubkey = getPublicKey(secretKey);
    const keyHistory = [{ pubkey, status: 'active' }];
    const report = verifyExport(data, { keyHistory });

    expect(report).toMatchObject({
      problems: [],
      valid: true,
      partial: false,
      event: { status: 'verified', pubkey },
    });

    const { format, version, profile, signature } = data;
    expect(
      verifyExport({ format, version, profile, signature }, { keyHistory }),
    ).toMatchObject({
      valid: true,
      partial: true,
      sections: {
        profile: { status: 'verified' },
        contacts: { status: 'absent' },
      },
    });

    // The signed part of the file must not vary between downloads, otherwise
    // the signature attests something other than the member's data.
    const second = await (await page.request.get('/api/users/export')).json();

    expect(second.exportedAt).toEqual(expect.any(String));
    expect(second.signature.root).toEqual(signature.root);
    expect({ ...second, exportedAt: null, signature: null }).toEqual({
      ...data,
      exportedAt: null,
      signature: null,
    });
  });

  test('member profile API publishes place labels without precise coordinates', async ({
    browser,
    baseURL,
  }, testInfo) => {
    annotateFeature(testInfo, 'profile.view-about', [
      'Profile API returns public profile data.',
    ]);

    const context = await createIsolatedContext(browser, baseURL);
    const page = await context.newPage();
    try {
      await signInViaApi(page, context.request, SEEDED_MEMBERS[0]);
      await page.goto(`/profile/${SEEDED_RELATIONSHIP_MEMBERS.alice.username}`);
      const response = await page.evaluate(async username => {
        const result = await fetch(`/api/users/${username}`);
        return {
          status: result.status,
          cacheControl: result.headers.get('cache-control') || '',
          profile: await result.json(),
        };
      }, SEEDED_RELATIONSHIP_MEMBERS.alice.username);
      expect(response.status).toBe(200);
      expect(response.cacheControl).not.toMatch(/public/i);

      const profile = response.profile;
      expect(profile.locationLiving).toBe('Fictional home');
      expect(profile.locationFrom).toBe('Fictional origin');
      for (const privateField of [
        'email',
        'blocked',
        'roles',
        'locationCoordinates',
        'coordinates',
        'latitude',
        'longitude',
        'exactAddress',
      ]) {
        expect(profile).not.toHaveProperty(privateField);
      }
    } finally {
      await context.close();
    }
  });

  test('anonymous visitors cannot download a member data export', async ({
    browser,
    baseURL,
  }, testInfo) => {
    annotateFeature(testInfo, 'account.data-export', [
      'Unauthenticated visitors are refused access to the member data export.',
    ]);

    const context = await browser.newContext({ baseURL });
    try {
      const response = await context.request.get('/api/users/export');
      expect(response.status()).toBe(403);
    } finally {
      await context.close();
    }
  });

  test('inbox and offer pages prompt an unconfirmed member to activate their profile', async ({
    browser,
    baseURL,
  }, testInfo) => {
    annotateFeature(testInfo, 'messages.unconfirmed-restrictions', [
      'Unconfirmed member opening inbox is prompted to activate profile.',
      'Restricted message actions are unavailable until confirmation.',
    ]);

    const context = await createIsolatedContext(browser, baseURL);
    const page = await context.newPage();

    try {
      const unconfirmed = createUser();
      await registerViaApi(context.request, unconfirmed);
      await signInViaApi(page, context.request, unconfirmed);
      await page.goto('/messages');

      await expect(page).toHaveURL(/\/messages/);
      await expect(
        page.getByText(/activate your profile by confirming your email/i),
      ).toBeVisible();

      await page.goto('/offer/host');
      const notice = page.getByRole('alertdialog', {
        name: /activate your profile/i,
      });
      await expect(
        notice.getByRole('heading', { name: /^(?:do not|don't) panic!$/i }),
      ).toBeVisible();
      await expect(
        notice.getByRole('link', { name: /email settings/i }),
      ).toHaveAttribute('href', '/profile/edit/account');
      await captureSection(notice, 'offer-activation-notice');
    } finally {
      await context.close();
    }
  });

  test('members cannot start using Gravatar', async ({
    page,
    request,
  }, testInfo) => {
    annotateFeature(testInfo, 'profile.edit-photo', [
      'Members cannot select Gravatar through photo settings or the profile API.',
    ]);
    await page.goto('/profile/edit/photo');
    await expect(
      page.getByRole('button', { name: 'Upload photo' }),
    ).toBeVisible();
    await expect(page.getByLabel('None', { exact: true })).toBeChecked();
    await expect(page.getByLabel('Gravatar', { exact: true })).toHaveCount(0);
    const rejected = await request.put('/api/users', {
      data: { avatarSource: 'gravatar' },
    });
    expect(rejected.status()).toBe(400);
    await page.reload();
    await expect(page.getByLabel('None', { exact: true })).toBeChecked();
  });

  test('existing Gravatar members can switch away but cannot resume', async ({
    page,
    request,
  }, testInfo) => {
    annotateFeature(testInfo, 'profile.edit-photo', [
      'Existing Gravatar members retain their images until switching away permanently.',
    ]);
    const member = createUser();
    await registerViaApi(request, member);
    await updateUserByUsername(member.username, {
      $set: { avatarSource: 'gravatar' },
    });
    await signInViaApi(page, request, member);
    const directRequests: string[] = [];
    await page.route('https://gravatar.com/**', route => {
      directRequests.push(route.request().url());
      return route.abort();
    });
    await page.route('**/api/users/*/avatar?*', route =>
      route.fulfill({ path: 'public/img/avatar-32.png' }),
    );
    await page.goto('/profile/edit/photo');
    await expect(page.getByLabel('Gravatar', { exact: true })).toBeChecked();
    await expect(page.locator('img.avatar-gravatar').first()).toHaveAttribute(
      'src',
      /^\/api\/users\/[^/]+\/avatar\?size=\d+$/,
    );
    expect(directRequests).toEqual([]);
    await expect(page.getByLabel('Gravatar', { exact: true })).toBeDisabled();
    const updated = await page.request.put('/api/users', {
      data: {
        tagline: 'A fictional transition note',
        avatarSource: 'gravatar',
      },
    });
    expect(updated.ok()).toBeTruthy();
    expect((await updated.json()).avatarSource).toBe('gravatar');
    await page.getByLabel('None', { exact: true }).click();
    await expect(page.getByRole('status')).toHaveText('Profile photo updated.');
    await expect(page.getByLabel('Gravatar', { exact: true })).toHaveCount(0);
    await page.reload();
    await expect(page.getByLabel('None', { exact: true })).toBeChecked();
    const rejected = await page.request.put('/api/users', {
      data: { avatarSource: 'gravatar' },
    });
    expect(rejected.status()).toBe(400);
  });

  test('profile edit "about" form is reachable', async ({ page }, testInfo) => {
    annotateFeature(testInfo, 'profile.edit-about', [
      'About edit form is reachable.',
      'Valid profile changes persist and are visible on profile view.',
      'Validation errors are visible for invalid content.',
    ]);

    await page.goto('/profile/edit');

    await expect(page).toHaveURL(/\/profile\/edit/);
    await expect(page.getByText(/describe yourself/i)).toBeVisible();
  });

  test('mobile profile edit navigation keeps white links and marks the active tab', async ({
    page,
    context,
    baseURL,
  }, testInfo) => {
    annotateFeature(testInfo, 'profile.edit-about', [
      'About edit form is reachable.',
    ]);
    await page.setViewportSize({ width: 375, height: 812 });
    for (const language of ['en', 'ar']) {
      await context.addCookies([
        { name: 'i18n', value: language, url: baseURL! },
      ]);
      await page.goto('/profile/edit');
      const toolbar = page.locator('.profile-edit-navbar-mobile');
      const links = toolbar.locator('a');
      await expect(toolbar).toBeVisible();
      await expect(links).toHaveCount(5);
      for (const link of await links.all()) {
        await expect(link).toHaveCSS('color', 'rgb(255, 255, 255)');
      }
      const active = toolbar.locator('a[aria-current="page"]');
      await expect(active).toHaveAttribute('href', '/profile/edit');
      await expect(active).toHaveCSS('background-color', 'rgb(15, 151, 121)');
      const photo = toolbar.locator('a[href="/profile/edit/photo"]');
      await photo.focus();
      await expect(photo).toHaveCSS('color', 'rgb(255, 255, 255)');
      await expect(photo).toHaveCSS('background-color', 'rgb(17, 167, 134)');
      await photo.click();
      await expect(toolbar.locator('a[aria-current="page"]')).toHaveAttribute(
        'href',
        '/profile/edit/photo',
      );
    }
  });

  test('language loading failure shows an accessible warning', async ({
    page,
  }, testInfo) => {
    annotateFeature(testInfo, 'profile.edit-about', [
      'About edit form is reachable.',
    ]);
    await page.route('**/api/languages?*', route =>
      route.fulfill({ status: 503, body: 'Unavailable' }),
    );
    await page.goto('/profile/edit');
    const warning = page
      .getByRole('alert')
      .filter({ hasText: 'Snap! Something went wrong.' });
    await expect(warning).toBeVisible();
    await expect(warning).toHaveAttribute('data-intent', 'warning');
    await expect(warning).toHaveCSS('background-color', 'rgb(255, 243, 205)');
    await expect(warning).toHaveCSS('color', 'rgb(102, 77, 3)');
    await expect(warning).toHaveCSS('border-color', 'rgb(255, 230, 156)');
    await expect(warning).toHaveCSS('border-radius', '6px');
    await expect(warning).toHaveCSS('padding', '16px');
    await expect(warning).toHaveCSS('margin-bottom', '16px');
  });

  test('an unexpected language response leaves the profile form editable', async ({
    page,
  }) => {
    const profile = await page.request.put('/api/users', {
      data: { languages: ['eng'], languageLevels: {} },
    });
    expect(profile.ok()).toBeTruthy();
    await page.route('**/api/languages?format=array', route =>
      route.fulfill({ json: { eng: 'English' } }),
    );

    await page.goto('/profile/edit');
    await expect(
      page
        .getByRole('alert')
        .filter({ hasText: 'Snap! Something went wrong.' }),
    ).toBeVisible();
    await expect(
      page.locator('input[aria-label="Add languages you speak."]'),
    ).toBeDisabled();
    await expect(
      page.getByRole('combobox', { name: 'Level for English' }),
    ).toBeVisible();

    await page.getByLabel('Short tagline').fill('Travelling by train');
    await page
      .getByRole('button', { name: 'Save', exact: true })
      .last()
      .click();
    await expect(page.getByRole('status')).toHaveText('Profile updated.');
  });

  test('profile language levels persist, display and can be cleared', async ({
    page,
  }, testInfo) => {
    annotateFeature(testInfo, 'profile.edit-about', [
      'Language levels persist and can be cleared.',
    ]);
    await page.request.put('/api/users', {
      data: { languages: ['eng', 'fre'], languageLevels: {} },
    });
    await page.goto('/profile/edit');
    await expect(page.getByText('English', { exact: true })).toBeVisible();
    await expect(page.getByText('French', { exact: true })).toBeVisible();
    await page
      .getByRole('combobox', { name: 'Level for English' })
      .selectOption('native');
    await page
      .getByRole('combobox', { name: 'Level for French' })
      .selectOption('basic');
    await page
      .getByRole('button', { name: 'Save', exact: true })
      .last()
      .click();
    await expect(page.getByRole('status')).toHaveText('Profile updated.');
    await page.reload();
    await expect(
      page.getByRole('combobox', { name: 'Level for English' }),
    ).toHaveValue('native');
    await page.goto('/profile/' + authenticatedMember!.username);
    await expect(page.getByText('English — Native')).toBeVisible();
    await expect(page.getByText('French — Basic')).toBeVisible();
    await page.goto('/profile/edit');
    await page
      .getByRole('combobox', { name: 'Level for English' })
      .selectOption('');
    await page
      .getByRole('button', { name: 'Save', exact: true })
      .last()
      .click();
    await expect(page.getByRole('status')).toHaveText('Profile updated.');
    await page.reload();
    await expect(
      page.getByRole('combobox', { name: 'Level for English' }),
    ).toHaveValue('');
    await expect(
      page.getByRole('combobox', { name: 'Level for French' }),
    ).toHaveValue('basic');
  });
  test('deprecated languages cannot be added to a profile', async ({
    page,
  }, testInfo) => {
    annotateFeature(testInfo, 'profile.edit-about', [
      'Deprecated languages cannot be added to a profile.',
    ]);

    const response = await page.request.get('/api/languages?format=array');
    expect(response.ok()).toBeTruthy();
    const languages: Array<{
      value: string;
      deprecated: boolean;
      label: string;
    }> = await response.json();
    expect(languages.find(({ value }) => value === 'enm')!.deprecated).toBe(
      true,
    );
    expect(
      languages.find(({ value }) => value === 'iso_639_3-lfn')!.deprecated,
    ).toBe(true);
    expect(languages.find(({ value }) => value === 'grc')!.deprecated).toBe(
      false,
    );
    expect(languages.find(({ value }) => value === 'lim')!.label).toBe(
      'Limburgish',
    );

    await page.goto('/profile/edit');
    const languageInput = page.locator(
      'input[aria-label="Add languages you speak."]',
    );
    await languageInput.click();
    await languageInput.fill('Middle English');
    await expect(
      page.getByText('No languages found; try typing something else.'),
    ).toBeVisible();
    await languageInput.fill('English');
    await expect(
      page.getByText('English', { exact: true }).last(),
    ).toBeVisible();

    await languageInput.fill('Limburgish');
    const suggestion = page.getByRole('option', {
      name: 'Limburgish',
      exact: true,
    });
    await expect(suggestion).toBeVisible();
    await captureSection(
      page.getByRole('listbox'),
      'profile-language-suggestions',
    );
    await suggestion.click();
    const languageField = page
      .locator('.form-group')
      .filter({ has: languageInput });
    await expect(
      languageField.getByText('Limburgish', { exact: true }),
    ).toBeVisible();
    await captureSection(languageField, 'profile-language-selection');

    const rejected = await page.request.put('/api/users', {
      data: { languages: ['enm'] },
    });
    expect(rejected.status()).toBe(400);
  });

  test('profile edit account page is reachable', async ({ page }, testInfo) => {
    annotateFeature(testInfo, 'account.details-update', [
      'Account edit page is reachable.',
      'Valid account details update persists.',
      'Invalid account details show validation errors.',
    ]);

    await page.goto('/profile/edit/account');

    await expect(page).toHaveURL(/\/profile\/edit\/account/);
    await expect(page).toHaveTitle(/Account - Trustroots/);
  });

  test('member can set email subscriptions independently', async ({
    page,
    request,
  }) => {
    const member = createUser();
    await registerViaApi(request, member);
    await signInViaApi(page, request, member);

    await page.goto('/profile/edit/account');
    const frequency = page.getByRole('group', {
      name: 'Emails when other members message you',
    });
    const immediate = frequency.getByRole('radio', {
      name: 'Individual emails for unread messages',
    });
    const daily = frequency.getByRole('radio', { name: 'One email per day' });
    const weekly = frequency.getByRole('radio', { name: 'One email per week' });
    const off = frequency.getByRole('radio', {
      name: 'No emails about messages',
    });
    const hosting = page.getByLabel('Hosting reminder emails');
    await expect(immediate).toBeChecked();
    await expect(daily).toBeVisible();
    await expect(weekly).toBeVisible();
    await expect(off).toBeVisible();
    await expect(hosting).toBeChecked();

    await weekly.click();
    await expect(weekly).toBeChecked();
    await hosting.click();
    await expect(hosting).not.toBeChecked();
    await page.reload();

    await expect(weekly).toBeChecked();
    await expect(hosting).not.toBeChecked();
    await off.click();
    await expect(off).toBeChecked();
  });

  test('member can view their own profile', async ({
    browser,
    baseURL,
  }, testInfo) => {
    annotateFeature(testInfo, 'profile.view-about', [
      'Own profile about tab loads.',
      'Other member profile about tab loads.',
      'Profile API returns public profile data.',
    ]);

    // Own profile is tied to the session user. Use an isolated context so the
    // viewed username always matches the signed-in member, even when other
    // specs mutate the shared authenticated storage state.
    const context = await createIsolatedContext(browser, baseURL);
    const page = await context.newPage();

    try {
      const member = createUser();
      await registerViaApi(context.request, member);
      await signInViaApi(page, context.request, member);

      const profileResponse = page.waitForResponse(
        response =>
          response.url().includes(`/api/users/${member.username}`) &&
          response.ok(),
      );

      await page.goto(`/profile/${member.username}`);
      await profileResponse;

      await expect(page).toHaveURL(new RegExp(`/profile/${member.username}`));
      await expect(page).toHaveTitle(/Profile - Trustroots/);
    } finally {
      await context.close();
    }
  });

  test('member can open photo editing from their placeholder avatar', async ({
    browser,
    baseURL,
  }, testInfo) => {
    annotateFeature(testInfo, 'profile.edit-photo', [
      'Own placeholder avatar links to photo editing.',
    ]);

    const context = await createIsolatedContext(browser, baseURL);
    const page = await context.newPage();

    try {
      const member = createUser();
      await registerViaApi(context.request, member);
      await signInViaApi(page, context.request, member);

      await page.goto(`/profile/${member.username}`);
      await page
        .locator('.profile-overview')
        .getByRole('link', { name: 'Edit profile photo' })
        .click();
      await expect(page).toHaveURL(/\/profile\/edit\/photo/);

      await page.setViewportSize({ width: 375, height: 700 });
      await page.goto(`/profile/${member.username}`);
      await page.getByRole('link', { name: 'Edit profile photo' }).click();
      await expect(page).toHaveURL(/\/profile\/edit\/photo/);
    } finally {
      await context.close();
    }
  });

  test('member can view a seeded host profile', async ({
    page,
    request,
  }, testInfo) => {
    annotateFeature(testInfo, 'profile.view-about', [
      'Own profile about tab loads.',
      'Other member profile about tab loads.',
      'Profile API returns public profile data.',
    ]);

    const host = SEEDED_MEMBERS[1];
    await signInViaApi(page, request, SEEDED_MEMBERS[0]);
    await page.goto(`/profile/${host.username}`);

    await expect(page).toHaveURL(new RegExp(`/profile/${host.username}`));
    await expect(
      page.locator('.profile-view .profile-username:visible'),
    ).toHaveText(`@${host.username}`);
  });

  test('profile edit locations page is reachable', async ({
    page,
  }, testInfo) => {
    annotateFeature(testInfo, 'profile.edit-locations', [
      'Locations edit form is reachable.',
      'Geocoding/map interactions are stubbed deterministically.',
      'Valid location changes persist.',
    ]);

    await page.goto('/profile/edit/locations');

    await expect(page).toHaveURL(/\/profile\/edit\/locations/);
    await expect(page.getByText(/where do you live/i)).toBeVisible();
  });

  test('statistics page loads for a signed in member', async ({
    browser,
    baseURL,
  }, testInfo) => {
    annotateFeature(testInfo, 'public.statistics', [
      'Statistics page loads for visitors.',
      'Statistics page loads for signed-in members.',
      'Public statistics API returns deterministic data.',
      'Signed-in members without an eligible contact see a general experience-writing encouragement.',
    ]);

    const context = await browser.newContext({ baseURL });
    const page = await context.newPage();

    try {
      await signInViaApi(page, context.request, SEEDED_MEMBERS[2]);
      await page.goto('/statistics');

      await expect(page).toHaveURL(/\/statistics/);
      await expect(page).toHaveTitle(/Statistics - Trustroots/);
      await expect(
        page.getByText(
          "Help make this picture more complete by sharing an experience from a member's profile.",
        ),
      ).toBeVisible();
    } finally {
      await context.close();
    }
  });

  test('statistics suggests an eligible contact and opens their experience form', async ({
    browser,
    baseURL,
  }, testInfo) => {
    annotateFeature(testInfo, 'public.statistics', [
      'Signed-in members can be encouraged to write an experience for an eligible confirmed contact.',
      'The personalised encouragement opens the suggested contact experience form.',
    ]);

    const context = await browser.newContext({ baseURL });
    const page = await context.newPage();

    try {
      await signInViaApi(page, context.request, SEEDED_MEMBERS[1]);
      await page.goto('/statistics');

      const contact = SEEDED_RELATIONSHIP_MEMBERS.alice;
      const suggestion = page.getByRole('link', {
        name: `Why not write some nice words about ${contact.firstName} ${contact.lastName}?`,
      });
      await expect(suggestion).toHaveAttribute(
        'href',
        `/profile/${contact.username}/experiences/new`,
      );

      await suggestion.click();
      await expect(page).toHaveURL(
        new RegExp(`/profile/${contact.username}/experiences/new`),
      );
      await expect(
        page.getByRole('heading', { name: 'How do you know them?' }),
      ).toBeVisible();
    } finally {
      await context.close();
    }
  });

  test('profile edit networks page is reachable', async ({
    page,
  }, testInfo) => {
    annotateFeature(testInfo, 'profile.edit-networks', [
      'Networks edit form is reachable.',
      'Invalid Nostr secret key is rejected.',
      'Valid npub is saved and shown on profile view.',
    ]);

    await page.goto('/profile/edit/networks');

    await expect(page).toHaveURL(/\/profile\/edit\/networks/);
    await expect(page.locator('#nostrNpub')).toBeVisible();
  });

  test('logged in member can browse circles while unconfirmed', async ({
    page,
  }, testInfo) => {
    annotateFeature(testInfo, 'circles.list', [
      'Circles list loads for signed-in members.',
    ]);

    await page.goto('/circles');
    await waitForTribesList(page);

    await expect(
      page.getByRole('heading', { name: 'Hitchhikers', exact: true }),
    ).toBeVisible();
  });

  test('regular members are turned away from admin tools', async ({
    page,
  }, testInfo) => {
    annotateFeature(testInfo, 'admin.dashboard', [
      'Regular member is denied access to admin tools.',
    ]);

    page.once('dialog', dialog => dialog.accept());

    await page.goto('/admin/search-users');

    await expect(page).toHaveURL(/\/volunteering/);
  });

  test('a member without a photo can open the photo editor from home', async ({
    page,
  }, testInfo) => {
    annotateFeature(testInfo, 'profile.edit-photo', [
      'Members without a photo can reach the photo editor from home.',
    ]);

    await page.goto('/');
    const link = page.getByRole('link', { name: 'Add a profile photo' });
    await expect(link).toBeInViewport();
    await captureSection(
      page.getByRole('note').filter({ has: link }),
      'home-profile-photo-link',
    );
    await link.click();

    await expect(page).toHaveURL(/\/profile\/edit\/photo/);
    await expect(page).toHaveTitle(/Edit profile photo - Trustroots/);
    await expect(page.getByText(/profile photo/i).first()).toBeVisible();
  });

  test('photo upload explains its limit before selection and rejects oversized files', async ({
    page,
  }, testInfo) => {
    annotateFeature(testInfo, 'profile.edit-photo', [
      'Photo upload guidance shows the configured limit before selection.',
      'Oversized photo selections are rejected before upload.',
    ]);
    await page.goto('/profile/edit/photo');
    const limit = await page.locator('input[type="file"]').evaluate(input => {
      const view = input.ownerDocument.defaultView;
      if (!view || !('settings' in view)) {
        throw new Error('Application settings are unavailable.');
      }
      const settings: unknown = view.settings;
      if (
        typeof settings !== 'object' ||
        settings === null ||
        !('maxUploadSize' in settings) ||
        typeof settings.maxUploadSize !== 'number'
      ) {
        throw new Error('The configured photo upload limit is missing.');
      }
      return settings.maxUploadSize;
    });
    const help = page.locator('#profile-photo-upload-help');
    await expect(help).toContainText('JPG, PNG or GIF. Maximum file size:');
    await expect(help).toContainText('Photos are automatically resized.');
    await expect(
      page.getByRole('button', { name: 'Upload photo' }),
    ).toHaveAttribute('aria-describedby', 'profile-photo-upload-help');
    const uploadRequests: Request[] = [];
    page.on('request', request => {
      if (request.url().includes('/api/users-avatar'))
        uploadRequests.push(request);
    });
    await page.locator('input[type="file"]').setInputFiles({
      name: 'oversized-photo.png',
      mimeType: 'image/png',
      buffer: Buffer.alloc(limit + 1),
    });
    const displayedSize = (await help.textContent())!.match(
      /Maximum file size: (.+?)\./,
    )![1]!;
    await expect(page.getByRole('status')).toHaveText(
      `Whoops, your file is too big. Please keep it up to ${displayedSize}.`,
    );
    expect(uploadRequests).toHaveLength(0);
  });

  test('member can upload a valid profile photo', async ({
    browser,
    baseURL,
  }, testInfo) => {
    annotateFeature(testInfo, 'profile.edit-photo', [
      'Valid upload succeeds through deterministic file processing.',
      'Photo upload controls show keyboard focus.',
      'Visible photo control opens the file chooser.',
      'Valid images upload when the browser omits their MIME type.',
    ]);

    const validAvatarPath = path.join(
      import.meta.dirname,
      '../../../../modules/users/tests/server/img/avatar.png',
    );
    const context = await createIsolatedContext(browser, baseURL);
    const page = await context.newPage();

    try {
      const member = createUser();
      await registerViaApi(context.request, member);
      await signInViaApi(page, context.request, member);

      await page.goto('/profile/edit/photo');
      const uploadButton = page.getByRole('button', { name: /upload photo/i });
      await expect(uploadButton).toBeVisible();

      await uploadButton.focus();
      await page.keyboard.press('Tab');
      await page.keyboard.press('Shift+Tab');
      await expect(uploadButton).toBeFocused();
      await expect(uploadButton).toHaveCSS('outline-style', 'solid');
      await expect(uploadButton).toHaveCSS('outline-width', '3px');

      const uploadResponse = page.waitForResponse(
        response =>
          response.url().includes('/api/users-avatar') && response.ok(),
      );
      const [fileChooser] = await Promise.all([
        page.waitForEvent('filechooser'),
        uploadButton.click(),
      ]);
      await fileChooser.setFiles(validAvatarPath);
      await uploadResponse;

      await expect(page.getByRole('status')).toContainText(
        'Profile photo updated.',
      );
      const untypedUploadResponse = page.waitForResponse(response =>
        response.url().includes('/api/users-avatar'),
      );
      await page.locator('input[type="file"]').evaluate(input => {
        const fileInput = input as HTMLInputElement;
        const view = fileInput.ownerDocument.defaultView!;
        const { File, DataTransfer } = view;
        const file = new File([fileInput.files![0]!], 'browser-photo.png', {
          type: '',
        });
        const transfer = new DataTransfer();
        transfer.items.add(file);
        fileInput.files = transfer.files;
        fileInput.dispatchEvent(new Event('change', { bubbles: true }));
      });
      expect((await untypedUploadResponse).status()).toBe(200);
    } finally {
      await context.close();
    }
  });

  test('invalid profile photo upload shows an error', async ({
    browser,
    baseURL,
  }, testInfo) => {
    annotateFeature(testInfo, 'profile.edit-photo', [
      'Invalid upload shows an error.',
    ]);

    const invalidAvatarPath = path.join(
      import.meta.dirname,
      '../../../../modules/users/tests/server/img/test-actually-pdf-looks-like-jpg.jpg',
    );
    const context = await createIsolatedContext(browser, baseURL);
    const page = await context.newPage();

    try {
      const member = createUser();
      await registerViaApi(context.request, member);
      await signInViaApi(page, context.request, member);

      await page.goto('/profile/edit/photo');
      const uploadButton = page.getByRole('button', { name: /upload photo/i });
      await expect(uploadButton).toBeVisible();
      const [fileChooser] = await Promise.all([
        page.waitForEvent('filechooser'),
        uploadButton.click(),
      ]);
      await fileChooser.setFiles(invalidAvatarPath);

      await expect(page.getByRole('status')).toContainText(
        'Sorry, we do not support this type of file.',
      );
    } finally {
      await context.close();
    }
  });

  test('avatar endpoint returns uploaded or fallback image', async ({
    browser,
    baseURL,
  }, testInfo) => {
    annotateFeature(testInfo, 'profile.edit-photo', [
      'Avatar endpoint returns uploaded or fallback image.',
    ]);

    const validAvatarPath = path.join(
      import.meta.dirname,
      '../../../../modules/users/tests/server/img/avatar.png',
    );
    const context = await createIsolatedContext(browser, baseURL);
    const page = await context.newPage();

    try {
      const member = createUser();
      const registered = await registerViaApi(context.request, member);
      await signInViaApi(page, context.request, member);

      const fallbackResponse = await page.request.get(
        `/api/users/${registered._id}/avatar?source=none`,
        { maxRedirects: 0 },
      );
      expect(fallbackResponse.status()).toBe(302);
      expect(fallbackResponse.headers().location).toContain('/img/avatar-');

      await page.goto('/profile/edit/photo');
      const uploadButton = page.getByRole('button', { name: /upload photo/i });
      const uploadResponse = page.waitForResponse(
        response =>
          response.url().includes('/api/users-avatar') && response.ok(),
      );
      const [fileChooser] = await Promise.all([
        page.waitForEvent('filechooser'),
        uploadButton.click(),
      ]);
      await fileChooser.setFiles(validAvatarPath);
      await uploadResponse;
      await expect(page.getByRole('status')).toContainText(
        'Profile photo updated.',
      );

      const savedProfileResponse = await page.request.get(
        `/api/users/${member.username}`,
      );
      expect(savedProfileResponse.ok()).toBeTruthy();
      const savedProfile = await savedProfileResponse.json();
      expect(savedProfile.avatarVersion).toMatch(/^[a-f0-9]{32}$/);

      const uploadedResponse = await page.request.get(
        `/api/users/${registered._id}/avatar?source=local`,
        { maxRedirects: 0 },
      );
      expect(uploadedResponse.status()).toBe(302);
      expect(uploadedResponse.headers().location).toContain(
        `/uploads-profile/${registered._id}/avatar/${savedProfile.avatarVersion}/`,
      );
    } finally {
      await context.close();
    }
  });

  test('navigation page lists member shortcuts', async ({ page }, testInfo) => {
    annotateFeature(testInfo, 'public.navigation', [
      'Member navigation page loads.',
      'Navigation lists the expected member shortcuts.',
      'Navigation links to public statistics.',
      'Navigation links to safety guidance.',
      'Sign out action clears the session.',
    ]);

    await page.goto('/navigation');

    await expect(page).toHaveURL(/\/navigation/);
    await expect(page).toHaveTitle(/Navigation - Trustroots/);
    const shortcutLinks = page.locator('.list-group.container-spacer');
    await captureSection(shortcutLinks, 'member-navigation-shortcuts');

    await expect(
      shortcutLinks.locator('.page-navigation-profile', {
        hasText: /view your profile/i,
      }),
    ).toBeVisible();
    await expect(
      shortcutLinks.locator('a[href="/profile/edit"]', {
        hasText: /edit profile/i,
      }),
    ).toBeVisible();
    await expect(
      shortcutLinks.locator('a[href="/search/members"]', {
        hasText: /find people/i,
      }),
    ).toBeVisible();
    await expect(page.locator('.list-group a[href="/statistics"]')).toHaveText(
      'Statistics',
    );
    await expect(page.locator('.list-group a[href="/safety"]')).toHaveText(
      'Safety',
    );
  });

  test('member can sign out', async ({ browser, baseURL }, testInfo) => {
    annotateFeature(testInfo, 'public.navigation', [
      'Member navigation page loads.',
      'Navigation lists the expected member shortcuts.',
      'Navigation links to public statistics.',
      'Navigation links to safety guidance.',
      'Sign out action clears the session.',
    ]);

    annotateFeature(testInfo, 'auth.signout', [
      'Sign out endpoint clears the session.',
      'Browser lands on the homepage after sign out.',
    ]);

    // Sign out tears down the session, so run it against a throwaway account in
    // an isolated context. That keeps the shared authenticated session intact
    // for the other tests in this file when they run in parallel.
    const context = await createIsolatedContext(browser, baseURL);
    const page = await context.newPage();

    try {
      const throwaway = createUser();
      await registerViaApi(context.request, throwaway);
      await page.goto('/');
      const sameOriginSigninStatus = await page.evaluate(
        async ({ username, password }) => {
          const response = await fetch('/api/auth/signin', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ username, password }),
          });
          return response.status;
        },
        { username: throwaway.username, password: throwaway.password },
      );
      expect(sameOriginSigninStatus).toBe(200);

      const crossOriginSignout = await context.request.post(
        '/api/auth/signout',
        {
          headers: {
            Origin: 'https://attacker.example',
            'Content-Type': 'application/json',
          },
          data: {},
        },
      );
      expect(crossOriginSignout.status()).toBe(403);

      const originlessFormSignout = await context.request.post(
        '/api/auth/signout',
        { form: {} },
      );
      expect(originlessFormSignout.status()).toBe(403);

      const getSignout = await context.request.get('/api/auth/signout');
      expect(getSignout.status()).toBe(405);

      await page.goto('/profile/edit/account');
      await expect(page).toHaveURL(/\/profile\/edit\/account/);

      await page.getByRole('button', { name: 'Profile menu' }).click();
      const signoutRequest = page.waitForRequest('**/api/auth/signout');
      await page.getByRole('button', { name: 'Sign out', exact: true }).click();
      expect((await signoutRequest).method()).toBe('POST');
      await expect(page).toHaveURL(/\/$/);

      await page.goto('/messages');
      await expect(page).toHaveURL(/\/signin/);
    } finally {
      await context.close();
    }
  });
});
