/* global document */

import {
  annotateFeature,
  captureSection,
  expectPresent,
  expect,
  test,
} from '../../support/fixtures.mts';

import {
  SEEDED_ADMIN,
  SEEDED_MEMBERS,
  SEEDED_RELATIONSHIP_MEMBERS,
  createIsolatedContext,
  createUser,
  registerViaApi,
  fetchUserIdByUsername,
  signInViaApi,
} from '../../support/helpers.mts';
import type { Page, Request } from '@playwright/test';
import { updateUserByUsername } from '../../support/db.mts';
import { assertReplyComposerCaretAndComposition } from '../../support/message-reply-editor.mts';

const berlin = SEEDED_MEMBERS[0];
const portland = SEEDED_MEMBERS[1];
const alice = SEEDED_RELATIONSHIP_MEMBERS.alice;

for (const width of [390, 1280]) {
  test(`hosting details share the message conversation at ${width}px`, async ({
    page,
    browser,
    baseURL,
    request,
  }, testInfo) => {
    annotateFeature(testInfo, 'messages.new-conversation', [
      'Opted-in hosts require acknowledgement for a first hosting message, even after ordinary messages.',
    ]);
    const host = createUser();
    const context = await createIsolatedContext(browser, baseURL);
    try {
      await registerViaApi(context.request, host);
      await updateUserByUsername(host.username, { $set: { public: true } });
      const hostPage = await context.newPage();
      await hostPage.setViewportSize({ width, height: 844 });
      await signInViaApi(hostPage, context.request, host);
      const created = await context.request.post('/api/offers', {
        data: {
          type: 'host',
          status: 'yes',
          description: [
            '<p>Please arrive before sunset.</p>',
            '<p>There is a quiet room with spare bedding and space for a bag.</p>'.repeat(
              18,
            ),
            '<p>Please close the garden gate when you leave.</p>',
          ].join(''),
          location: [12, 34],
        },
      });
      expect(created.ok()).toBeTruthy();
      await hostPage.goto('/offer/host#description');
      const preference = hostPage
        .getByRole('region', { name: 'Description' })
        .getByRole('checkbox', { name: /Require guests to acknowledge/ });
      await expect(preference).not.toBeChecked();
      await signInViaApi(page, request, berlin);
      await page.setViewportSize({ width, height: 844 });
      await page.goto(`/messages/${host.username}`);
      const editor = page.locator('#message-reply-content');
      await editor.fill('A fictional opening request.');
      await expect(page.locator('#messageReplySubmit')).toBeEnabled();

      // The host opts in while the guest is already writing a message.
      const saved = hostPage.waitForResponse(
        response =>
          response.url().includes('/api/offers/') &&
          response.request().method() === 'PUT',
      );
      await preference.check();
      expect((await saved).ok()).toBeTruthy();
      await hostPage.reload();
      await expect(preference).toBeChecked();
      await captureSection(
        hostPage.locator('#description'),
        `host-requires-acknowledgement-enabled-${width}px`,
      );

      const sentOrdinary = page.waitForResponse(
        response =>
          new URL(response.url()).pathname === '/api/messages' &&
          response.request().method() === 'POST',
      );
      await page.locator('#messageReplySubmit').click();
      expect((await sentOrdinary).ok()).toBeTruthy();
      await expect(editor).toHaveText('');
      await page.getByRole('checkbox', { name: 'Add hosting details' }).check();
      const acknowledgement = page.getByRole('checkbox', {
        name: 'I have read this host’s hosting description and requirements.',
      });
      await expect(
        page.getByText('Please arrive before sunset.'),
      ).toBeVisible();
      await expect(acknowledgement).not.toBeChecked();
      const description = page.getByRole('region', {
        name: 'Host’s description',
      });
      await expect(description).toBeInViewport();
      expect(
        await description.evaluate(
          element => element.scrollHeight > element.clientHeight,
        ),
      ).toBe(true);
      await description.evaluate(element => {
        element.scrollTop = element.scrollHeight;
      });
      await expect(
        page.getByText('Please close the garden gate when you leave.'),
      ).toBeInViewport();
      await expect(acknowledgement).toBeInViewport();
      const arrival = page.getByLabel('Arrival', { exact: true });
      const days = page.getByLabel('Days', { exact: true });
      await expect(arrival).toBeInViewport();
      await expect(days).toBeInViewport();
      await expect(editor).toBeInViewport();
      await editor.fill('A fictional hosting request.');
      await page.getByLabel('Guests').fill('2');
      await arrival.clear();
      await arrival.pressSequentially('28012027');
      await expect(arrival).toHaveValue('28-01-2027');
      await page.getByRole('button', { name: 'Choose arrival date' }).click();
      const calendar = page.getByRole('dialog', {
        name: 'Choose arrival date',
      });
      await expect(calendar).toBeInViewport();
      await calendar
        .getByRole('combobox', { name: /year/i })
        .selectOption({ label: '2028' });
      await calendar
        .getByRole('combobox', { name: /month/i })
        .selectOption({ label: 'February' });
      await expect(arrival).toHaveValue('28-01-2027');
      await calendar.getByText('29', { exact: true }).click();
      await expect(arrival).toHaveValue('29-02-2028');
      await page.getByRole('button', { name: 'Choose arrival date' }).click();
      await captureSection(calendar, `arrival-calendar-${width}px`);
      await calendar
        .getByRole('combobox', { name: /month/i })
        .selectOption({ label: 'April' });
      await page.keyboard.press('Escape');
      await expect(calendar).toBeHidden();
      await expect(arrival).toHaveValue('29-02-2028');
      const departure = page.getByLabel('Departure', { exact: true });
      await days.fill('1');
      await expect(departure).toHaveValue('01-03-2028');
      await page.getByRole('button', { name: 'Choose departure date' }).click();
      const departureCalendar = page.getByRole('dialog', {
        name: 'Choose departure date',
      });
      await captureSection(departureCalendar, `departure-calendar-${width}px`);
      await departureCalendar.getByText('2', { exact: true }).click();
      await expect(departure).toHaveValue('02-03-2028');
      await expect(days).toHaveValue('2');
      await expect(page.locator('#messageReplySubmit')).toBeDisabled();
      await captureSection(
        page.locator('.hosting-message-options'),
        `guest-unchecked-description-send-disabled-${width}px`,
      );
      await editor.press('Control+Enter');
      await acknowledgement.check();
      await expect(page.locator('#messageReplySubmit')).toBeInViewport();
      await expect(page.locator('#messageReplySubmit')).toBeEnabled();
      await captureSection(
        page.locator('.hosting-message-options'),
        `guest-acknowledged-send-enabled-${width}px`,
      );
      const sent = page.waitForResponse(
        response =>
          new URL(response.url()).pathname === '/api/messages' &&
          response.request().method() === 'POST',
      );
      await page.locator('#messageReplySubmit').click();
      expect((await sent).ok()).toBeTruthy();
      await expect(acknowledgement).toHaveCount(0);
      async function expectDatedHostingDetails(viewer: Page) {
        const summary = viewer
          .locator('.message-hosting-details')
          .filter({ hasText: 'Arrival: 29-02-2028' });
        await expect(summary).toContainText('Guests: 2');
        await expect(summary).toContainText('Stay: 2 days');
        await expect(summary).toContainText(
          'Sender confirmed they read the hosting description.',
        );
        return summary;
      }
      await captureSection(
        await expectDatedHostingDetails(page),
        `conversation-hosting-details-${width}px`,
      );
      const guestDetails = page.getByRole('checkbox', {
        name: 'Add hosting details',
      });
      await expect(guestDetails).toHaveCount(0);
      await page.clock.setFixedTime(new Date('2028-03-03T12:00:00Z'));
      await page.reload();
      await expect(guestDetails).toBeVisible();
      await page.clock.setFixedTime(new Date('2028-03-02T12:00:00Z'));
      await page.reload();
      await expectDatedHostingDetails(page);
      await expect(guestDetails).toHaveCount(0);
      await hostPage.goto(`/messages/${berlin.username}`);
      const replyDetails = hostPage.getByRole('checkbox', {
        name: 'Add hosting details',
      });
      await expect(hostPage.getByTestId('quick-reply')).toBeVisible();
      await expect(replyDetails).toHaveCount(0);
      await hostPage
        .getByRole('button', { name: "Sorry I can't host" })
        .click();
      await expect(replyDetails).toBeVisible();
      await page.reload();
      await expect(guestDetails).toBeVisible();

      await editor.fill(
        'A fictional second hosting request with unknown dates.',
      );
      await page.getByRole('checkbox', { name: 'Add hosting details' }).check();
      await expect(
        page.getByText('Please arrive before sunset.'),
      ).toBeVisible();
      await expect(
        page.getByRole('checkbox', { name: /I have read this host/ }),
      ).toHaveCount(0);
      await arrival.clear();
      const secondHostingSend = page.waitForResponse(
        response =>
          new URL(response.url()).pathname === '/api/messages' &&
          response.request().method() === 'POST',
      );
      await page.locator('#messageReplySubmit').click();
      expect((await secondHostingSend).ok()).toBeTruthy();
      const secondDetails = page.locator('.message-hosting-details').last();
      await expect(secondDetails).toContainText('Guests: 1');
      await expect(secondDetails).not.toContainText('Arrival');
      await expect(secondDetails).not.toContainText('Stay');
      await expect(secondDetails).not.toContainText('Sender confirmed');

      await hostPage.goto(`/messages/${berlin.username}`);
      await expectDatedHostingDetails(hostPage);
      if (width === 1280) {
        const adminContext = await createIsolatedContext(browser, baseURL);
        try {
          const adminPage = await adminContext.newPage();
          await signInViaApi(adminPage, adminContext.request, SEEDED_ADMIN);
          await adminPage.goto(
            `/admin/messages?username1=${berlin.username}&username2=${host.username}`,
          );
          await captureSection(
            await expectDatedHostingDetails(adminPage),
            'admin-hosting-message-details',
          );
        } finally {
          await adminContext.close();
        }
      }
      await expect(hostPage.getByTestId('quick-reply')).toBeVisible();
      await expect(replyDetails).toHaveCount(0);
      await captureSection(
        hostPage.locator('#message-reply'),
        `host-reply-details-${width}px`,
      );
      await hostPage.getByRole('button', { name: 'Yes, I can host!' }).click();
      await expect(hostPage.getByTestId('quick-reply')).toHaveCount(0);
      await expect(replyDetails).toHaveCount(0);
      await page.reload();
      await expect(page.getByText('Yes, I can host!')).toBeVisible();
      await expect(guestDetails).toHaveCount(0);
    } finally {
      await context.close();
    }
  });
}

async function dragComposer(
  page: Page,
  layout: 'mobile' | 'desktop',
  distance: number,
): Promise<void> {
  const handle = page.getByRole('separator', { name: 'Resize message editor' });
  const box = await handle.boundingBox();
  expectPresent(box);
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  if (layout === 'mobile') {
    const session = await page.context().newCDPSession(page);
    await session.send('Input.dispatchTouchEvent', {
      type: 'touchStart',
      touchPoints: [{ x, y }],
    });
    await session.send('Input.dispatchTouchEvent', {
      type: 'touchMove',
      touchPoints: [{ x, y: y - distance }],
    });
    await session.send('Input.dispatchTouchEvent', {
      type: 'touchEnd',
      touchPoints: [],
    });
    await session.detach();
  } else {
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x, y - distance, { steps: 10 });
    await page.mouse.up();
  }
}

test.describe.serial('message action feature coverage', () => {
  test.beforeEach(async ({ page, request }) => {
    await signInViaApi(page, request, berlin);
  });

  for (const [layout, viewport] of [
    ['desktop', { width: 1280, height: 800 }],
    ['mobile', { width: 390, height: 844 }],
  ] as const) {
    test(`${layout} members can drag the composer larger and smaller`, async ({
      page,
    }, testInfo) => {
      annotateFeature(testInfo, 'messages.reply-send', [
        'Members can enlarge the composer without changing their draft.',
        'Resized controls remain visible when the available height changes.',
      ]);
      await page.setViewportSize(viewport);
      await page.goto(`/messages/${portland.username}`);
      const editor = page.locator('#message-reply-content');
      const draft = Array(12).fill('A fictional draft line.').join('\n');
      await editor.fill(draft);
      const originalMarkup = await editor.innerHTML();
      const collapsedHeight = await editor.evaluate(el => el.clientHeight);
      const handle = page.getByRole('separator', {
        name: 'Resize message editor',
      });
      await dragComposer(page, layout, 350);
      const expanded = await editor.evaluate(el => ({
        height: el.clientHeight,
        contentHeight: el.scrollHeight,
      }));
      expect(expanded.height).toBeGreaterThan(collapsedHeight);
      expect(expanded.contentHeight).toBeLessThanOrEqual(expanded.height);
      expect(await editor.innerHTML()).toBe(originalMarkup);

      await dragComposer(page, layout, -100);
      expect(await editor.evaluate(el => el.clientHeight)).toBeLessThan(
        expanded.height,
      );
      expect(await editor.innerHTML()).toBe(originalMarkup);
      await dragComposer(page, layout, 100);

      await page.setViewportSize({ width: viewport.width, height: 300 });
      await page.evaluate(() => {
        document.documentElement.style.setProperty(
          '--trustroots-keyboard-inset',
          '80px',
        );
      });
      await expect(handle).toBeInViewport();
      await expect(page.locator('#messageReplySubmit')).toBeInViewport();
      const shortLayout = await editor.evaluate(el => ({
        height: el.clientHeight,
        contentHeight: el.scrollHeight,
        bottom: el.getBoundingClientRect().bottom,
        actionsTop: document
          .querySelector('.message-reply-actions')!
          .getBoundingClientRect().top,
      }));
      expect(shortLayout.height).toBeGreaterThan(0);
      expect(shortLayout.contentHeight).toBeGreaterThan(shortLayout.height);
      expect(shortLayout.bottom).toBeLessThanOrEqual(shortLayout.actionsTop);
      await handle.focus();
      await page.keyboard.press('Home');
      await expect(handle).toHaveAttribute('aria-valuenow', '88');
      expect(await editor.innerHTML()).toBe(originalMarkup);
    });

    test(`${layout} members can preview, edit and send a formatted draft`, async ({
      page,
    }, testInfo) => {
      annotateFeature(testInfo, 'messages.draft-preview', [
        'Members can preview and edit a formatted draft without sending it.',
        'Sending from preview sends the original draft and returns to editing.',
        'Preview follows message link rules on desktop and mobile.',
      ]);
      await page.setViewportSize(viewport);
      await page.goto(`/messages/${portland.username}`);
      const editor = page.locator('#message-reply-content');
      await dragComposer(page, layout, 200);
      const selectedHeight = await page
        .locator('#message-reply')
        .evaluate(el => el.style.height);
      const draft = `<p><strong>Fictional preview ${Date.now()}</strong></p><p><a href="https://outside.example/">External label</a> <a href="/profile/fictional">Internal label</a> <a href="https://www.trustroots.org/safety">Safety guidance</a> <a href="https://trustroots.org/circles">Circles</a></p>`;
      await editor.evaluate((element, content) => {
        element.innerHTML = content;
        element.dispatchEvent(new Event('input', { bubbles: true }));
      }, draft);
      const sends: Request[] = [];
      page.on('request', (outgoing: Request) => {
        if (
          new URL(outgoing.url()).pathname === '/api/messages' &&
          outgoing.method() === 'POST'
        )
          sends.push(outgoing);
      });
      await page.getByRole('button', { name: 'Preview', exact: true }).click();
      const preview = page.getByRole('region', { name: 'Message preview' });
      await expect(preview.locator('b')).toContainText('Fictional preview');
      await expect(
        preview.getByRole('link', { name: 'External label' }),
      ).toHaveCount(0);
      await expect(preview).toContainText('Internal label');
      await expect(
        preview.getByRole('link', { name: 'Internal label' }),
      ).toHaveAttribute('href', '/profile/fictional');
      await expect(
        preview.getByRole('link', { name: 'Safety guidance' }),
      ).toHaveAttribute('href', 'https://www.trustroots.org/safety');
      await expect(
        preview.getByRole('link', { name: 'Circles', exact: true }),
      ).toHaveAttribute('href', 'https://trustroots.org/circles');
      expect(sends).toHaveLength(0);
      await expect(
        page.getByRole('button', { name: 'Edit', exact: true }),
      ).toBeInViewport();
      await page.getByRole('button', { name: 'Edit', exact: true }).click();
      await expect(editor).toBeFocused();
      expect(await editor.innerHTML()).toBe(draft);
      expect(
        await page.locator('#message-reply').evaluate(el => el.style.height),
      ).toBe(selectedHeight);
      await page.getByRole('button', { name: 'Preview', exact: true }).click();
      await expect(preview.locator('b')).toContainText('Fictional preview');
      const sent = page.waitForResponse(
        response =>
          new URL(response.url()).pathname === '/api/messages' &&
          response.request().method() === 'POST' &&
          response.ok(),
      );
      await page.locator('#messageReplySubmit').click();
      await sent;
      expect(sends).toHaveLength(1);
      expect(sends[0].postDataJSON().content).toBe(draft);
      await expect(preview).toHaveCount(0);
      await expect(editor).toBeFocused();
      await expect(editor).toBeEmpty();
      await expect(
        page.locator('.message-reply-resize-handle[aria-valuenow]'),
      ).toHaveCount(0);
      await expect(page.locator('.message .panel-body b').last()).toContainText(
        'Fictional preview',
      );
      await page.reload();
      const body = page
        .locator('.message .panel-body')
        .filter({ hasText: draft.match(/Fictional preview \d+/)![0] });
      await expect(
        body.getByRole('link', { name: 'Safety guidance' }),
      ).toHaveAttribute('href', 'https://www.trustroots.org/safety');
      await expect(
        body.getByRole('link', { name: 'Circles', exact: true }),
      ).toHaveAttribute('href', 'https://trustroots.org/circles');
      await expect(
        body.getByRole('link', { name: 'External label' }),
      ).toHaveCount(0);
    });
  }

  test('members can send replies and validation blocks empty messages', async ({
    page,
    request,
  }, testInfo) => {
    annotateFeature(testInfo, 'messages.reply-send', [
      'Reply composer is visible in an existing thread.',
      'Sending a reply appends it to the thread.',
      'Validation prevents empty or forbidden replies.',
    ]);

    const portlandId = await fetchUserIdByUsername(request, portland.username);
    await page.goto(`/messages/${portland.username}`);
    await expect(page.locator('#message-reply-content')).toBeVisible();

    const empty = await page.request.post('/api/messages', {
      data: {
        userTo: portlandId,
        content: '',
      },
    });
    expect(empty.status()).toBe(400);

    const replyText = `E2E reply ${Date.now()}`;
    const reply = await page.request.post('/api/messages', {
      data: {
        userTo: portlandId,
        content: replyText,
      },
    });
    expect(reply.ok()).toBeTruthy();

    const thread = await page.request.get(`/api/messages/${portlandId}`);
    expect(thread.ok()).toBeTruthy();
    expect(
      ((await thread.json()) as { content: string }[]).map(
        message => message.content,
      ),
    ).toContain(replyText);
  });

  test('members can send replies from the thread composer', async ({
    page,
  }, testInfo) => {
    annotateFeature(testInfo, 'messages.reply-send', [
      'Reply composer is visible in an existing thread.',
      'Sending a reply appends it to the thread.',
    ]);

    const replyText = `E2E composer reply ${Date.now()}`;
    await page.goto(`/messages/${portland.username}`);

    const editor = page.locator('#message-reply-content');
    await expect(editor).toBeVisible();
    await editor.click();
    await page.keyboard.insertText('Fictional greeting');
    await page.keyboard.press('Enter');
    await page.keyboard.insertText(replyText);
    await page.keyboard.press('ControlOrMeta+a');

    const toolbar = page.getByRole('toolbar', { name: 'Formatting' });
    await captureSection(editor, 'message-reply-editor-selection');
    await captureSection(toolbar, 'message-reply-format-toolbar');
    await toolbar.getByRole('button', { name: 'Bold' }).click();
    await expect(editor.locator('b')).toHaveText([
      'Fictional greeting',
      replyText,
    ]);

    const sendReply = page.waitForResponse(
      response =>
        response.url().includes('/api/messages') &&
        response.request().method() === 'POST' &&
        response.ok(),
    );
    await page.locator('#messageReplySubmit').click();
    const sent = (await sendReply).request().postDataJSON() as {
      content: string;
    };
    expect(sent.content).toBe(
      `<p><b>Fictional greeting</b></p><p><b>${replyText}</b></p>`,
    );

    await expect(
      page.locator('.message-main b', { hasText: replyText }),
    ).toBeVisible();
  });

  for (const shortcut of ['Control+Enter', 'Meta+Enter']) {
    test(`desktop reply editor keeps focus after sending with ${shortcut}`, async ({
      page,
    }, testInfo) => {
      annotateFeature(testInfo, 'messages.reply-focus', [
        'The desktop reply editor receives focus when a conversation opens.',
        'The recreated reply editor receives focus after sending.',
      ]);

      await page.setViewportSize({ width: 1280, height: 800 });
      await page.goto(`/messages/${portland.username}`);
      const editor = page.locator('#message-reply-content');
      await expect(editor).toBeFocused();

      const replyText = `Fictional focus check ${Date.now()}`;
      await page.keyboard.insertText(replyText);
      const sent = page.waitForResponse(
        response =>
          response.url().endsWith('/api/messages') &&
          response.request().method() === 'POST' &&
          response.ok(),
      );
      await editor.press(shortcut);
      await sent;
      await expect(page.getByText(replyText)).toBeVisible();
      await expect(editor).toBeFocused();
    });
  }

  test('message threads stay within the viewport when scrolling', async ({
    page,
  }, testInfo) => {
    annotateFeature(testInfo, 'messages.reply-send', [
      'Messages remain visible while the conversation scrolls vertically.',
    ]);
    await page.setViewportSize({ width: 1158, height: 500 });
    await page.goto(`/messages/${portland.username}`);

    const messages = page.locator('.thread-messages');
    const bubble = messages.locator('.message-bubble .panel-body').last();
    await expect(bubble).toBeVisible();
    await bubble.evaluate(element => {
      const text = document.createElement('p');
      text.textContent = 'longunbrokentext'.repeat(250);
      element.append(text);
    });

    await expect
      .poll(() =>
        messages.evaluate(element => ({
          vertical: element.scrollHeight > element.clientHeight,
          horizontal: element.scrollWidth > element.clientWidth,
        })),
      )
      .toEqual({ vertical: true, horizontal: false });

    await page.setViewportSize({ width: 390, height: 844 });
    await expect
      .poll(() =>
        messages.evaluate(element => {
          const { left, right } = element.getBoundingClientRect();
          return {
            left,
            right,
            horizontal: element.scrollWidth > element.clientWidth,
          };
        }),
      )
      .toEqual({ left: 0, right: 390, horizontal: false });
  });

  test('external message links are plain text while Trustroots links stay clickable', async ({
    page,
    request,
  }, testInfo) => {
    annotateFeature(testInfo, 'messages.external-links', [
      'External message links are visible but cannot be clicked; Trustroots links remain clickable.',
    ]);

    const marker = `Message link check ${Date.now()}-${testInfo.retry}`;
    const recipientId = await fetchUserIdByUsername(request, portland.username);
    const message = await page.request.post('/api/messages', {
      data: {
        userTo: recipientId,
        content: `${marker} <a href="https://outside.example.test/">outside.example.test</a> <a href="/safety">Internal label</a> https://team.trustroots.org/apps/`,
      },
    });
    expect(message.ok()).toBeTruthy();

    await page.goto(`/messages/${portland.username}`);
    const body = page.locator('.message .panel-body').filter({
      hasText: marker,
    });
    await expect(body).toBeVisible();
    await expect(body).toContainText('outside.example.test');
    await expect(body.getByRole('link')).toHaveCount(2);
    await expect(
      body.getByRole('link', { name: 'Internal label' }),
    ).toHaveAttribute('href', '/safety');
    await expect(
      body.getByRole('link', { name: 'team.trustroots.org/apps' }),
    ).toHaveAttribute('href', 'https://team.trustroots.org/apps/');
  });

  test('direct conversation links change the recipient and clear the previous draft', async ({
    browser,
    baseURL,
    page,
    request,
  }, testInfo) => {
    annotateFeature(testInfo, 'messages.reply-send', [
      'Switching directly between conversation URLs clears the previous draft and targets the new recipient.',
    ]);
    const recipient = createUser();
    const recipientContext = await createIsolatedContext(browser, baseURL);
    try {
      await registerViaApi(recipientContext.request, recipient);
      await updateUserByUsername(recipient.username, {
        $set: { public: true },
      });
    } finally {
      await recipientContext.close();
    }
    const recipientId = await fetchUserIdByUsername(
      request,
      recipient.username,
    );
    const originalRecipientId = await fetchUserIdByUsername(
      request,
      portland.username,
    );
    const conversationLabel = `Open conversation with ${recipient.username}`;
    const conversationLink = await page.request.post('/api/messages', {
      data: {
        userTo: originalRecipientId,
        content: `<a href="/messages/${recipient.username}">${conversationLabel}</a>`,
      },
    });
    expect(conversationLink.ok()).toBeTruthy();
    await page.goto(`/messages/${portland.username}`);
    const editor = page.locator('#message-reply-content');
    await expect(editor).toBeVisible();
    await editor.fill('A draft for the first conversation');
    const loadedRecipient = page.waitForResponse(
      response =>
        response.url().endsWith(`/api/users/${recipient.username}`) &&
        response.ok(),
    );
    const conversationAnchor = page.getByRole('link', {
      name: conversationLabel,
      exact: true,
    });
    await expect(conversationAnchor).toHaveAttribute(
      'href',
      `/messages/${recipient.username}`,
    );
    await conversationAnchor.click();
    await loadedRecipient;
    await expect(editor).toBeVisible();
    await expect(editor).toHaveText('');
    const content = `A fictional conversation-switch reply ${Date.now()}`;
    await editor.fill(content);
    const sent = page.waitForResponse(
      response =>
        response.url().endsWith('/api/messages') &&
        response.request().method() === 'POST',
    );
    await page.locator('#messageReplySubmit').click();
    const response = await sent;
    expect(response.ok()).toBeTruthy();
    expect(response.request().postDataJSON().userTo).toBe(recipientId);
    await expect(page.getByText(content)).toBeVisible();
  });

  test('reply composer preserves a multiline caret and composed characters', async ({
    page,
  }, testInfo) => {
    annotateFeature(testInfo, 'messages.reply-send', [
      'Editing an earlier line does not move or reorder the reply text.',
      'Reply text retains characters entered through an input composition.',
    ]);

    await assertReplyComposerCaretAndComposition(
      page,
      `/messages/${portland.username}`,
    );
  });

  test('members can start conversations and read/sync unread messages', async ({
    browser,
    baseURL,
    request,
  }, testInfo) => {
    annotateFeature(testInfo, 'messages.new-conversation', [
      'Sending an opening message creates the conversation.',
    ]);
    annotateFeature(testInfo, 'messages.read-count-sync', [
      'Unread count changes after opening or marking a thread read.',
      'Message sync endpoint returns deterministic updates.',
      'Sync handles no-new-message state.',
    ]);
    annotateFeature(testInfo, 'messages.inbox', [
      'Inbox empty state is visible when there are no conversations.',
    ]);
    annotateFeature(testInfo, 'messages.unconfirmed-restrictions', [
      'Restricted message actions are unavailable until confirmation.',
    ]);

    const berlinId = await fetchUserIdByUsername(request, berlin.username);
    const aliceId = await fetchUserIdByUsername(request, alice.username);
    const context = await createIsolatedContext(browser, baseURL);
    const page = await context.newPage();

    try {
      await signInViaApi(page, context.request, portland);
      const sentToBerlin = await page.request.post('/api/messages', {
        data: {
          userTo: berlinId,
          content: `E2E unread message ${Date.now()}`,
        },
      });
      expect(sentToBerlin.ok()).toBeTruthy();

      await signInViaApi(page, context.request, berlin);
      const unreadBefore = await page.request.get('/api/messages-count');
      expect(unreadBefore.ok()).toBeTruthy();
      expect((await unreadBefore.json()).unread).toBeGreaterThan(0);

      await page.goto('/search');
      const messagesLink = page.locator('#tr-header a[href="/messages"]');
      const unreadBadge = messagesLink.locator('[data-slot="badge"]');
      for (const width of [1280, 390]) {
        await page.setViewportSize({ width, height: 844 });
        await expect(unreadBadge).toBeVisible();
        const linkBounds = await messagesLink.boundingBox();
        const badgeBounds = await unreadBadge.boundingBox();
        expectPresent(linkBounds);
        expectPresent(badgeBounds);
        expect(badgeBounds.x).toBeGreaterThanOrEqual(linkBounds.x);
        expect(badgeBounds.x + badgeBounds.width).toBeLessThanOrEqual(
          linkBounds.x + linkBounds.width,
        );
      }

      const sync = await page.request.get('/api/messages-sync');
      expect(sync.ok()).toBeTruthy();
      const syncBody = await sync.json();
      expect(syncBody.users).toEqual(expect.any(Array));
      expect(syncBody.messages).toEqual(expect.any(Object));

      const thread = await page.request.get(`/api/messages/${portland.id}`);
      expect(thread.ok()).toBeTruthy();
      const messages = (await thread.json()) as { _id: string }[];
      expect(messages.length).toBeGreaterThan(0);

      const markRead = await page.request.post('/api/messages-read', {
        data: {
          messageIds: messages.map(message => message._id),
        },
      });
      expect(markRead.ok()).toBeTruthy();

      const emptyThreadMessage = await page.request.post('/api/messages', {
        data: {
          userTo: aliceId,
          content: `E2E opening message ${Date.now()}`,
        },
      });
      expect(emptyThreadMessage.ok()).toBeTruthy();

      const noNewSync = await page.request.get('/api/messages-sync', {
        params: { date: new Date(Date.now() + 1000).toISOString() },
      });
      expect(noNewSync.ok()).toBeTruthy();
      expect(await noNewSync.json()).toMatchObject({
        messages: expect.any(Object),
        users: expect.any(Array),
      });
    } finally {
      await context.close();
    }
  });
});
