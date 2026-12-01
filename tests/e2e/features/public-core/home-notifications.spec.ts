import {
  annotateFeature,
  captureSection,
  expect,
  test,
} from '../../support/fixtures.mts';
import {
  createUser,
  registerViaApi,
  signInViaApi,
} from '../../support/helpers.mts';

test('homepage links members without message alerts to their notification settings', async ({
  page,
  request,
}, testInfo) => {
  annotateFeature(testInfo, 'public.home', [
    'Members without message alerts can enable them from the homepage.',
  ]);
  const member = createUser();
  await registerViaApi(request, member);
  await signInViaApi(page, request, member);
  const updated = await page.request.put('/api/users', {
    data: { messageEmailFrequency: 'off' },
  });
  expect(updated.ok()).toBe(true);
  await page.goto('/');

  const link = page.getByRole('link', {
    name: 'Turn on message notifications',
  });
  const photoLink = page.getByRole('link', { name: 'Add a profile photo' });
  await expect(photoLink).toBeVisible();
  const prompt = page.getByRole('note').filter({ has: link });
  await expect(prompt).toBeInViewport();
  await captureSection(prompt, 'home-message-notifications-desktop');
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(prompt).toBeInViewport();
  await captureSection(prompt, 'home-message-notifications-mobile');
  await link.click();
  const frequency = page.getByRole('group', {
    name: 'Emails when other members message you',
  });
  await expect(frequency).toBeInViewport();
  const saved = page.waitForResponse(
    response =>
      response.url().endsWith('/api/users') &&
      response.request().method() === 'PUT' &&
      response.ok(),
  );
  await frequency.getByRole('radio', { name: 'One email per day' }).click();
  await saved;
  await page.goto('/');
  await expect(
    page.getByRole('heading', { name: 'Circles', exact: true }),
  ).toBeVisible();
  await expect(link).toHaveCount(0);
  await expect(photoLink).toBeVisible();
});
