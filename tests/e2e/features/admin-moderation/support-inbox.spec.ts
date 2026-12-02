import { annotateFeature, expect, test } from '../../support/fixtures.mts';
import {
  createIsolatedContext,
  createUser,
  registerViaApi,
  signInViaApi,
} from '../../support/helpers.mts';
import { withE2eDb } from '../../support/db.mts';

test('administrators can open the support queue without the historical import panel', async ({
  browser,
  baseURL,
}, testInfo) => {
  annotateFeature(testInfo, 'admin.support-team', [
    'The support inbox shows the request queue without the historical status import form.',
  ]);
  const context = await createIsolatedContext(browser, baseURL);
  const page = await context.newPage();
  const administrator = createUser({
    firstName: 'Fictional',
    lastName: 'Administrator',
  });
  try {
    await registerViaApi(context.request, administrator);
    await withE2eDb(async db => {
      await db
        .collection('users')
        .updateOne(
          { username: administrator.username },
          { $set: { roles: ['user', 'admin'] } },
        );
    });
    await signInViaApi(page, context.request, administrator);
    await page.goto('/admin/support');
    await expect(
      page.getByRole('region', { name: 'Request queue' }),
    ).toBeVisible();
    await expect(
      page.getByRole('region', { name: 'Zendesk status import' }),
    ).toHaveCount(0);
    for (const action of ['preview', 'apply']) {
      const response = await context.request.post(
        `/api/admin/support-import/${action}`,
        { headers: { 'X-Trustroots-Request': '1' }, data: {} },
      );
      expect(response.status()).toBe(404);
    }
  } finally {
    await context.close();
  }
});
