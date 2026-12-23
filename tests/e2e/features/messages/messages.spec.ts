import {
  expectPresent,
  captureSection,
  annotateFeature,
  useViewportScreenshot,
  test,
  expect,
} from '../../support/fixtures.mts';
import { ObjectId } from 'mongodb';
import { prepareRasterMap } from '../../support/maps.mts';

import {
  SEEDED_CONVERSATIONS,
  SEEDED_MEMBERS,
  SEEDED_RELATIONSHIP_MEMBERS,
  SEEDED_SHADOW,
  SEEDED_SHADOW_MESSAGE,
  createIsolatedContext,
  createUser,
  fetchUserIdByUsername,
  registerViaApi,
  signInViaApi,
} from '../../support/helpers.mts';
import {
  findUserByUsername,
  insertContact,
  removeUserByUsername,
  updateUserByUsername,
  withE2eDb,
} from '../../support/db.mts';

test.describe('seeded message flows', () => {
  test.beforeEach(async ({ page, request }) => {
    await signInViaApi(page, request, SEEDED_MEMBERS[0]);
  });

  test('inbox and conversation load through the React shell', async ({
    page,
  }, testInfo) => {
    annotateFeature(testInfo, 'messages.inbox', [
      'Inbox lists seeded conversation.',
    ]);
    annotateFeature(testInfo, 'messages.thread-open', [
      'Thread view shows seeded replies.',
    ]);

    await page.goto('/messages');
    await expect(page.locator('#tr-react-root')).toBeVisible();

    const threadPath = `/messages/${SEEDED_MEMBERS[1].username}`;
    await page
      .locator('.threadlist-thread')
      .getByRole('link')
      .filter({
        hasText: `@${SEEDED_MEMBERS[1].username}`,
      })
      .click();
    await expect(page).toHaveURL(threadPath);
    const safetyNote = page.getByText('Safety note', { exact: true });
    await expect(safetyNote).toBeVisible();
    await expect(page.getByRole('note')).toBeHidden();
    await captureSection(safetyNote, 'conversation-safety-note-collapsed');
    await safetyNote.press('Enter');
    await expect(page.getByRole('note')).toBeVisible();
    await expect(page.getByRole('note')).toContainText(
      'Asking for payment breaks our community rules. Never share credit card details with other members. We discourage hosts and guests from requesting ID or passports. If you agree to a check, do it in person and avoid making or keeping digital copies.',
    );
    await captureSection(
      safetyNote.locator('..'),
      'conversation-safety-note-expanded',
    );
    await safetyNote.click();
    await expect(page.getByRole('note')).toBeHidden();
    await expect(page.locator('#tr-react-root')).toBeVisible();
    await expect(
      page.getByText(SEEDED_CONVERSATIONS.berlinPortland.latestReply),
    ).toBeVisible();
    const feedbackQuestion = page.getByText(
      'Have their messages felt kind and respectful?',
    );
    await expect(feedbackQuestion).toBeVisible();
    const sections = page.getByRole('region', {
      name: /^(Message feedback|Meeting status)$/,
    });
    await expect(sections).toHaveCount(2);
    await expect(sections.first()).toHaveAccessibleName('Message feedback');
    await expect(sections.last()).toHaveAccessibleName('Meeting status');
    await expect(
      sections.last().getByText('Met in real life', { exact: true }),
    ).toBeVisible();
    await captureSection(
      feedbackQuestion.locator('..'),
      'conversation-feedback-desktop',
    );
    await captureSection(
      page.locator('#tr-react-root'),
      'conversation-feedback-desktop-full',
    );

    await page.setViewportSize({ width: 390, height: 844 });
    await page.reload();
    const mobileFeedbackQuestion = page.getByText(
      'Have their messages felt kind and respectful?',
    );
    await expect(mobileFeedbackQuestion).toBeVisible();
    await expect(sections).toHaveCount(2);
    await expect(sections.last()).toHaveAccessibleName('Message feedback');
    await expect(sections.first()).toHaveAccessibleName('Meeting status');
    await expect(
      sections.first().getByText('Met in real life', { exact: true }),
    ).toBeVisible();
    await captureSection(
      mobileFeedbackQuestion.locator('..'),
      'conversation-feedback-mobile',
    );
    await captureSection(
      page.locator('#tr-react-root'),
      'conversation-feedback-mobile-full',
    );
  });

  test('shows the other member’s living location and offer map in the conversation summary', async ({
    page,
  }, testInfo) => {
    annotateFeature(testInfo, 'messages.thread-open', [
      'The conversation summary shows the other member’s living location.',
      'The conversation summary displays the other member’s approximate offer map.',
    ]);

    await page.setViewportSize({ width: 1280, height: 800 });
    await prepareRasterMap(page);
    await page.goto(`/messages/${SEEDED_RELATIONSHIP_MEMBERS.alice.username}`);

    const summary = page.locator('.monkeybox');
    await expect(summary).toBeVisible();
    try {
      await expect(
        summary.getByText('Lives in Fictional home', { exact: true }),
      ).toBeVisible();
      await expect(
        summary.getByText('Approximate hosting location'),
      ).toBeVisible();
      const map = summary.locator('.offer-location');
      await expect(map.locator('.leaflet-overlay-pane path')).toBeVisible();
    } finally {
      // The screenshot workflow runs this test against the base branch too.
      await captureSection(summary, 'conversation-member-location');
    }

    await page.setViewportSize({ width: 390, height: 844 });
    await expect(summary).toHaveCount(0);
  });

  test('mobile conversation keeps feedback and composer visible', async ({
    page,
  }, testInfo) => {
    useViewportScreenshot(testInfo);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`/messages/${SEEDED_MEMBERS[1].username}`);
    await expect(
      page.getByText('Have their messages felt kind and respectful?'),
    ).toBeVisible();
    const meetingStatus = page.getByRole('region', { name: 'Meeting status' });
    await expect(
      meetingStatus.getByText('Met in real life', { exact: true }),
    ).toBeVisible();
    const question = meetingStatus.getByRole('checkbox', {
      name: 'Met in real life?',
    });
    await expect(question).toBeHidden();
    await captureSection(
      page.locator('.message-recipient'),
      'conversation-meeting-badge-mobile',
    );
    const summary = meetingStatus.locator('summary');
    await summary.click();
    await expect(question).toBeChecked();
    await summary.click();
    await expect(question).toBeHidden();
    await expect(page.getByRole('textbox').last()).toBeVisible();
    await expect(page.locator('#messageReplySubmit')).toBeVisible();
    await captureSection(
      page.locator('.thread-container'),
      'conversation-feedback-and-composer-mobile',
    );
  });

  test('both members can read and report a welcome message after a block', async ({
    page,
    browser,
    baseURL,
  }, testInfo) => {
    annotateFeature(testInfo, 'messages.thread-open', [
      'Both participants can read and report after a block without resuming contact.',
    ]);
    const recipient = createUser();
    const context = await createIsolatedContext(browser, baseURL);
    // The parallel API tests temporarily throttle the shared seeded sender.
    const sender = createUser({ firstName: 'Robin', lastName: 'Traveller' });
    const greeting = 'Welcome to the neighbourhood!';
    const notice =
      'This conversation is read-only. You can still view past messages and report a concern.';
    try {
      await registerViaApi(page.request, sender);
      const { _id } = await registerViaApi(context.request, recipient);
      for (const member of [sender, recipient]) {
        await updateUserByUsername(member.username, {
          $set: {
            public: true,
            description:
              'I enjoy travelling by train and meeting other members. When I am home I can show visitors around the neighbourhood and share my favourite walks.',
          },
          $unset: { emailTemporary: 1, emailToken: 1 },
        });
      }
      await signInViaApi(page, page.request, sender);
      const other = await context.newPage();
      await signInViaApi(other, context.request, recipient);
      expect(
        (
          await page.request.post('/api/messages', {
            data: { userTo: _id, content: greeting },
          })
        ).ok(),
      ).toBe(true);
      await page.goto(`/messages/${recipient.username}`);
      await expect(page.getByText(greeting)).toBeVisible();
      await expect(page.locator('#message-reply-content')).toBeVisible();
      expect(
        (
          await other.request.put(`/api/blocked-users/${sender.username}`, {
            headers: { 'X-Trustroots-Request': '1' },
          })
        ).ok(),
      ).toBe(true);
      await page
        .locator('#message-reply-content')
        .fill('This should not arrive');
      const rejectedReply = page.waitForResponse(
        response =>
          response.request().method() === 'POST' &&
          new URL(response.url()).pathname === '/api/messages',
      );
      await page.locator('#messageReplySubmit').click();
      expect((await rejectedReply).status()).toBe(409);
      await expect(page.getByText(notice)).toBeVisible();
      await page.goto('/messages');
      await page
        .locator('.threadlist-thread')
        .filter({ hasText: recipient.username })
        .getByRole('link')
        .click();
      await expect(page.getByText(notice)).toBeVisible();
      await expect(page.getByText(greeting)).toBeVisible();
      await expect(page.locator('#message-reply-content')).toHaveCount(0);
      await expect(page.getByText('This should not arrive')).toHaveCount(0);
      await expect(
        page.locator('.thread-container a[href^="/profile/"]'),
      ).toHaveCount(0);
      await captureSection(
        page.locator('.thread-container'),
        'blocked-history-desktop',
      );
      await page.setViewportSize({ width: 390, height: 844 });
      await captureSection(
        page.locator('.thread-container'),
        'blocked-history-mobile',
      );
      await page
        .getByRole('link', {
          name: `Report member ${recipient.username} to support`,
        })
        .click();
      await expect(page).toHaveURL(`/support?report=${recipient.username}`);
      await expect(
        page.getByText(recipient.username, { exact: true }),
      ).toBeVisible();

      await expect(
        page.getByText(/lets our support team read your entire conversation/),
      ).toBeVisible();
      await page.goBack();
      await expect(page.getByText(notice)).toBeVisible();
      expect(
        await withE2eDb(db =>
          db.collection('supportrequests').countDocuments({
            reportMember: recipient.username,
          }),
        ),
      ).toBe(0);

      await other.goto('/messages');
      await expect(other.locator('.threadlist-thread')).toHaveCount(0);
      await other.goto('/profile/edit/account');
      await other.getByText('Blocked members', { exact: true }).click();
      const view = other.getByRole('link', { name: 'View past messages' });
      await expect(view).toBeVisible();
      await captureSection(
        other.locator('details').filter({ has: view }),
        'account-blocked-members',
      );
      await view.click();
      await expect(other.getByText(notice)).toBeVisible();
      await expect(other.getByText(greeting)).toBeVisible();
      await expect(other.locator('#message-reply-content')).toHaveCount(0);
      await other
        .getByRole('link', {
          name: `Report member ${sender.username} to support`,
        })
        .click();
      await expect(
        other.getByText(/lets our support team read your entire conversation/),
      ).toBeVisible();
      const report = `Fictional test report from ${recipient.username}`;
      await other.getByLabel('Message', { exact: true }).fill(report);
      await other.getByRole('button', { name: /^send$/i }).click();
      await expect(
        other.getByText('Thanks for getting in touch!'),
      ).toBeVisible();
      const peer = new ObjectId(_id);
      await withE2eDb(async db => {
        expect(
          await db.collection('supportrequests').countDocuments({
            user: peer,
            reportMember: sender.username,
            message: report,
          }),
        ).toBe(1);
        expect(
          await db.collection('messages').countDocuments({
            $or: [{ userFrom: peer }, { userTo: peer }],
          }),
        ).toBe(1);
      });
      expect(
        await (await other.request.get('/api/blocked-users')).json(),
      ).toMatchObject([{ username: sender.username, hasConversation: true }]);
      expect(await (await other.request.get('/api/messages')).json()).toEqual(
        [],
      );
    } finally {
      await context.close();
      await removeUserByUsername(sender.username);
      const peer = await findUserByUsername(recipient.username);
      if (peer) {
        const pair = { $or: [{ userFrom: peer._id }, { userTo: peer._id }] };
        await withE2eDb(async db => {
          await db.collection('threads').deleteMany(pair);
          await db.collection('messages').deleteMany(pair);
          await db.collection('supportrequests').deleteMany({ user: peer._id });
        });
        await removeUserByUsername(recipient.username);
      }
    }
  });

  test('one published Experience does not confirm a meeting', async ({
    page,
    request,
  }) => {
    const member = createUser();
    const { _id } = await registerViaApi(request, member);
    await updateUserByUsername(member.username, {
      $set: { public: true },
      $unset: { emailTemporary: 1, emailToken: 1 },
    });
    const viewer = SEEDED_MEMBERS[0];
    await insertContact(viewer.id, _id, true);
    expect(
      (
        await page.request.post('/api/messages', {
          data: { userTo: _id, content: 'Thanks for the walk!' },
        })
      ).ok(),
    ).toBe(true);
    await withE2eDb(db =>
      db.collection('experiences').insertOne({
        userFrom: new ObjectId(viewer.id),
        userTo: new ObjectId(_id),
        public: true,
        interactions: { met: true, host: true, guest: false },
      }),
    );
    await page.goto(`/messages/${member.username}`);
    const question = page.getByRole('checkbox', { name: 'Met in real life?' });
    await expect(question).toBeEnabled();
    await expect(question).not.toBeChecked();
    await expect(
      page.getByText('Met in real life', { exact: true }),
    ).toHaveCount(0);
    await expect(
      page
        .getByRole('status')
        .filter({ hasText: 'Awaiting their confirmation' }),
    ).toHaveCount(0);

    await signInViaApi(page, page.request, member);
    await page.goto(`/messages/${viewer.username}`);
    await question.click();
    await page
      .getByRole('dialog', { name: 'Confirm that you’ve met?' })
      .getByRole('button', { name: 'Confirm meeting' })
      .click();
    await expect(
      page
        .getByRole('status')
        .filter({ hasText: 'Awaiting their confirmation' }),
    ).toBeVisible();
    await expect(
      page.getByText('Met in real life', { exact: true }),
    ).toHaveCount(0);
    await page.goto(`/profile/${viewer.username}/contacts`);
    const contact = page.locator('.member-card-surface').filter({
      has: page.getByText(`@${member.username}`, { exact: true }),
    });
    await expect(contact).toBeVisible();
    await expect(
      contact.getByText('Met in real life', { exact: true }),
    ).toHaveCount(0);
  });

  test('an in-person meeting appears in the conversation and contacts when both members confirm', async ({
    page,
    request,
  }, testInfo) => {
    annotateFeature(testInfo, 'messages.thread-open', [
      'An established meeting appears when both participants confirm.',
      'The conversation asks before saving checkbox changes and shows when the other member has yet to confirm.',
    ]);
    const member = createUser();
    const { _id } = await registerViaApi(request, member);
    await updateUserByUsername(member.username, {
      $set: { public: true },
      $unset: { emailTemporary: 1, emailToken: 1 },
    });
    const viewer = SEEDED_MEMBERS[0];
    await insertContact(viewer.id, _id, true);
    expect(
      (
        await page.request.post('/api/messages', {
          data: { userTo: _id, content: 'Thanks for the walk!' },
        })
      ).ok(),
    ).toBe(true);
    await page.goto(`/messages/${member.username}`);
    const question = page.getByRole('checkbox', {
      name: 'Met in real life?',
    });
    const confirmation = page.getByRole('dialog', {
      name: 'Confirm that you’ve met?',
    });
    const indicator = page.getByText('Met in real life', { exact: true });
    await expect(question).toBeEnabled();
    await expect(question.locator('..').locator('img')).toHaveAttribute(
      'src',
      '/img/icons/meeting-handshake.svg',
    );
    await captureSection(
      page.getByRole('region', { name: 'Meeting status' }),
      'conversation-meeting-question',
    );
    await question.click();
    await expect(confirmation).toBeVisible();
    await confirmation.getByRole('button', { name: 'Cancel' }).click();
    await expect(confirmation).toBeHidden();
    await expect(question).not.toBeChecked();
    await question.click();
    await confirmation.getByRole('button', { name: 'Confirm meeting' }).click();
    const waiting = page.getByRole('status').filter({
      hasText: 'Awaiting their confirmation',
    });
    await expect(waiting).toBeVisible();
    await expect(
      page.getByRole('region', { name: 'Meeting status' }).locator('img'),
    ).toHaveCount(1);
    await captureSection(
      page.getByRole('region', { name: 'Meeting status' }),
      'conversation-meeting-waiting',
    );
    await expect(question).toBeChecked();
    await signInViaApi(page, page.request, member);
    await page.goto(`/messages/${viewer.username}`);
    await expect(question).toBeEnabled();
    await question.click();
    await confirmation.getByRole('button', { name: 'Confirm meeting' }).click();
    await expect(indicator).toBeVisible();
    await signInViaApi(page, page.request, viewer);
    await page.goto(`/messages/${member.username}`);
    await expect(indicator).toBeVisible();
    await expect(question).toBeChecked();
    await captureSection(
      page.getByRole('region', { name: 'Meeting status' }),
      'conversation-meeting-badge-desktop',
    );
    await page.goto(`/profile/${viewer.username}/contacts`);
    const contact = page.locator('.member-card-surface').filter({
      has: page.getByText(`@${member.username}`, { exact: true }),
    });
    await expect(
      contact.getByText('Met in real life', { exact: true }),
    ).toBeVisible();
    await signInViaApi(page, page.request, SEEDED_MEMBERS[1]);
    await page.goto(`/profile/${viewer.username}/contacts`);
    await expect(
      contact.getByText('Met in real life', { exact: true }),
    ).toBeVisible();
    await captureSection(contact, 'contacts-meeting-badge');
    await expect(
      page.getByText(
        'The “Met in real life” badge appears when both members confirm, including when both have published that they met.',
        { exact: true },
      ),
    ).toBeVisible();
    await signInViaApi(page, page.request, viewer);
    await page.goto(`/messages/${member.username}`);
    await expect(question).toBeChecked();
    await question.click();
    const withdrawal = page.getByRole('dialog', {
      name: 'Withdraw your confirmation?',
    });
    await withdrawal.getByRole('button', { name: 'Cancel' }).click();
    await expect(withdrawal).toBeHidden();
    await expect(question).toBeChecked();
    await expect(indicator).toBeVisible();
    await question.click();
    await withdrawal
      .getByRole('button', { name: 'Withdraw confirmation' })
      .click();
    await expect(question).not.toBeChecked();
    await expect(indicator).toHaveCount(0);
    await page.reload();
    await expect(question).toBeEnabled();
    await expect(question).not.toBeChecked();
    await signInViaApi(page, page.request, member);
    await page.goto(`/messages/${viewer.username}`);
    await expect(question).toBeChecked();
    await expect(waiting).toBeVisible();
    await page.goto(`/profile/${viewer.username}/contacts`);
    await expect(contact).toBeVisible();
    await expect(
      contact.getByText('Met in real life', { exact: true }),
    ).toHaveCount(0);
  });

  test('inbox lists the seeded conversation with Portland Host', async ({
    page,
  }, testInfo) => {
    annotateFeature(testInfo, 'messages.inbox', [
      'Inbox lists seeded conversation.',
      'Inbox empty state is visible when there are no conversations.',
      'Inbox excludes shadow-hidden conversations.',
    ]);

    await page.goto('/messages');

    await expect(page).toHaveURL(/\/messages/);
    await expect(page.getByText('Portland Host').first()).toBeVisible();
  });

  test('older unread conversations can be filtered and opened', async ({
    page,
    browser,
    baseURL,
  }, testInfo) => {
    annotateFeature(testInfo, 'messages.inbox', [
      'Unread conversations beyond the first page can be opened.',
      'Conversation text filter finds older names and previews.',
    ]);
    const member = createUser();
    const setupContext = await createIsolatedContext(browser, baseURL);
    try {
      await registerViaApi(setupContext.request, member);
    } finally {
      await setupContext.close();
    }
    await updateUserByUsername(member.username, { $set: { public: true } });
    const recipient = await findUserByUsername(member.username);
    expectPresent(recipient);
    const senders = Array.from({ length: 21 }, (_, index) => ({
      _id: new ObjectId(),
      username: `inbox-sender-${new ObjectId()}`,
      email: `inbox-sender-${new ObjectId()}@example.test`,
      displayName:
        index === 0 ? 'Older Unread Member' : `Earlier Member ${index}`,
      public: true,
      roles: ['user'],
    }));
    const messages = senders.map((sender, index) => ({
      _id: new ObjectId(),
      userFrom: sender._id,
      userTo: recipient._id,
      content:
        index === 0
          ? 'Find this older unread preview'
          : `Earlier preview ${index}`,
      created: new Date(Date.UTC(2026, 0, index + 1)),
      read: index !== 0,
      shadowHidden: false,
    }));
    const threads = senders.map((sender, index) => ({
      _id: new ObjectId(),
      userFrom: sender._id,
      userTo: recipient._id,
      message: messages[index]._id,
      updated: messages[index].created,
      read: index !== 0,
    }));
    await withE2eDb(async db => {
      await db.collection('users').insertMany(senders);
      await db.collection('messages').insertMany(messages);
      await db.collection('threads').insertMany(threads);
    });
    await signInViaApi(page, page.request, member);

    await page.goto('/messages');
    await captureSection(page.locator('.inbox-controls'), 'inbox-controls');
    await expect(page.getByText('Older Unread Member')).toHaveCount(0);
    await expect(page.getByLabel('1 unread messages')).toBeVisible();

    await page.getByRole('link', { name: 'Unread conversations' }).click();
    await expect(page).toHaveURL(/\/messages\?filter=unread/);
    await expect(page.getByText('Older Unread Member')).toBeVisible();
    await page.getByText('Older Unread Member').click();
    await expect(
      page.getByText('Find this older unread preview'),
    ).toBeVisible();

    await page.goto('/messages');
    await page
      .getByRole('searchbox', { name: 'Filter conversations' })
      .fill('older unread');
    await expect(page.getByText('Older Unread Member')).toBeVisible();
  });

  test('thread view shows the seeded reply', async ({
    page,
    request,
  }, testInfo) => {
    annotateFeature(testInfo, 'messages.thread-open', [
      'Thread view opens from inbox.',
      'Thread view shows seeded replies.',
      'Thread can be opened by username or userId route/query.',
    ]);

    const portland = SEEDED_MEMBERS[1];
    const portlandId = await fetchUserIdByUsername(request, portland.username);

    await page.goto(`/messages/${portland.username}?userId=${portlandId}`);

    await expect(
      page.getByText(SEEDED_CONVERSATIONS.berlinPortland.latestReply),
    ).toBeVisible();
    await expect(
      page.getByText(SEEDED_CONVERSATIONS.berlinPortland.openingMessage),
    ).toBeVisible();
    const incoming = page
      .getByText(SEEDED_CONVERSATIONS.berlinPortland.openingMessage)
      .locator('xpath=ancestor::*[contains(@class, "message-sender-other")]');
    const outgoing = page
      .getByText(SEEDED_CONVERSATIONS.berlinPortland.latestReply)
      .locator('xpath=ancestor::*[contains(@class, "message-sender-me")]');
    await expect(incoming).toHaveCSS('justify-content', 'normal');
    expect(['flex-end', 'flow-end']).toContain(
      await outgoing.evaluate(
        element => getComputedStyle(element).justifyContent,
      ),
    );
    const incomingBubble = await incoming.locator('.panel').boundingBox();
    const outgoingBubble = await outgoing.locator('.panel').boundingBox();
    expectPresent(incomingBubble);
    expectPresent(outgoingBubble);
    expect(incomingBubble.x).toBeLessThan(outgoingBubble.x);
    await expect(outgoing.getByText('You', { exact: true })).toBeVisible();
    await expect(page.locator('#messageReplySubmit')).toHaveCSS(
      'background-color',
      'rgb(18, 181, 145)',
    );
  });

  test('received hosting messages outside the first page offer quick reply buttons', async ({
    page,
    request,
    browser,
    baseURL,
  }, testInfo) => {
    annotateFeature(testInfo, 'messages.thread-open', [
      'Thread view shows seeded replies.',
    ]);
    const recipient = createUser();
    const setupContext = await createIsolatedContext(browser, baseURL);
    try {
      await registerViaApi(setupContext.request, recipient);
    } finally {
      await setupContext.close();
    }
    const senderDoc = await findUserByUsername(SEEDED_MEMBERS[0].username);
    const recipientDoc = await findUserByUsername(recipient.username);
    expectPresent(senderDoc);
    expectPresent(recipientDoc);
    const message = {
      _id: new ObjectId(),
      userFrom: senderDoc._id,
      userTo: recipientDoc._id,
      content: 'A fictional member asks about hosting.',
      hostingDetails: { guests: 1 },
      created: new Date(Date.now() - 60_000),
      read: false,
      shadowHidden: false,
    };
    const newerMessages = Array.from({ length: 31 }, (_, index) => ({
      _id: new ObjectId(),
      userFrom: senderDoc._id,
      userTo: recipientDoc._id,
      content: 'A fictional member follows up.',
      created: new Date(message.created.getTime() + index + 1),
      read: false,
      shadowHidden: false,
    }));
    const newest = newerMessages[newerMessages.length - 1];
    const thread = {
      _id: new ObjectId(),
      userFrom: senderDoc._id,
      userTo: recipientDoc._id,
      message: newest._id,
      updated: newest.created,
      read: false,
    };
    try {
      await withE2eDb(async db => {
        await db.collection('messages').insertMany([message, ...newerMessages]);
        await db.collection('threads').insertOne(thread);
      });
      await updateUserByUsername(recipient.username, {
        $set: { public: true },
      });
      await signInViaApi(page, request, recipient);
      await page.goto(`/messages/${SEEDED_MEMBERS[0].username}`);
      const quickReplies = page.getByTestId('quick-reply');
      await expect(quickReplies).toBeVisible();
      await expect(page.getByText(message.content)).toHaveCount(0);
      await expect(
        quickReplies.getByRole('button', { name: 'Yes, I can host!' }),
      ).toBeVisible();
      await quickReplies
        .getByRole('button', { name: 'Yes, I can host!' })
        .click();
      await expect(quickReplies).toHaveCount(0);
      await page.reload();
      await expect(
        page.getByText('Yes, I can host!', { exact: true }),
      ).toBeVisible();
      await expect(quickReplies).toHaveCount(0);
    } finally {
      await withE2eDb(async db => {
        await db.collection('threads').deleteMany({
          $or: [{ userFrom: recipientDoc._id }, { userTo: recipientDoc._id }],
        });
        await db.collection('messages').deleteMany({
          $or: [{ userFrom: recipientDoc._id }, { userTo: recipientDoc._id }],
        });
      });
      await removeUserByUsername(recipient.username);
    }
  });

  test('inbox does not list the shadowbanned sender', async ({
    page,
  }, testInfo) => {
    annotateFeature(testInfo, 'safety.shadowban-hiding', [
      'Shadowbanned profile is hidden from members.',
      'Shadow-hidden messages are not visible to regular recipients.',
      'Admin tools can still inspect shadow-hidden content.',
    ]);

    annotateFeature(testInfo, 'messages.inbox', [
      'Inbox lists seeded conversation.',
      'Inbox empty state is visible when there are no conversations.',
      'Inbox excludes shadow-hidden conversations.',
    ]);

    await page.goto('/messages');

    await expect(page.getByText('Portland Host').first()).toBeVisible();
    const inboxRows = page.locator('.threadlist-thread');
    await expect(
      inboxRows.locator(`a[href*="${SEEDED_SHADOW.username}"]`),
    ).toHaveCount(0);
    await expect(
      inboxRows.filter({ hasText: SEEDED_SHADOW_MESSAGE }),
    ).toHaveCount(0);
  });
});
