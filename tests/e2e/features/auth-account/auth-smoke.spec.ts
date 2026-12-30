import { MongoClient } from 'mongodb';
import type { Page } from '@playwright/test';
import config from '../../support/app-config.mts';
import crypto from 'node:crypto';
import {
  annotateFeature,
  captureSection,
  test,
  expect,
} from '../../support/fixtures.mts';

import {
  SEEDED_MEMBERS,
  createUser,
  registerViaApi,
  signOut,
  signUp,
  signIn,
} from '../../support/helpers.mts';

import {
  updateUserByUsername,
  findUserByUsername,
  removeUserByUsername,
} from '../../support/db.mts';
import * as nip19 from 'nostr-tools/nip19';

const user = createUser();

async function signInExisting(
  page: Page,
  usernameOrEmail: string,
): Promise<void> {
  await page.goto('/signin');
  await page.locator('#username').fill(usernameOrEmail);
  await page.locator('#password').fill(user.password);
  const signinResponse = page.waitForResponse(response =>
    response.url().endsWith('/api/auth/signin'),
  );
  await page.getByRole('button', { name: /login/i }).click();
  const cookie = (await (await signinResponse).allHeaders())['set-cookie'];
  expect(cookie).toMatch(/HttpOnly/);
  expect(cookie).toMatch(/SameSite=Lax/i);
  await expect(page).toHaveURL(/\/search/);
}

test.describe.serial('authentication smoke', () => {
  test.beforeAll(async ({ request }) => {
    await registerViaApi(request, user);
  });

  test('anonymous visits do not create a session cookie', async ({
    request,
  }, testInfo) => {
    annotateFeature(testInfo, 'auth.signin', [
      'Uninitialised anonymous requests do not create a stored browser session.',
    ]);

    const response = await request.get('/', { headers: { Cookie: '' } });

    expect(response.status()).toBe(200);
    expect((await response.headers())['set-cookie']).toBeUndefined();
  });

  test('homepage loads and exposes authentication entry points', async ({
    page,
  }, testInfo) => {
    annotateFeature(testInfo, 'public.home', [
      'Homepage loads for visitors.',
      'Sign in and sign up entry points are visible.',
      'Homepage footer links to public statistics.',
      'Homepage footer links to safety guidance.',
      'Optional circle/tribe query parameters do not break the page.',
    ]);

    await page.goto('/');

    await expect(page).toHaveTitle(/Trustroots/);
    await expect(page.locator('a[href="/signup"]').first()).toBeVisible();
    await expect(page.locator('a[href="/signin"]').first()).toBeVisible();
    await expect(
      page.locator('.home-footer-pages a[href="/statistics"]'),
    ).toHaveText('Statistics');
    await expect(
      page.locator('.home-footer-pages a[href="/safety"]'),
    ).toHaveText('Safety');
  });

  test('signup submits a unique user through the UI', async ({
    page,
  }, testInfo) => {
    annotateFeature(testInfo, 'auth.signup', [
      'Signup form validates required fields.',
      'Signup succeeds for a unique user.',
      'Signup can preload suggested circles from the tribe query parameter.',
    ]);

    const signupUser = createUser();

    await page.route('**/api/auth/signup', async route => {
      const payload = route.request().postDataJSON();

      expect(payload).toMatchObject({
        ageConfirmed: true,
        email: signupUser.email,
        firstName: signupUser.firstName,
        lastName: signupUser.lastName,
        password: signupUser.password,
      });

      await route.fulfill({
        contentType: 'application/json',
        body: JSON.stringify({
          _id: 'e2e-signup-user',
          displayName: `${signupUser.firstName} ${signupUser.lastName}`,
          email: signupUser.email,
          firstName: signupUser.firstName,
          lastName: signupUser.lastName,
          public: false,
          username: signupUser.username,
        }),
      });
    });

    await signUp(page, signupUser);
  });

  test('signup succeeds without a surname and shows a clean profile name', async ({
    page,
  }, testInfo) => {
    annotateFeature(testInfo, 'auth.signup', [
      'Signup succeeds when the optional last name is empty.',
      'A member without a surname has a clean display name.',
    ]);

    const signupUser = createUser({ lastName: '' });
    await signUp(page, signupUser);

    const stored = await findUserByUsername(signupUser.username);
    expect(stored?.firstName).toBe(signupUser.firstName);
    expect(stored?.lastName || '').toBe('');
    expect(stored?.displayName).toBe(signupUser.firstName);

    await page.goto(`/profile/${signupUser.username}`);
    await expect(
      page.locator('.profile-name:visible').getByText(signupUser.firstName, {
        exact: true,
      }),
    ).toBeVisible();
  });

  test('member can clear their surname and keep a clean profile name', async ({
    page,
    request,
  }, testInfo) => {
    annotateFeature(testInfo, 'profile.edit-about', [
      'Members can clear an existing surname.',
      'A cleared surname is saved and omitted from the display name.',
    ]);

    const member = createUser();
    await registerViaApi(request, member);
    await signIn(page, member);
    await page.goto('/profile/edit');
    await page.locator('#lastname').fill('');

    const saveResponse = page.waitForResponse(
      response =>
        response.url().endsWith('/api/users') &&
        response.request().method() === 'PUT',
    );
    await page
      .getByRole('button', { name: 'Save', exact: true })
      .first()
      .click();
    expect((await saveResponse).ok()).toBeTruthy();
    await expect(
      page.getByText('Profile updated.', { exact: true }),
    ).toBeVisible();

    const stored = await findUserByUsername(member.username);
    expect(stored?.lastName || '').toBe('');
    expect(stored?.displayName).toBe(member.firstName);

    await page.goto(`/profile/${member.username}`);
    await expect(
      page.locator('.profile-name:visible').getByText(member.firstName, {
        exact: true,
      }),
    ).toBeVisible();
  });

  test('signup requires adult confirmation and saves separate experience answers', async ({
    page,
  }, testInfo) => {
    annotateFeature(testInfo, 'auth.signup', [
      'Signup requires explicit adult confirmation.',
      'New members can give different hosting and staying experience answers.',
    ]);
    const member = createUser();
    await page.setViewportSize({ width: 375, height: 667 });
    await page.goto('/signup');
    const confirmation = page.getByRole('checkbox', {
      name: 'I am 18 years old or older.',
    });
    await expect(confirmation).not.toBeChecked();
    await page.locator('#firstName').fill(member.firstName);
    await page.locator('#lastName').fill(member.lastName);
    await page.locator('#email').fill(member.email);
    await page.locator('#username').fill(` ${member.username} `);
    await page.locator('#username').blur();
    await expect(page.locator('#username')).toHaveValue(member.username);
    // Simulate a password manager that fills the DOM without a change event.
    await page
      .locator('#password')
      .evaluate((input: HTMLInputElement, password) => {
        input.value = password;
      }, member.password);
    const experience = page.getByRole('group', {
      name: 'Hospitality exchange experience',
    });
    const hosting = experience.getByRole('combobox', {
      name: 'How much experience do you have hosting people you haven’t met before?',
    });
    const staying = experience.getByRole('combobox', {
      name: 'How much experience do you have staying with people you haven’t met before?',
    });
    await expect(hosting).toHaveValue('');
    await expect(staying).toHaveValue('');
    await expect(staying.locator('option[value="none"]')).toHaveText(
      'No experience yet',
    );
    await hosting.selectOption({ label: 'No experience yet' });
    await staying.selectOption({ label: 'A few times' });
    await captureSection(experience, 'signup-hospitality-experience');
    await expect(
      page.getByRole('button', { name: 'Please fill in the form' }),
    ).toBeDisabled();
    expect(await findUserByUsername(member.username)).toBeNull();
    const reminder = page.getByRole('link', {
      name: 'Confirm that you are 18 or older.',
    });
    await expect(reminder).toBeVisible();
    await captureSection(
      page.locator('.signup-next'),
      'signup-mobile-reminder',
    );
    await reminder.click();
    await expect(confirmation).toBeFocused();
    await confirmation.check();
    await expect(page.getByRole('button', { name: 'Next' })).toBeEnabled();
    await confirmation.uncheck();
    await expect(
      page.getByRole('button', { name: 'Please fill in the form' }),
    ).toBeDisabled();
    await confirmation.check();
    const responsePromise = page.waitForResponse(response =>
      response.url().endsWith('/api/auth/signup'),
    );
    await page.getByRole('button', { name: 'Next' }).click();
    const response = await responsePromise;
    expect(response.request().postDataJSON().ageConfirmed).toBe(true);
    expect(response.ok()).toBeTruthy();
    await expect(page.getByRole('button', { name: 'Skip' })).toBeVisible();
    const stored = await findUserByUsername(member.username);
    expect(stored?.username).toBe(member.username);
    expect(stored?.ageConfirmed).toBeUndefined();
    expect(stored?.hostingExperience).toBe('none');
    expect(stored?.stayingExperience).toBe('few');
  });

  test('signup uses the Trustroots primary colour', async ({
    page,
  }, testInfo) => {
    annotateFeature(testInfo, 'auth.signup', [
      'Signup form validates required fields.',
    ]);

    await page.goto('/signup');
    await captureSection(
      page.locator('.signup-form-step:visible'),
      'signup-desktop',
    );
    await expect(
      page.getByRole('button', { name: 'Please fill in the form' }),
    ).toBeDisabled();
    await expect(
      page.getByRole('button', { name: 'Please fill in the form' }),
    ).toHaveCSS('background-color', 'rgb(18, 181, 145)');
  });

  test('UI signup creates an account that can sign in with username and email', async ({
    page,
  }, testInfo) => {
    annotateFeature(testInfo, 'auth.signup', [
      'Signup succeeds for a unique user.',
    ]);

    const member = createUser();
    await signUp(page, member);
    await signOut(page);
    await signInExisting(page, member.username);
    await signOut(page);
    await signInExisting(page, member.email);
  });

  test('signup rejects reserved service names', async ({
    page,
    request,
  }, testInfo) => {
    annotateFeature(testInfo, 'auth.signup', [
      'Signup form validates required fields.',
    ]);
    const member = createUser();
    await page.goto('/signup');
    await page.locator('#firstName').fill(member.firstName);
    await page.locator('#lastName').fill(member.lastName);
    await page.locator('#email').fill(member.email);
    await page.locator('#password').fill(member.password);
    await page.getByLabel('I am 18 years old or older.').check();
    const validationResponse = page.waitForResponse(
      response =>
        response.url().endsWith('/api/auth/signup/validate') &&
        response.request().postDataJSON().username === 'nostr',
    );
    await page.locator('#username').fill('nostr');
    await page.locator('#username').blur();
    expect(await (await validationResponse).json()).toMatchObject({
      valid: false,
      message: 'Username is not available.',
    });
    await expect(
      page.getByText('Username is not available.', { exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole('button', { name: 'Please fill in the form' }),
    ).toBeDisabled();
    const rejected = await request.post('/api/auth/signup', {
      data: {
        ageConfirmed: true,
        ...member,
        username: 'nostr',
      },
    });
    expect(rejected.status()).toBe(400);
    await page.locator('#username').fill(member.username);
    await page.locator('#username').blur();
    await expect(page.getByRole('button', { name: 'Next' })).toBeEnabled();
  });

  test('signup explains underscores and waits for username validation', async ({
    page,
    request,
  }, testInfo) => {
    annotateFeature(testInfo, 'auth.signup', [
      'Signup form validates required fields.',
    ]);
    const member = createUser();
    let releaseValidation!: () => void;
    const validationGate = new Promise<void>(resolve => {
      releaseValidation = () => resolve();
    });
    await page.route('**/api/auth/signup/validate', async route => {
      await validationGate;
      await route.continue();
    });
    await page.goto('/signup');
    await page.locator('#firstName').fill(member.firstName);
    await page.locator('#lastName').fill(member.lastName);
    await page.locator('#email').fill(member.email);
    await page.locator('#password').fill(member.password);
    await page.getByLabel('I am 18 years old or older.').check();
    await page.locator('#username').fill('sample_member');
    await expect(
      page.getByRole('button', { name: 'Please fill in the form' }),
    ).toBeDisabled();
    await page.locator('#username').blur();
    await expect(
      page
        .getByText(
          'Use 3–34 letters and numbers, including at least one letter.',
        )
        .first(),
    ).toBeVisible();
    const rejected = await request.post('/api/auth/signup', {
      data: {
        ageConfirmed: true,
        ...member,
        username: 'sample_member',
      },
    });
    expect(rejected.status()).toBe(400);
    expect((await rejected.json()).message).toContain(
      'Use 3–34 letters and numbers, including at least one letter.',
    );
    await page.locator('#username').fill(member.username);
    try {
      await expect(
        page.getByRole('button', { name: 'Checking username…' }),
      ).toBeDisabled();
    } finally {
      releaseValidation();
    }
    await expect(page.getByRole('button', { name: 'Next' })).toBeEnabled();
  });

  test('signup selection rejects punctuation and digits-only input consistently', async ({
    page,
    request,
  }, testInfo) => {
    annotateFeature(testInfo, 'auth.signup', [
      'Signup form validates required fields.',
    ]);
    const member = createUser();
    await page.goto('/signup');
    await page.locator('#firstName').fill(member.firstName);
    await page.locator('#lastName').fill(member.lastName);
    await page.locator('#email').fill(member.email);
    await page.locator('#password').fill(member.password);
    await page.getByLabel('I am 18 years old or older.').check();
    for (const username of [
      'sample_member',
      'sample-member',
      'sample.member',
      '123456',
    ]) {
      await page.locator('#username').fill(username);
      await expect(
        page.getByRole('button', { name: 'Please fill in the form' }),
      ).toBeDisabled();
      const availability = await request.post('/api/auth/signup/validate', {
        data: { username },
      });
      expect((await availability.json()).valid).toBe(false);
      expect(
        (
          await request.post('/api/auth/signup', {
            data: {
              ageConfirmed: true,
              ...member,
              username,
            },
          })
        ).status(),
      ).toBe(400);
    }
    const uppercase = { ...member, username: member.username.toUpperCase() };
    await signUp(page, uppercase);
    expect((await findUserByUsername(member.username))!.username).toBe(
      member.username,
    );
  });

  for (const legacyKind of [
    'underscore',
    'hyphen',
    'dot',
    'digits',
    'reserved',
  ]) {
    test(
      'existing ' +
        legacyKind +
        ' username survives saves and can change under the new policy',
      async ({ page, request }, testInfo) => {
        annotateFeature(testInfo, 'auth.signin', [
          'Username sign in succeeds.',
        ]);
        const member = createUser();
        await registerViaApi(request, member);
        const legacyUsernames: Record<typeof legacyKind, string> = {
          underscore: `old_${member.username}`,
          hyphen: `old-${member.username}`,
          dot: `old.${member.username}`,
          digits: member.username.slice(3),
          reserved: 'nostr',
        };
        const legacyUsername = legacyUsernames[legacyKind];
        const publicKey = crypto.randomBytes(32).toString('hex');
        await updateUserByUsername(member.username, {
          $set: {
            username: legacyUsername,
            public: true,
            nostrNpub: nip19.npubEncode(publicKey),
            created: new Date('2020-01-01'),
          },
        });
        await page.context().clearCookies();
        await signIn(page, { ...member, username: legacyUsername });
        await page.goto('/profile/edit/account');
        await expect(
          page.getByText(/Your current username can stay/),
        ).toBeVisible();
        const saved = await page.request.put('/api/users', {
          data: {
            username: ` ${legacyUsername.toUpperCase()} `,
            lastName: 'River',
          },
        });
        expect(saved.ok()).toBeTruthy();
        expect((await saved.json()).username).toBe(legacyUsername);
        expect(
          (await findUserByUsername(legacyUsername))!.usernameUpdated,
        ).toBeUndefined();
        expect(
          (await page.request.get('/api/users/' + legacyUsername)).ok(),
        ).toBeTruthy();
        const identity = await page.request.get(
          '/.well-known/nostr.json?name=' + legacyUsername,
        );
        expect((await identity.json()).names[legacyUsername]).toBe(publicKey);
        for (const username of [
          false,
          0,
          true,
          null,
          [],
          {},
          'invalid_member',
          '123456',
        ]) {
          expect(
            (
              await page.request.put('/api/users', { data: { username } })
            ).status(),
          ).toBe(400);
        }
        expect(
          (await findUserByUsername(legacyUsername))!.usernameUpdated,
        ).toBeUndefined();
        const newUsername = `new${member.username}`;
        await page.locator('#username').fill(newUsername.toUpperCase());
        const change = page.waitForResponse(
          response =>
            response.url().endsWith('/api/users') &&
            response.request().method() === 'PUT',
        );
        await page
          .getByRole('button', { name: 'Change username', exact: true })
          .click();
        expect((await change).ok()).toBeTruthy();
        await expect(
          page.getByText('Username updated.', { exact: true }),
        ).toBeVisible();
        const changed = (await findUserByUsername(newUsername))!;
        expect(changed.usernameUpdated).toBeTruthy();
        expect(
          (
            await page.request.put('/api/users', {
              data: { username: `again${member.username}` },
            })
          ).status(),
        ).toBe(403);
        expect(
          (await findUserByUsername(newUsername))!.usernameUpdated!.getTime(),
        ).toBe(changed.usernameUpdated!.getTime());
        await removeUserByUsername(newUsername);
      },
    );
  }

  test('signed out user can sign in with username', async ({
    page,
  }, testInfo) => {
    annotateFeature(testInfo, 'auth.signin', ['Username sign in succeeds.']);

    await signOut(page);
    await signInExisting(page, user.username);
  });

  test('signed out user can sign in with email', async ({ page }, testInfo) => {
    annotateFeature(testInfo, 'auth.signin', ['Email sign in succeeds.']);

    await signOut(page);
    await signInExisting(page, user.email);
  });

  test('sign-in continues to the protected destination', async ({
    page,
  }, testInfo) => {
    annotateFeature(testInfo, 'auth.signin', [
      'Continue query redirects to the original protected destination.',
    ]);
    annotateFeature(testInfo, 'auth.protected-route-redirect', [
      'Protected routes preserve their path and query when redirecting to sign in.',
    ]);

    await signOut(page);
    await page.goto('/messages?filter=unread');
    await expect(page).toHaveURL(
      /\/signin\?continue=true&returnTo=%2Fmessages%3Ffilter%3Dunread/,
    );

    const confirmedMember = SEEDED_MEMBERS[0];
    await page.locator('#username').fill(confirmedMember.username);
    await page.locator('#password').fill(confirmedMember.password);
    await page.getByRole('button', { name: /sign in to continue/i }).click();

    await expect(page).toHaveURL(/\/messages\?filter=unread/);
  });
});

test('sign-in fields and password toggle work on desktop, mobile and RTL', async ({
  page,
  baseURL,
}) => {
  for (const { name, width, direction } of [
    { name: 'desktop', width: 1280, direction: 'ltr' },
    { name: 'mobile', width: 390, direction: 'ltr' },
    { name: 'mobile-rtl', width: 390, direction: 'rtl' },
  ]) {
    await page.setViewportSize({ width, height: 900 });
    if (direction === 'rtl') {
      await page
        .context()
        .addCookies([{ name: 'i18n', value: 'ar', url: baseURL! }]);
    }
    await page.goto('/signin');
    await expect(page.locator('html')).toHaveAttribute('dir', direction);

    const username = page.getByLabel('Email or username');
    const password = page.getByLabel('Password', { exact: true });
    const toggle = page.getByRole('button', {
      name: 'Toggle password visibility',
    });
    await expect(username).toHaveCSS('height', '46px');
    await expect(password).toHaveCSS('height', '46px');
    await expect(toggle).toHaveCSS('height', '46px');
    const [fieldBox, toggleBox] = await Promise.all([
      password.boundingBox(),
      toggle.boundingBox(),
    ]);
    expect(fieldBox!.y).toBeCloseTo(toggleBox!.y, 0);
    expect(toggleBox!.x > fieldBox!.x).toBe(direction === 'ltr');

    await captureSection(page.locator('form'), `signin-${name}`);

    await password.fill('example-password');
    await toggle.focus();
    await toggle.press('Space');
    await expect(password).toHaveAttribute('type', 'text');
    await expect(password).toHaveValue('example-password');
    await expect(toggle).toBeFocused();
    await toggle.press('Space');
    await expect(password).toHaveAttribute('type', 'password');
  }
});

test('sign-in returns 429 with Retry-After after repeated attempts', async ({
  request,
}, testInfo) => {
  annotateFeature(testInfo, 'auth.signin', [
    'Repeated sign-in attempts are limited for a client and account pair.',
    'Limited requests include a Retry-After header.',
  ]);

  const attemptedAccount = createUser();
  const policy = config.targetedRequestLimits.signin;
  const now = Date.now();
  const windowStart = Math.floor(now / policy.windowMs) * policy.windowMs;
  const clientIp = '203.0.113.64';
  const dimension = 'ip-and-identity';
  const identity = JSON.stringify([
    clientIp,
    attemptedAccount.username.toLowerCase(),
  ]);
  const key = crypto
    .createHmac('sha256', config.sessionSecret)
    .update(JSON.stringify(['signin', dimension, identity, windowStart]))
    .digest('hex');
  const mongo = await new MongoClient(config.db.uri).connect();
  try {
    await mongo
      .db()
      .collection('requestlimits')
      .insertOne({
        key,
        count: policy.identityLimit,
        expiresAt: new Date(windowStart + policy.windowMs),
      });
  } finally {
    await mongo.close();
  }

  const limited = await request.post('/api/auth/signin', {
    headers: { '!~Passenger-Client-Address': clientIp },
    data: {
      username: attemptedAccount.username,
      password: attemptedAccount.password,
    },
  });
  expect(limited.status()).toBe(429);
  expect(limited.headers()['retry-after']).toMatch(/^\d+$/);
});
