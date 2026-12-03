import { annotateFeature, expect, test } from '../../support/fixtures.mts';
import { createUser, registerViaApi } from '../../support/helpers.mts';
import { updateUserByUsername } from '../../support/db.mts';

test('members reuse private templates in a message draft', async ({
  page,
}, testInfo) => {
  annotateFeature(testInfo, 'messages.private-templates', [
    'Members can save both templates and retrieve them in a later visit.',
    'Members can append a template to a draft before sending it.',
  ]);
  const recipient = createUser();
  const sender = createUser();
  await registerViaApi(page.request, recipient);
  await registerViaApi(page.request, sender);
  for (const member of [recipient, sender]) {
    await updateUserByUsername(member.username, {
      $set: {
        public: true,
        description:
          'An example profile for a member who likes travelling and meeting other members. '.repeat(
            3,
          ),
      },
      $unset: { emailToken: '', emailTokenExpires: '', emailTokenIssuedAt: '' },
    });
  }

  await page.goto(`/messages/${recipient.username}`);
  const editor = page.locator('#message-reply-content');
  await editor.fill('See you tomorrow!');
  const openTemplates = page.getByRole('button', {
    name: 'Templates',
    exact: true,
  });
  const welcome = 'Please use the side gate.\n\nRing twice.';
  await openTemplates.click();
  const dialog = page.getByRole('dialog', { name: 'Message templates' });
  await dialog.getByLabel('Hosting welcome').fill(welcome);
  await dialog
    .getByLabel('Traveller contact details')
    .fill('I will message when I arrive.');
  await dialog.getByRole('button', { name: 'Save templates' }).click();
  await expect(dialog.getByRole('status')).toHaveText('Templates saved.');
  await page.reload();

  await openTemplates.click();
  await expect(dialog.getByLabel('Hosting welcome')).toHaveValue(welcome);
  await expect(dialog.getByLabel('Traveller contact details')).toHaveValue(
    'I will message when I arrive.',
  );
  await dialog.getByRole('button', { name: 'Insert hosting welcome' }).click();
  await expect(dialog).toBeHidden();
  await expect(editor).toContainText('See you tomorrow!');
  await expect(editor).toContainText('Please use the side gate.');
  await expect(page.locator('.message-bubble .panel-body')).toHaveCount(0);

  const sent = page.waitForResponse(
    response =>
      new URL(response.url()).pathname === '/api/messages' &&
      response.request().method() === 'POST' &&
      response.ok(),
  );
  await page.locator('#messageReplySubmit').click();
  expect((await (await sent).json()).plainText).toBe(
    `See you tomorrow!\n${welcome}`,
  );
  await expect(page.locator('.message-bubble .panel-body')).toContainText(
    'Ring twice.',
  );
});
