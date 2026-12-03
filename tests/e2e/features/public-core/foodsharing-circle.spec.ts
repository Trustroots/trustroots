import {
  finalizeEvent,
  generateSecretKey,
  getPublicKey,
  type EventTemplate,
} from 'nostr-tools';
import {
  annotateFeature,
  captureSection,
  expect,
  test,
} from '../../support/fixtures.mts';
import { installNostrRelayStub } from '../../support/nostr.mts';

test('a visitor finds, shares and discusses food inside Trustroots', async ({
  page,
}, testInfo) => {
  annotateFeature(testInfo, 'circles.foodsharing', [
    'Visitors find food, save a local request, publish it and discuss it.',
  ]);
  const event = finalizeEvent(
    {
      kind: 30397,
      created_at: Math.floor(Date.now() / 1000),
      content: 'Spare apples\n\nBring a bag.',
      tags: [
        ['d', 'example-apples'],
        ['title', 'Spare apples'],
        ['l', 'foodsharing', 'trustroots-circle'],
        ['l', '8FVC9G8F+5W', 'open-location-code'],
        ['l', 'free', 'org.trustroots:food-circle:cost'],
      ],
    },
    generateSecretKey(),
  );
  const signedTemplates: EventTemplate[] = [];
  const draftSavedAt = Date.parse('2026-01-01T12:00:00Z') / 1000;
  await page.clock.install({ time: new Date(draftSavedAt * 1000) });
  await installNostrRelayStub(page, { events: [event], acceptPublishes: true });
  const signingKey = generateSecretKey();
  await page.exposeFunction('signFoodEvent', (template: EventTemplate) => {
    signedTemplates.push(template);
    return finalizeEvent(template, signingKey);
  });
  await page.addInitScript((pubkey: string) => {
    window.nostr = {
      getPublicKey: async () => pubkey,
      signEvent: (
        window as unknown as {
          signFoodEvent: NonNullable<NonNullable<Window['nostr']>['signEvent']>;
        }
      ).signFoodEvent,
    };
  }, getPublicKey(signingKey));
  await page.route('**/api/nostr/author-visibility?**', route =>
    route.fulfill({ json: { linkedPubkeys: [], pubkeys: [] } }),
  );
  await page.route('**/api/tribes/foodsharing', route =>
    route.fulfill({
      json: {
        _id: 'example-circle',
        slug: 'foodsharing',
        label: 'Foodsharing',
        count: 0,
      },
    }),
  );
  await page.goto('/circles/foodsharing');
  await page.getByRole('link', { name: 'Open Food Circle' }).click();
  await expect(page).toHaveURL(/\/food\/?$/);
  const section = page.getByRole('region', { name: 'Share surplus food' });
  await section.getByRole('button', { name: 'Spare apples' }).click();
  const popup = section.locator('.circle-location-popup');
  await expect(popup.getByText('Bring a bag.')).toBeVisible();
  await expect(popup.getByText('8FVC9G8F+5W')).toBeVisible();
  await captureSection(section, 'foodsharing-listing');
  await section.getByRole('button', { name: 'Close popup' }).click();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(section.getByRole('listitem')).toContainText('Bring a bag.');
  await section.getByLabel('Food type').selectOption('fridge');
  await expect(
    section.getByText('No active food listings match these filters.'),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Share or request food' }).click();
  const form = page.getByRole('dialog');
  await form.getByLabel('Food type').selectOption('request');
  await form.getByLabel('Details').fill('Looking for spare vegetables');
  await form.getByLabel('Public Plus Code').fill('8FVC9G8F+');
  await captureSection(form, 'foodsharing-mobile-composer');
  await form.getByRole('button', { name: 'Save on this device' }).click();
  await page.clock.fastForward('05:00:00');
  await page.reload();
  const draft = section
    .getByRole('listitem')
    .filter({ hasText: 'Looking for spare vegetables' });
  await expect(draft).toContainText('Only on this device');
  await draft.getByRole('button', { name: 'Publish to Food Circle' }).click();
  expect(signedTemplates[0]?.created_at).toBeGreaterThanOrEqual(
    draftSavedAt + 5 * 3600,
  );
  expect(signedTemplates[0]?.tags).toContainEqual([
    'expiration',
    String(signedTemplates[0]!.created_at + 4 * 3600),
  ]);
  await expect(page.getByText('Published to Food Circle.')).toBeVisible();
  await expect(draft).toContainText('Food wanted');
  await expect(draft.getByText('Only on this device')).toHaveCount(0);
  await draft.getByRole('button', { name: 'Listing conversation' }).click();
  const conversation = page.getByRole('dialog');
  await conversation
    .getByLabel('Public message')
    .fill('Can I collect this afternoon?');
  await conversation.getByRole('button', { name: 'Send message' }).click();
  await expect(conversation.getByRole('listitem')).toContainText(
    'Can I collect this afternoon?',
  );
  await conversation
    .getByRole('button', { name: 'Close', exact: true })
    .click();
  await page.getByRole('button', { name: 'Foodsharing chat' }).click();
  await expect(
    conversation.getByText('Can I collect this afternoon?'),
  ).toHaveCount(0);
  await conversation
    .getByLabel('Public message')
    .fill('The community fridge is open.');
  await conversation.getByRole('button', { name: 'Send message' }).click();
  await expect(conversation.getByRole('listitem')).toContainText(
    'The community fridge is open.',
  );
  await captureSection(conversation, 'foodsharing-chat');
});
