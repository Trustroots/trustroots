import { annotateFeature, expect, test } from '../../support/fixtures.mts';
import type { Page, Request } from '@playwright/test';
import { ObjectId } from 'mongodb';

import {
  SEEDED_ADMIN,
  SEEDED_MEMBERS,
  createIsolatedContext,
  createUser,
  registerViaApi,
  signInViaApi,
} from '../../support/helpers.mts';
import {
  findUserByUsername,
  updateUserByUsername,
  type UserDocument,
  withE2eDb,
} from '../../support/db.mts';

async function assertMemberProfileCleanup(
  page: Page,
  member: Pick<UserDocument, '_id' | 'username'> & {
    displayName?: string;
  },
): Promise<void> {
  await expect(
    page.getByRole('heading', {
      level: 3,
      name: `${member.username}: ${member.displayName}`,
      exact: true,
    }),
  ).toBeVisible();
  const originalViewport = page.viewportSize();
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 844 });
    // Wait for React to swap the menu before measuring both rows.
    await expect(
      width < 992
        ? page.getByRole('combobox', { name: 'Admin menu' })
        : page.locator('.admin-nav-groups'),
    ).toBeVisible();
    const heading = await page
      .getByRole('heading', {
        level: 3,
        name: `${member.username}: ${member.displayName}`,
        exact: true,
      })
      .boundingBox();
    const actions = await page.locator('.admin-user-actions').boundingBox();
    expect(heading).not.toBeNull();
    expect(actions).not.toBeNull();
    expect(actions!.y).toBeGreaterThanOrEqual(heading!.y + heading!.height);
    const buttons = await page
      .locator('.admin-user-actions [data-slot="button"]')
      .all();
    for (const button of buttons) {
      const box = await button.boundingBox();
      expect(box).not.toBeNull();
      expect(box!.x).toBeGreaterThanOrEqual(0);
      expect(box!.x + box!.width).toBeLessThanOrEqual(width);
    }
  }
  await page.setViewportSize(originalViewport!);
  await expect(page.getByText(/Member report card/i)).toHaveCount(0);
  await expect(
    page.getByRole('heading', { name: 'Role management' }),
  ).toHaveCount(0);
  await expect(
    page.getByRole('searchbox', { name: 'Member username, email or ID' }),
  ).toHaveCount(0);
  await expect(page.getByText(String(member._id), { exact: true })).toHaveCount(
    0,
  );
  await expect(
    page.locator('#roles li').filter({ hasText: /^user$/ }),
  ).toHaveCount(0);

  const welcomeButton = page
    .locator('.admin-user-actions')
    .getByRole('button', { name: /^(Make|Remove) greeter$/ });
  await expect(welcomeButton).toHaveAttribute(
    'aria-describedby',
    'welcome-team-role-description',
  );
  await welcomeButton.focus();
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Tab');
  await expect(welcomeButton).toBeFocused();
  await expect(page.getByRole('tooltip')).toHaveText(
    'Greeters can view acquisition stories and see members who blocked their account.',
  );
  const welcomeTooltip = page.getByRole('tooltip', { includeHidden: true });
  await page.keyboard.press('Escape');
  await expect(welcomeTooltip).toBeHidden();
  await expect(welcomeButton).toBeFocused();
  await welcomeButton.blur();

  await welcomeButton.hover();
  await expect(welcomeTooltip).toBeVisible();
  await expect(welcomeTooltip).toHaveText(
    'Greeters can view acquisition stories and see members who blocked their account.',
  );
  await page.mouse.move(0, 0);
  await expect(welcomeTooltip).toBeHidden();

  let roleChangeRequests = 0;
  const onRequest = (request: Request) => {
    if (
      request.method() === 'POST' &&
      request.url().includes('/api/admin/user/change-role')
    ) {
      roleChangeRequests += 1;
    }
  };
  page.on('request', onRequest);
  try {
    const controls = page.locator(
      '.admin-user-actions button:enabled, #roles button:enabled',
    );
    const count = await controls.count();
    expect(count).toBeGreaterThan(0);
    for (let index = 0; index < count; index += 1) {
      await controls.nth(index).click();
      const dialog = page.getByRole('dialog');
      await expect(dialog).toBeVisible();
      expect(await dialog.innerText()).toContain(member.username);
      await dialog.getByRole('button', { name: 'Cancel' }).click();
    }
    await page.waitForTimeout(100);
    expect(roleChangeRequests).toBe(0);
  } finally {
    page.off('request', onRequest);
  }
}

test.describe('admin role and audit feature coverage', () => {
  test.beforeEach(async ({ page, request }) => {
    await signInViaApi(page, request, SEEDED_ADMIN);
  });

  test('role changes revoke prior sessions while repeated no-op role requests do not', async ({
    browser,
    baseURL,
    page,
  }, testInfo) => {
    annotateFeature(testInfo, 'admin.change-role', [
      'Actual role changes invalidate sessions established before the change.',
      'Repeating a role assignment with no effect does not invalidate sessions.',
    ]);

    const member = createUser();
    const memberContext = await createIsolatedContext(browser, baseURL);
    try {
      await registerViaApi(memberContext.request, member);
      const target = (await findUserByUsername(member.username))!;

      const grantVolunteer = await page.request.post(
        '/api/admin/user/change-role',
        { data: { id: String(target._id), role: 'volunteer' } },
      );
      expect(grantVolunteer.ok()).toBeTruthy();

      const memberPage = await memberContext.newPage();
      await signInViaApi(memberPage, memberContext.request, member);
      expect(
        (await memberContext.request.get('/api/users/export')).ok(),
      ).toBeTruthy();

      const repeatVolunteer = await page.request.post(
        '/api/admin/user/change-role',
        { data: { id: String(target._id), role: 'volunteer' } },
      );
      expect(repeatVolunteer.ok()).toBeTruthy();
      expect(
        (await memberContext.request.get('/api/users/export')).ok(),
      ).toBeTruthy();

      const grantWelcomeTeam = await page.request.post(
        '/api/admin/user/change-role',
        { data: { id: String(target._id), role: 'welcome-team' } },
      );
      expect(grantWelcomeTeam.ok()).toBeTruthy();
      expect(
        (await memberContext.request.get('/api/users/export')).status(),
      ).toBe(403);
    } finally {
      await memberContext.close();
    }
  });

  test('administrator can grant and revoke limited greeter access', async ({
    page,
    browser,
    baseURL,
  }, testInfo) => {
    annotateFeature(testInfo, 'admin.change-role', [
      'Administrator grants and revokes greeter status.',
    ]);
    annotateFeature(testInfo, 'admin.acquisition-stories', [
      'Greeters can view stories without other administrator access.',
    ]);
    const member = createUser();
    const memberContext = await browser.newContext({ baseURL });
    try {
      await registerViaApi(memberContext.request, member);
      const target = (await findUserByUsername(member.username))!;
      const memberPage = await memberContext.newPage();
      await signInViaApi(memberPage, memberContext.request, member);
      expect(
        (
          await memberContext.request.post('/api/admin/acquisition-stories', {
            headers: { 'X-Trustroots-Request': '1' },
          })
        ).status(),
      ).toBe(403);
      expect(
        (
          await memberContext.request.post('/api/admin/user/change-role', {
            data: { id: String(target._id), role: 'welcome-team' },
          })
        ).status(),
      ).toBe(403);
      await page.goto(`/admin/user?id=${target._id}`);
      await page
        .getByRole('button', { name: 'Make greeter', exact: true })
        .click();
      await page
        .getByRole('dialog')
        .getByRole('button', { name: 'Make greeter', exact: true })
        .click();
      await expect(
        page.getByRole('button', {
          name: 'Remove greeter',
          exact: true,
        }),
      ).toBeVisible();
      member.roles = ['user', 'welcome-team'];
      await signInViaApi(memberPage, memberContext.request, member);
      await memberPage.goto('/admin/acquisition-stories');
      await expect(
        memberPage.getByRole('link', {
          name: 'Acquisition stories',
          exact: true,
        }),
      ).toBeVisible();
      await expect(
        memberPage
          .locator('.navbar-admin')
          .getByRole('link', { name: 'Messages', exact: true }),
      ).toHaveCount(0);
      await expect(memberPage.locator('a[href^="/admin/user"]')).toHaveCount(0);
      expect(
        (
          await memberContext.request.post('/api/admin/acquisition-stories', {
            headers: { 'X-Trustroots-Request': '1' },
          })
        ).status(),
      ).toBe(200);
      await expect(
        memberPage.getByRole('link', { name: 'Analysis', exact: true }),
      ).toHaveCount(0);
      expect(
        (
          await memberContext.request.post(
            '/api/admin/acquisition-stories/analysis',
            { headers: { 'X-Trustroots-Request': '1' } },
          )
        ).status(),
      ).toBe(404);
      expect(
        (await memberContext.request.get('/api/admin/dashboard')).status(),
      ).toBe(403);
      await memberPage.goto('/admin');
      await expect(memberPage).toHaveURL(/\/volunteering/);
      await page
        .getByRole('button', { name: 'Remove greeter', exact: true })
        .click();
      await page
        .getByRole('dialog')
        .getByRole('button', { name: 'Remove greeter', exact: true })
        .click();
      member.roles = ['user'];
      await expect(
        page.getByRole('button', { name: 'Make greeter', exact: true }),
      ).toBeVisible();
      expect(
        (
          await memberContext.request.post('/api/admin/acquisition-stories', {
            headers: { 'X-Trustroots-Request': '1' },
          })
        ).status(),
      ).toBe(403);
      expect(
        (
          await memberContext.request.post(
            '/api/admin/acquisition-stories/analysis',
            { headers: { 'X-Trustroots-Request': '1' } },
          )
        ).status(),
      ).toBe(404);
      await signInViaApi(memberPage, memberContext.request, member);
      expect(
        (
          await memberContext.request.post('/api/admin/acquisition-stories')
        ).status(),
      ).toBe(403);
      await memberPage.goto('/admin/acquisition-stories');
      await expect(memberPage).toHaveURL(/\/volunteering/);
    } finally {
      await memberContext.close();
    }
  });

  test('admin can change roles and audit invalid role errors', async ({
    browser,
    baseURL,
    page,
    request,
  }, testInfo) => {
    annotateFeature(testInfo, 'admin.change-role', [
      'Admin can apply a moderation role change.',
      'Role change is recorded in audit log.',
      'Permission errors are shown for invalid role changes.',
    ]);
    annotateFeature(testInfo, 'admin.audit-log', [
      'Audit log API returns deterministic entries.',
    ]);

    const user = createUser();
    const setupContext = await createIsolatedContext(browser, baseURL);
    try {
      await registerViaApi(setupContext.request, user);
    } finally {
      await setupContext.close();
    }
    await updateUserByUsername(user.username, {
      $set: {
        public: true,
        description: 'E2E role-change target.',
      },
    });
    const target = (await findUserByUsername(user.username))!;
    await signInViaApi(page, request, SEEDED_ADMIN);

    await page.goto(`/admin/user?id=${target._id}`);
    await assertMemberProfileCleanup(page, target);

    const invalid = await request.post('/api/admin/user/change-role', {
      data: {
        id: String(target._id),
        role: 'admin',
      },
    });
    expect([400, 403]).toContain(invalid.status());

    const changeRole = await request.post('/api/admin/user/change-role', {
      data: {
        id: String(target._id),
        role: 'suspended',
      },
    });
    expect(changeRole.status()).toBe(200);

    const updated = (await findUserByUsername(user.username))!;
    expect(updated.roles).toContain('suspended');

    const audit = await request.get('/api/admin/audit-log');
    expect(audit.status()).toBe(200);
    expect((await audit.json()).length).toBeGreaterThan(0);
  });

  test('admin can unshadowban a member from the report', async ({
    page,
    browser,
    baseURL,
    request,
  }, testInfo) => {
    annotateFeature(testInfo, 'admin.change-role', [
      'Admin can remove a shadowban from a member report.',
      'Role removal is recorded in audit log.',
      'Past hidden messages stay hidden after unshadowbanning.',
    ]);
    const member = createUser();
    const setupContext = await createIsolatedContext(browser, baseURL);
    try {
      await registerViaApi(setupContext.request, member);
    } finally {
      await setupContext.close();
    }
    await updateUserByUsername(member.username, {
      $addToSet: { roles: 'shadowban' },
    });
    const target = (await findUserByUsername(member.username))!;
    const hiddenMessage = {
      _id: new ObjectId(),
      userFrom: target._id,
      userTo: new ObjectId(SEEDED_MEMBERS[0].id),
      content: 'Earlier hidden message.',
      created: new Date('2026-01-20T12:00:00.000Z'),
      read: true,
      shadowHidden: true,
    };
    await withE2eDb(db => db.collection('messages').insertOne(hiddenMessage));

    await page.goto(`/admin/user?id=${target._id}`);
    await assertMemberProfileCleanup(page, target);
    await page.getByRole('button', { name: 'Unshadowban' }).click();
    // While the request is in flight the dialog button reads "Updating…", so
    // the Unshadowban button count is briefly 0 before the role is written.
    // Wait for the actual response instead.
    const roleChange = page.waitForResponse(
      response =>
        response.url().includes('/api/admin/user/change-role') &&
        response.request().method() === 'POST',
    );
    await page
      .getByRole('dialog')
      .getByRole('button', { name: 'Unshadowban', exact: true })
      .click();
    expect((await roleChange).status()).toBe(200);
    await expect(page.getByRole('button', { name: 'Unshadowban' })).toHaveCount(
      0,
    );
    const updated = (await findUserByUsername(member.username))!;
    expect(updated.roles).not.toContain('shadowban');
    const oldMessage = await withE2eDb(db =>
      db.collection('messages').findOne({ _id: hiddenMessage._id }),
    );
    expect(oldMessage!.shadowHidden).toBe(true);
    const recipientContext = await createIsolatedContext(browser, baseURL);
    try {
      const recipientPage = await recipientContext.newPage();
      await signInViaApi(
        recipientPage,
        recipientContext.request,
        SEEDED_MEMBERS[0],
      );
      const conversation = await recipientContext.request.get(
        `/api/messages/${target._id}`,
      );
      expect(conversation.status()).toBe(200);
      expect(await conversation.json()).toEqual([]);
    } finally {
      await recipientContext.close();
    }
    const notes = await request.get(`/api/admin/notes?userId=${target._id}`);
    expect(notes.status()).toBe(200);
    expect((await notes.json())[0].note).toContain('User unshadowbanned.');
    const audit = await request.get('/api/admin/audit-log');
    expect(audit.status()).toBe(200);
    expect(await audit.json()).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          body: expect.objectContaining({
            id: String(target._id),
            role: 'shadowban',
            action: 'remove',
          }),
        }),
      ]),
    );
  });
});
