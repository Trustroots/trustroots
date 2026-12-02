import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { ObjectId } from 'mongodb';
import { annotateFeature, expect, test } from '../../support/fixtures.mts';
import {
  createUser,
  SEEDED_ADMIN,
  createIsolatedContext,
  registerViaApi,
  signIn,
  signInViaApi,
} from '../../support/helpers.mts';
import { withE2eDb } from '../../support/db.mts';

test('Support can find and read unreported member threads', async ({
  page,
  request,
}, testInfo) => {
  annotateFeature(testInfo, 'admin.support-team', [
    'Support member search opens unreported conversations with audited, read-only access.',
  ]);
  const member = createUser({ firstName: 'Fictional', lastName: 'Member' });
  const peer = createUser({ firstName: 'Fictional', lastName: 'Peer' });
  const support = createUser({ firstName: 'Fictional', lastName: 'Support' });
  for (const user of [member, peer, support])
    await registerViaApi(request, user);
  const fixture = await withE2eDb(async db => {
    const users = db.collection('users');
    const memberId = (await users.findOne({ username: member.username }))!._id;
    const peerId = (await users.findOne({ username: peer.username }))!._id;
    const supportId = (await users.findOne({ username: support.username }))!
      ._id;
    const deletedId = new ObjectId();
    await users.updateOne(
      { _id: supportId },
      { $set: { roles: ['user', 'support-team'] } },
    );
    const created = new Date();
    const reply = new Date(created.getTime() + 1000);
    await db.collection('messages').insertMany([
      {
        userFrom: memberId,
        userTo: peerId,
        created,
        content: 'Fictional greeting',
      },
      {
        userFrom: peerId,
        userTo: memberId,
        created: reply,
        content: 'Fictional hidden reply',
        read: false,
        shadowHidden: true,
      },
      {
        userFrom: deletedId,
        userTo: memberId,
        created,
        content: 'Fictional retained message',
      },
    ]);
    await db.collection('threads').insertMany([
      { userFrom: peerId, userTo: memberId, updated: reply, read: false },
      { userFrom: deletedId, userTo: memberId, updated: created, read: false },
    ]);
    return { memberId, peerId, supportId };
  });

  await signInViaApi(page, request, support);
  await page.goto('/admin/support/members');
  await page.getByLabel('Name, username or email').fill(member.username);
  await page.getByRole('button', { name: 'Search members' }).click();
  await page.getByRole('link', { name: new RegExp(member.username) }).click();
  await page.getByRole('link', { name: 'View threads' }).click();
  const table = page.getByRole('table', { name: 'Threads' });
  const rows = table.getByRole('row');
  await rows
    .filter({ hasText: peer.username })
    .getByRole('link', { name: 'Read thread' })
    .click();
  await expect(page.getByText('Fictional greeting')).toBeVisible();
  await expect(page.getByText('Fictional hidden reply')).toBeVisible();
  await expect(page.getByText('Fictional retained message')).toHaveCount(0);
  await page.goBack();
  await rows
    .filter({ hasText: 'Unknown' })
    .getByRole('link', { name: 'Read thread' })
    .click();
  await expect(page.getByText('Fictional retained message')).toBeVisible();

  await withE2eDb(async db => {
    const { memberId, peerId, supportId } = fixture;
    const replyPair = { userFrom: peerId, userTo: memberId };
    expect(await db.collection('messages').findOne(replyPair)).toMatchObject({
      read: false,
    });
    expect(await db.collection('threads').findOne(replyPair)).toMatchObject({
      read: false,
    });
    const audit = db.collection('auditlogs');
    expect(
      await audit.findOne({
        user: supportId,
        route: '/api/admin/threads',
        body: { userId: memberId.toString() },
      }),
    ).toBeTruthy();
    expect(
      await audit.findOne({
        user: supportId,
        route: '/api/admin/messages',
        body: { user1: peerId.toString(), user2: memberId.toString() },
      }),
    ).toBeTruthy();
  });
});

test('support can open the alert link and read only outgoing messages in its window', async ({
  browser,
  baseURL,
}, testInfo) => {
  annotateFeature(testInfo, 'admin.support-team', [
    'Support can review outgoing messages within a recipient-limit alert window.',
  ]);
  const context = await createIsolatedContext(browser, baseURL);
  const page = await context.newPage();
  const sender = createUser({ firstName: 'Fictional', lastName: 'Sender' });
  const recipient = createUser({
    firstName: 'Fictional',
    lastName: 'Recipient',
  });
  const support = createUser({ firstName: 'Fictional', lastName: 'Reviewer' });
  const rejected = 'Fictional rejected message';
  const visible = 'Fictional outgoing message';
  const excluded = [
    'Fictional earlier message',
    'Fictional incoming reply',
    'Fictional later message',
    rejected,
  ];
  try {
    for (const user of [sender, recipient, support]) {
      await registerViaApi(context.request, user);
    }
    const { senderId, recipientId } = await withE2eDb(async db => {
      const users = db.collection('users');
      const senderId = (await users.findOne({ username: sender.username }))!
        ._id;
      const recipientId = (await users.findOne({
        username: recipient.username,
      }))!._id;
      await users.updateOne({ _id: senderId }, { $set: { public: true } });
      await users.updateOne(
        { username: support.username },
        { $set: { roles: ['user', 'support-team'] } },
      );
      const now = Date.now();
      await db.collection('messages').insertMany([
        {
          userFrom: senderId,
          userTo: recipientId,
          created: new Date(now - 1000),
          content: visible,
          shadowHidden: true,
        },
        ...Array.from({ length: 15 }, () => ({
          userFrom: senderId,
          userTo: new ObjectId(),
          created: new Date(now - 1000),
          content: 'Fictional recent greeting',
        })),
        {
          userFrom: senderId,
          userTo: recipientId,
          created: new Date(now - 2 * 60 * 60 * 1000),
          content: excluded[0],
        },
        {
          userFrom: recipientId,
          userTo: senderId,
          created: new Date(now - 1000),
          content: excluded[1],
        },
      ]);
      return { senderId, recipientId };
    });
    await signInViaApi(page, context.request, sender);
    const sent = await context.request.post('/api/messages', {
      data: { userTo: recipientId.toString(), content: rejected },
    });
    expect(sent.status(), await sent.text()).toBe(429);

    const reviewPath = await withE2eDb(async db => {
      const review = (await db
        .collection('messagethrottlereviews')
        .findOne({ sender: senderId }))!;
      const job = (await db.collection('agendaJobs').findOne({
        name: 'send email',
        'data.subject': 'Member reached the messaging recipient limit',
        'data.text': { $regex: `/admin/user\\?id=${senderId}` },
      }))!;
      const link = /Review outgoing messages: <(https?:\/\/[^>]+)>/.exec(
        job.data.text,
      )?.[1];
      expect(link).toBeTruthy();
      expect(job.data.text).not.toContain(visible);
      expect(job.data.text).not.toContain(recipient.username);
      await db.collection('messages').insertOne({
        userFrom: senderId,
        userTo: recipientId,
        created: new Date(review.windowEnd.getTime() + 1),
        content: excluded[2],
      });
      const pathname = new URL(link!).pathname;
      expect(pathname).toBe(`/admin/support/message-reviews/${review._id}`);
      expect(
        (
          await context.request.get(
            `/api/admin/support-message-reviews/${review._id}`,
          )
        ).status(),
      ).toBe(403);
      return pathname;
    });
    await context.clearCookies();
    await signIn(page, support);
    await page.goto(reviewPath);
    await expect(
      page.getByRole('heading', { name: 'Review outgoing messages' }),
    ).toBeVisible();
    await expect(page.getByRole('main').getByText(/to .* UTC/)).toBeVisible();
    await expect(
      page.getByText(`To ${recipient.username}`, { exact: false }),
    ).toBeVisible();
    await expect(page.getByText(visible)).toBeVisible();
    await expect(page.getByText('Hidden message')).toBeVisible();
    for (const content of excluded) {
      await expect(page.getByText(content)).toHaveCount(0);
    }
    await page.getByRole('button', { name: 'Repeated messages' }).click();
    const confirmation = page.getByRole('dialog', {
      name: 'Confirm admin access',
    });
    await confirmation.getByLabel('Current password').fill(support.password);
    await confirmation.getByRole('button', { name: 'Continue' }).click();
    const repeated = page.getByRole('region', { name: 'Repeated messages' });
    await expect(repeated.getByText('Fictional recent greeting')).toHaveCount(
      1,
    );
    await expect(repeated.getByText('15 sends · 15 recipients')).toBeVisible();
    await expect(repeated.getByText(visible)).toHaveCount(0);
  } finally {
    await context.close();
  }
});

test('Support team can open a hidden member profile', async ({
  browser,
  baseURL,
}, testInfo) => {
  annotateFeature(testInfo, 'admin.support-team', [
    'Support can open hidden profiles and see a limited username report.',
  ]);
  const context = await createIsolatedContext(browser, baseURL);
  const page = await context.newPage();
  const support = createUser();
  const member = createUser();
  const bio = 'I enjoy repairing bicycles and sharing stories with travellers.';
  const usernames = [support.username, member.username];
  try {
    for (const user of [support, member]) {
      await registerViaApi(context.request, user);
    }
    await withE2eDb(async db => {
      const users = db.collection('users');
      await users.updateOne(
        { username: support.username },
        { $set: { roles: ['user', 'support-team'] } },
      );
      await users.updateOne(
        { username: member.username },
        { $set: { description: bio, roles: ['user', 'shadowban'] } },
      );
    });
    await signInViaApi(page, context.request, support);
    await page.goto(`/admin/user/${member.username}`);
    await expect(
      page.getByText('Hidden profile', { exact: true }),
    ).toBeVisible();
    await expect(page.getByText(bio, { exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Suspend' })).toBeVisible();
    await expect(
      page.getByRole('button', { name: 'Delete member' }),
    ).toHaveCount(0);
    await page.getByRole('link', { name: 'View profile' }).click();
    await expect(page.getByText(bio, { exact: true })).toBeVisible();

    const report = await page.request.post('/api/admin/user', {
      headers: { 'X-Trustroots-Request': '1' },
      data: { username: member.username },
    });
    expect(report.status()).toBe(403);
  } finally {
    await context.close();
    await withE2eDb(db =>
      db.collection('users').deleteMany({ username: { $in: usernames } }),
    );
  }
});

test('support can triage a report and investigate only its verified member pair', async ({
  browser,
  baseURL,
}, testInfo) => {
  annotateFeature(testInfo, 'admin.support-team', [
    'Support can triage requests and inspect linked conversations and experiences.',
    'Support can search for a member from the top of the inbox.',
  ]);
  const context = await createIsolatedContext(browser, baseURL);
  const page = await context.newPage();
  const reporter = createUser({ firstName: 'Fictional', lastName: 'Reporter' });
  const target = createUser({ firstName: 'Fictional', lastName: 'Member' });
  const support = createUser({ firstName: 'Fictional', lastName: 'Support' });
  const supportObserver = createUser({
    firstName: 'Fictional',
    lastName: 'Observer',
  });
  let requestId: string | undefined;
  let targetId: string | undefined;
  const replyId = new ObjectId();
  try {
    for (const user of [reporter, target, support, supportObserver])
      await registerViaApi(context.request, user);
    await withE2eDb(async db => {
      const reporterDoc = (await db
        .collection('users')
        .findOne({ username: reporter.username }))!;
      const targetDoc = (await db
        .collection('users')
        .findOne({ username: target.username }))!;
      targetId = targetDoc._id.toString();
      const supportDoc = (await db
        .collection('users')
        .findOne({ username: support.username }))!;
      const observerDoc = (await db
        .collection('users')
        .findOne({ username: supportObserver.username }))!;
      await db
        .collection('users')
        .updateMany(
          { _id: { $in: [supportDoc._id, observerDoc._id] } },
          { $set: { roles: ['user', 'support-team'] } },
        );
      await db
        .collection('users')
        .updateOne(
          { _id: targetDoc._id },
          { $set: { roles: ['user', 'shadowban'], public: false } },
        );
      await db.collection('messages').insertMany([
        ...[
          reporterDoc._id,
          supportDoc._id,
          observerDoc._id,
          reporterDoc._id,
        ].map(userTo => ({
          userFrom: targetDoc._id,
          userTo,
          content: '<p>Fictional repeated invitation</p>',
          created: new Date(Date.now() - 1000),
        })),
        {
          userFrom: targetDoc._id,
          userTo: reporterDoc._id,
          content: '<p>Fictional hidden context</p>',
          created: new Date(),
          read: false,
          shadowHidden: true,
        },
        {
          userFrom: reporterDoc._id,
          userTo: targetDoc._id,
          content: '<p>Fictional reply</p>',
          created: new Date(),
          read: false,
        },
        {
          userFrom: targetDoc._id,
          userTo: supportDoc._id,
          content: '<p>Unrelated conversation</p>',
          created: new Date(),
          read: false,
        },
      ]);
      await db.collection('experiences').insertOne({
        userFrom: reporterDoc._id,
        userTo: targetDoc._id,
        created: new Date(),
        public: false,
        recommend: 'no',
        feedbackPublic: 'Fictional unpublished feedback',
      });
    });
    await signInViaApi(page, context.request, reporter);
    await page.goto(`/support?report=${target.username}`);
    await expect(
      page.getByText(/Reporting this member lets our support team read/),
    ).toBeVisible();
    const sent = await context.request.post('/api/support', {
      headers: { 'X-Trustroots-Request': '1' },
      data: {
        reportMember: target.username,
        message: 'Fictional report for support investigation.',
      },
    });
    expect(sent.ok()).toBeTruthy();
    requestId = await withE2eDb(async db => {
      const report = (await db
        .collection('supportrequests')
        .findOne({ reportMember: target.username }))!;
      expect(report.reportedUser).toBeTruthy();
      return report._id.toString();
    });
    expect((await context.request.get('/api/admin/support')).status()).toBe(
      403,
    );
    await signInViaApi(page, context.request, support);
    await page.goto('/admin/support');
    await expect(
      page.getByRole('heading', { name: 'Support inbox' }),
    ).toBeVisible();
    await page.getByRole('link', { name: 'Member search' }).click();
    await expect(page).toHaveURL('/admin/support/members');
    const memberSearch = page.getByRole('region', { name: 'Member search' });
    const requestQueue = page.getByRole('region', { name: 'Request queue' });
    await expect(memberSearch).toBeVisible();
    await expect(requestQueue).toHaveCount(0);
    await page.getByLabel('Name, username or email').fill(target.username);
    await page.getByRole('button', { name: 'Search members' }).click();
    await expect(
      page.getByRole('link', {
        name: new RegExp(`${target.username} \\(Fictional Member\\)`),
      }),
    ).toBeVisible();
    await expect(
      page.getByRole('link', {
        name: new RegExp(`${target.username} \\(Fictional Member\\)`),
      }),
    ).toHaveAttribute(
      'href',
      `/admin/support/member/${encodeURIComponent(target.username)}`,
    );
    await page.getByRole('link', { name: 'Support inbox' }).click();
    await expect(page).toHaveURL('/admin/support');
    await expect(
      page.getByRole('heading', { name: 'Support inbox' }),
    ).toBeVisible();
    await page.goto(`/admin/support/member/${targetId}`);
    await expect(page).toHaveURL(
      new RegExp(`/admin/support/member/${target.username}$`),
    );
    await page.goto('/admin/support');
    await page
      .getByRole('button', {
        name: new RegExp(`${reporter.username} · Report a member`),
      })
      .click();
    await expect(
      page.getByText('Fictional report for support investigation.'),
    ).toBeVisible();
    await expect(page).toHaveURL(
      new RegExp(`/admin/support/requests/${requestId}$`),
    );
    await page.goBack();
    await expect(page).toHaveURL('/admin/support');
    await page.goForward();
    await expect(page).toHaveURL(
      new RegExp(`/admin/support/requests/${requestId}$`),
    );
    await page.getByLabel('Reply to requester').fill('Fictional support reply');
    await page.getByRole('button', { name: 'Send reply' }).click();
    await expect(
      page.getByText(/Reply could not be queued\. Your draft is still here/),
    ).toBeVisible();
    await expect(page.getByLabel('Reply to requester')).toHaveValue(
      'Fictional support reply',
    );
    await page.route(
      `**/api/admin/support/${requestId}/replies`,
      async route => {
        if (route.request().method() !== 'POST') return route.continue();
        await route.fulfill({
          status: 201,
          contentType: 'application/json',
          body: JSON.stringify({
            _id: replyId.toHexString(),
            request: requestId,
            direction: 'outbound',
            kind: 'reply',
            body: 'Fictional support reply',
            createdAt: new Date().toISOString(),
            authorName: 'Fictional Support',
            deliveryState: 'captured',
          }),
        });
      },
    );
    await page.getByRole('button', { name: 'Send reply' }).click();
    await expect(page.getByText('Fictional support reply')).toBeVisible();
    await expect(
      page.getByText('Captured for testing (not sent)'),
    ).toBeVisible();
    await page.unroute(`**/api/admin/support/${requestId}/replies`);
    await withE2eDb(async db => {
      const supportDoc = (await db
        .collection('users')
        .findOne({ username: support.username }))!;
      await db.collection('supportmessages').insertOne({
        _id: replyId,
        request: new ObjectId(requestId!),
        direction: 'outbound',
        kind: 'reply',
        body: 'Fictional support reply',
        createdAt: new Date(),
        authorId: supportDoc._id,
        authorName: 'Fictional Support',
        emailFrom: 'support@example.test',
        emailTo: reporter.email,
        messageId: `<${replyId.toHexString()}@example.test>`,
        deliveryState: 'captured',
        attempts: 1,
      });
    });
    await page
      .getByLabel('Search requests')
      .fill('Fictional report for support');
    await expect(page).toHaveURL(/q=Fictional\+report\+for\+support/);
    await page.locator('#support-status').selectOption('all');
    await page.getByLabel('Category').selectOption('reportMember');
    await expect(page).toHaveURL(
      new RegExp(
        `/admin/support/requests/${requestId}\\?status=all&category=reportMember&q=Fictional\\+report\\+for\\+support$`,
      ),
    );
    await page.reload();
    await expect(page.getByText('Fictional support reply')).toBeVisible();
    const observerContext = await createIsolatedContext(browser, baseURL);
    try {
      const observerPage = await observerContext.newPage();
      await signInViaApi(
        observerPage,
        observerContext.request,
        supportObserver,
      );
      await observerPage.goto(
        `/admin/support/requests/${requestId}?status=all&category=reportMember&q=Fictional+report+for+support`,
      );
      await expect(
        observerPage.getByText('Fictional support reply'),
      ).toBeVisible();
      await expect(
        observerPage.getByText('Captured for testing (not sent)'),
      ).toBeVisible();
    } finally {
      await observerContext.close();
    }
    await page.getByRole('button', { name: 'View conversation' }).click();
    await expect(page.getByText('Fictional hidden context')).toBeVisible();
    await expect(page.getByText('Fictional reply')).toBeVisible();
    await expect(page.getByText('Unrelated conversation')).toHaveCount(0);
    await page.getByRole('button', { name: 'Mark solved' }).click();
    await expect(
      page.getByRole('button', { name: 'Reopen request' }),
    ).toBeVisible();
    await page.getByRole('button', { name: 'Repeated messages' }).click();
    const repeated = page.getByRole('region', { name: 'Repeated messages' });
    await expect(
      repeated.getByText('Fictional repeated invitation'),
    ).toHaveCount(1);
    await expect(repeated.getByText('4 sends · 3 recipients')).toBeVisible();
    await expect(repeated.getByText('Unrelated conversation')).toHaveCount(0);
    await page.getByRole('button', { name: 'View experiences' }).click();
    await expect(
      page.getByText('Fictional unpublished feedback'),
    ).toBeVisible();
    const queue = page.getByRole('region', { name: 'Request queue' });
    const details = page.getByRole('region', { name: 'Support request' });
    const queueBox = await queue.boundingBox();
    const detailsBox = await details.boundingBox();
    expect(queueBox!.x + queueBox!.width).toBeLessThan(detailsBox!.x);
    await expect(
      page.getByRole('button', { name: 'View experiences' }),
    ).toHaveAttribute('aria-pressed', 'true');
    const desktopViewport = page.viewportSize();
    await page.setViewportSize({ width: 375, height: 812 });
    const mobileQueue = await queue.boundingBox();
    const mobileDetails = await details.boundingBox();
    expect(mobileDetails!.y).toBeGreaterThan(
      mobileQueue!.y + mobileQueue!.height,
    );
    expect(
      await page
        .locator('html')
        .evaluate(element => element.scrollWidth <= element.clientWidth),
    ).toBe(true);
    await page.screenshot({
      path: testInfo.outputPath('support-inbox-mobile.png'),
      fullPage: true,
    });
    await testInfo.attach('Support inbox mobile', {
      path: testInfo.outputPath('support-inbox-mobile.png'),
      contentType: 'image/png',
    });
    await page.setViewportSize(desktopViewport!);
    await page.screenshot({
      path: testInfo.outputPath('support-inbox.png'),
      fullPage: true,
    });
    await testInfo.attach('Support inbox', {
      path: testInfo.outputPath('support-inbox.png'),
      contentType: 'image/png',
    });
    if (process.env.TRUSTROOTS_E2E_SCREENSHOTS === 'true') {
      const screenshotsDir =
        process.env.TRUSTROOTS_E2E_SCREENSHOTS_DIR ||
        path.join(import.meta.dirname, '../../../../tmp/screenshots');
      fs.mkdirSync(screenshotsDir, { recursive: true });
      fs.copyFileSync(
        testInfo.outputPath('support-inbox.png'),
        path.join(screenshotsDir, `${testInfo.project.name}-support-inbox.png`),
      );
      fs.writeFileSync(
        path.join(screenshotsDir, `${testInfo.project.name}-support-inbox.url`),
        page.url(),
      );
    }
    await page
      .getByRole('link', { name: 'Reported account and notes' })
      .click();
    await expect(page).toHaveURL(
      new RegExp(`/admin/support/member/${target.username}$`),
    );
    await expect(page.getByText('shadowban', { exact: true })).toBeVisible();
    await expect(
      page.getByRole('link', { name: 'Admin user page' }),
    ).toHaveCount(0);
    await expect(
      page.getByRole('heading', { name: 'Safety notes about user' }),
    ).toBeVisible();
    const noteText = `Fictional safety follow-up ${Date.now()}`;
    await page.locator('.admin-notes .tr-editor').click();
    await page.keyboard.insertText(noteText);
    const noteSaved = page.waitForResponse(
      response =>
        new URL(response.url()).pathname === '/api/admin/notes' &&
        response.request().method() === 'POST',
    );
    await page.getByRole('button', { name: 'Save note', exact: true }).click();
    expect((await noteSaved).ok()).toBeTruthy();
    await page.reload();
    await expect(page.getByText(noteText, { exact: true })).toBeVisible();
    const denied = await context.request.post('/api/admin/user/change-role', {
      headers: { 'X-Trustroots-Request': '1' },
      data: { role: 'shadowban', action: 'remove', id: targetId },
    });
    expect(denied.status()).toBe(403);
    expect(
      (
        await context.request.post('/api/admin/messages', {
          headers: { 'X-Trustroots-Request': '1' },
          data: {},
        })
      ).status(),
    ).toBe(400);
    await withE2eDb(async db => {
      const reporterDoc = (await db
        .collection('users')
        .findOne({ username: reporter.username }))!;
      expect(
        await db
          .collection('messages')
          .countDocuments({ userTo: reporterDoc._id, read: false }),
      ).toBe(1);
      expect(
        await db
          .collection('auditlogs')
          .countDocuments({ 'params.requestId': requestId }),
      ).toBeGreaterThan(0);
    });
  } finally {
    await context.close();
  }
});

test('support request deep links preserve queue filters on reload', async ({
  browser,
  baseURL,
}, testInfo) => {
  annotateFeature(testInfo, 'admin.support-team', [
    'Support can open a request from a filterable, shareable inbox URL.',
  ]);
  const context = await createIsolatedContext(browser, baseURL);
  const page = await context.newPage();
  const support = createUser({ firstName: 'Fictional', lastName: 'Agent' });
  const requestId = new ObjectId();
  try {
    await registerViaApi(context.request, support);
    await withE2eDb(async db => {
      const supportDoc = (await db
        .collection('users')
        .findOne({ username: support.username }))!;
      await db
        .collection('users')
        .updateOne(
          { _id: supportDoc._id },
          { $set: { roles: ['user', 'support-team'] } },
        );
      await db.collection('supportrequests').insertOne({
        _id: requestId,
        category: 'other',
        sent: new Date(),
        username: 'fictional-requester',
        email: 'requester@example.test',
        message: 'Fictional deep-linked support request',
        status: 'new',
        statusRevision: 0,
      });
    });
    await signInViaApi(page, context.request, support);
    await page.goto(
      `/admin/support/requests/${requestId.toHexString()}?status=new&category=other&q=deep-linked`,
    );
    await expect(
      page.getByText('Fictional deep-linked support request'),
    ).toBeVisible();
    await expect(
      page.getByText(/^Showing 1–1 of 1 matching requests \(\d+ total\)$/),
    ).toBeVisible();
    await expect(page).toHaveURL(
      new RegExp(
        `/admin/support/requests/${requestId.toHexString()}\\?status=new&category=other&q=deep-linked$`,
      ),
    );
    await page.reload();
    await expect(
      page.getByText('Fictional deep-linked support request'),
    ).toBeVisible();
    await expect(page.locator('#support-status')).toHaveValue('new');
    await expect(page.locator('#support-category')).toHaveValue('other');
    await expect(page.getByLabel('Search requests')).toHaveValue('deep-linked');
  } finally {
    await context.close();
  }
});

test('support distinguishes requests with missing statuses from explicit open requests', async ({
  browser,
  baseURL,
}, testInfo) => {
  annotateFeature(testInfo, 'admin.support-team', [
    'Support can identify requests whose status was never confirmed.',
  ]);
  const context = await createIsolatedContext(browser, baseURL);
  const page = await context.newPage();
  const support = createUser({ firstName: 'Fictional', lastName: 'Support' });
  try {
    await registerViaApi(context.request, support);
    await withE2eDb(async db => {
      await db
        .collection('users')
        .updateOne(
          { username: support.username },
          { $set: { roles: ['user', 'support-team'] } },
        );
      await db.collection('supportrequests').insertMany([
        {
          category: 'other',
          message: 'Fictional missing status',
          email: 'missing@example.test',
          sent: new Date(),
        },
        {
          category: 'other',
          message: 'Fictional explicit open',
          email: 'open@example.test',
          status: 'open',
          sent: new Date(),
        },
      ]);
    });
    await signInViaApi(page, context.request, support);
    await page.goto('/admin/support');
    await expect(
      page.getByRole('heading', { name: 'Support inbox' }),
    ).toBeVisible();
    const counts = page.getByRole('list', { name: 'Request counts by status' });
    await expect(counts.getByText('Unconfirmed legacy status')).toBeVisible();
    await expect(
      counts
        .locator('li')
        .filter({ hasText: 'Unconfirmed legacy status' })
        .locator('strong'),
    ).toHaveText('1');
    await expect(
      counts.locator('li').filter({ hasText: /^Open/ }).locator('strong'),
    ).toHaveText('1');
    await counts
      .getByRole('button', { name: /^Unconfirmed legacy status/ })
      .click();
    await expect(page).toHaveURL(/status=unconfirmed/);
    await expect(
      counts.getByRole('button', { name: /^Unconfirmed legacy status/ }),
    ).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByText('missing@example.test')).toBeVisible();
    await expect(page.getByText('open@example.test')).toHaveCount(0);
    await counts.getByRole('button', { name: /^Open / }).click();
    await expect(page.getByText('open@example.test')).toBeVisible();
    await expect(page.getByText('missing@example.test')).toHaveCount(0);
  } finally {
    await context.close();
  }
});

test('administrators can see why a historical status was skipped during matching', async ({
  browser,
  baseURL,
}, testInfo) => {
  annotateFeature(testInfo, 'admin.support-team', [
    'Administrators can preview historical support statuses and see why unmatched tickets remain unchanged.',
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
    const importer = page.getByRole('region', {
      name: 'Zendesk status import',
    });
    await importer.getByLabel('Reduced JSON manifest').setInputFiles({
      name: 'fictional-statuses.json',
      mimeType: 'application/json',
      buffer: Buffer.from(
        JSON.stringify({
          version: 1,
          exportedAt: '2025-01-01T00:00:00.000Z',
          items: [
            {
              zendeskTicketId: 987654,
              status: 'closed',
              updatedAt: '2025-01-01T00:00:00.000Z',
              fingerprint: '0'.repeat(64),
            },
          ],
        }),
      ),
    });
    await importer
      .getByRole('button', { name: 'Preview status changes' })
      .click();
    await expect(
      importer.getByText(/0 eligible, 0 already applied, 1 skipped/),
    ).toBeVisible();
    const breakdown = importer.getByRole('table', {
      name: 'Skipped during matching',
    });
    await expect(
      breakdown.getByText(
        'No local request matches the original category, email and message',
      ),
    ).toBeVisible();
    await expect(
      breakdown.getByRole('cell', { name: '1', exact: true }),
    ).toBeVisible();
    await expect(
      importer.getByRole('button', { name: 'Apply status changes' }),
    ).toBeDisabled();
    await withE2eDb(async db => {
      expect(
        await db
          .collection('supportrequests')
          .countDocuments({ zendeskTicketId: 987654 }),
      ).toBe(0);
    });
  } finally {
    await context.close();
  }
});

test('administrators can apply historical statuses across rendered request variants', async ({
  browser,
  baseURL,
}, testInfo) => {
  annotateFeature(testInfo, 'admin.support-team', [
    'Administrators can reconcile historical status manifests with rendered support requests while preserving original request identity.',
  ]);
  const context = await createIsolatedContext(browser, baseURL);
  const page = await context.newPage();
  const administrator = createUser({
    firstName: 'Fictional',
    lastName: 'Administrator',
  });
  const oldDate = '2024-01-01T00:00:00.000Z';
  const updateDate = '2025-01-01T00:00:00.000Z';
  const historicalHtmlRequest = {
    category: 'other',
    email: 'a&b@example.test',
    message: `Please compare <one> & "two" with 'three'.`,
  };
  const historicalUrlRequest = {
    category: 'other',
    email: 'url-request@example.test',
    message: 'See www.example.org/help for details.',
  };
  const collisionRequest = {
    category: 'other',
    email: 'collision@example.test',
    message: `Compare <one> & "two" with 'three'.`,
  };
  const fingerprint = (input: typeof historicalHtmlRequest) =>
    createHash('sha256')
      .update(
        JSON.stringify([
          input.category,
          input.email.trim().toLowerCase(),
          input.message.replace(/\r\n/g, '\n').trim(),
        ]),
        'utf8',
      )
      .digest('hex');
  const historicalHtmlFingerprint = fingerprint({
    ...historicalHtmlRequest,
    email: 'a&amp;b@example.test',
    message:
      'Please compare &lt;one&gt; &amp; &quot;two&quot; with &#39;three&#39;.',
  });
  const historicalUrlFingerprint = fingerprint({
    ...historicalUrlRequest,
    message: 'See http://www.example.org/help for details.',
  });
  const collisionBaseFingerprint = fingerprint(collisionRequest);
  const collisionEscapedFingerprint = fingerprint({
    ...collisionRequest,
    email: 'collision@example.test',
    message: 'Compare &lt;one&gt; &amp; &quot;two&quot; with &#39;three&#39;.',
  });
  const requestIds = {
    html: new ObjectId(),
    url: new ObjectId(),
    collision: new ObjectId(),
  };
  try {
    await registerViaApi(context.request, administrator);
    await withE2eDb(async db => {
      await db
        .collection('users')
        .updateOne(
          { username: administrator.username },
          { $set: { roles: ['user', 'admin'] } },
        );
      await db.collection('supportrequests').insertMany([
        {
          _id: requestIds.html,
          ...historicalHtmlRequest,
          sent: new Date(oldDate),
          username: 'fictional-html-requester',
          status: 'new',
          statusRevision: 0,
        },
        {
          _id: requestIds.url,
          ...historicalUrlRequest,
          sent: new Date(oldDate),
          username: 'fictional-url-requester',
          status: 'new',
          statusRevision: 0,
        },
        {
          _id: requestIds.collision,
          ...collisionRequest,
          sent: new Date(oldDate),
          username: 'fictional-collision-requester',
          status: 'new',
          statusRevision: 0,
        },
      ]);
    });
    await signInViaApi(page, context.request, administrator);
    await page.goto('/admin/support');
    const importer = page.getByRole('region', {
      name: 'Zendesk status import',
    });
    const manifestItem = (
      zendeskTicketId: number,
      itemFingerprint: string,
    ) => ({
      zendeskTicketId,
      status: 'solved',
      updatedAt: updateDate,
      fingerprint: itemFingerprint,
    });
    await importer.getByLabel('Reduced JSON manifest').setInputFiles({
      name: 'fictional-rendered-statuses.json',
      mimeType: 'application/json',
      buffer: Buffer.from(
        JSON.stringify({
          version: 1,
          exportedAt: updateDate,
          items: [
            manifestItem(987661, historicalHtmlFingerprint),
            manifestItem(987662, historicalUrlFingerprint),
            manifestItem(987663, collisionBaseFingerprint),
            manifestItem(987664, collisionEscapedFingerprint),
          ],
        }),
      ),
    });
    await importer
      .getByRole('button', { name: 'Preview status changes' })
      .click();
    await expect(
      importer.getByText(/2 eligible, 0 already applied, 2 skipped/),
    ).toBeVisible();
    const exactMatches = importer
      .locator('details')
      .filter({ hasText: 'Exact matches (2)' });
    const exactTable = exactMatches.getByRole('table');
    await expect(exactTable).not.toBeVisible();
    await exactMatches.locator('summary').click();
    await expect(exactTable).toBeVisible();
    await exactMatches.locator('summary').click();
    await expect(exactTable).not.toBeVisible();
    const breakdown = importer.getByRole('table', {
      name: 'Skipped during matching',
    });
    await expect(
      breakdown.getByText(
        'Several Zendesk tickets match different email renderings of one local request',
      ),
    ).toBeVisible();
    await expect(
      breakdown.getByRole('cell', { name: '2', exact: true }),
    ).toBeVisible();
    await importer
      .getByRole('button', { name: 'Apply status changes' })
      .click();
    await expect(
      importer.getByText(/Applied 2; already applied 0; skipped 2/),
    ).toBeVisible();
    await withE2eDb(async db => {
      const imported = await db
        .collection('supportrequests')
        .find({ _id: { $in: [requestIds.html, requestIds.url] } })
        .toArray();
      expect(imported).toHaveLength(2);
      expect(imported.map(request => request.status).sort()).toEqual([
        'solved',
        'solved',
      ]);
      expect(imported.map(request => request.zendeskTicketId).sort()).toEqual([
        987661, 987662,
      ]);
      expect(
        imported.find(request => request._id.equals(requestIds.html)),
      ).toMatchObject(historicalHtmlRequest);
      expect(
        imported.find(request => request._id.equals(requestIds.url)),
      ).toMatchObject(historicalUrlRequest);
      const collision = await db
        .collection('supportrequests')
        .findOne({ _id: requestIds.collision });
      expect(collision).toMatchObject({
        ...collisionRequest,
        status: 'new',
      });
      expect(collision?.zendeskTicketId).toBeUndefined();
    });
  } finally {
    await context.close();
  }
});

test('support can shadowban and suspend members and administrators can filter both actions', async ({
  browser,
  baseURL,
}) => {
  const context = await createIsolatedContext(browser, baseURL);
  const page = await context.newPage();
  const support = createUser();
  const target = createUser();
  try {
    await registerViaApi(context.request, support);
    await registerViaApi(context.request, target);
    await withE2eDb(async db => {
      await db
        .collection('users')
        .updateOne(
          { username: support.username },
          { $set: { roles: ['user', 'support-team'] } },
        );
    });
    await signInViaApi(page, context.request, support);
    await page.goto(`/admin/support/member/${target.username}`);
    const controls = page.getByRole('group', { name: 'Moderation actions' });
    for (const [label, role] of [
      ['Shadowban', 'shadowban'],
      ['Suspend', 'suspended'],
    ]) {
      await controls.getByRole('button', { name: label }).click();
      await page
        .getByRole('dialog')
        .getByRole('button', { name: label })
        .click();
      await expect(page.getByText(role, { exact: true })).toBeVisible();
    }
    await expect(controls).toHaveCount(0);
    await signInViaApi(page, context.request, SEEDED_ADMIN);
    await page.goto('/admin/audit-log');
    await page.getByLabel('Performed by').selectOption(support.username);
    await page.getByLabel('Team', { exact: true }).selectOption('support-team');
    const rows = page.locator('.admin-audit-log-table tbody tr');
    for (const [filter, role] of [
      ['shadowban', 'shadowban'],
      ['suspend', 'suspended'],
    ]) {
      await page.getByLabel('Action', { exact: true }).selectOption(filter);
      await expect(rows).toHaveCount(1);
      await expect(rows.first()).toContainText(`role: ${role}`);
    }
  } finally {
    await context.close();
  }
});
