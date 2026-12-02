import { ObjectId } from 'mongodb';
import { annotateFeature, expect, test } from '../../support/fixtures.mts';
import {
  createUser,
  registerViaApi,
  SEEDED_ADMIN,
  signInViaApi,
} from '../../support/helpers.mts';
import { findUserByUsername, withE2eDb } from '../../support/db.mts';

test('audit history has compact summaries and staff/team filters', async ({
  page,
  request,
}, testInfo) => {
  annotateFeature(testInfo, 'admin.audit-log', [
    'Audit history summarises requests with raw details collapsed.',
    'Actor and team filters select matching staff activity.',
  ]);
  const actorId = new ObjectId();
  const entryId = new ObjectId();
  const ownEntryId = new ObjectId();
  const username = `welcome${Date.now()}`;
  try {
    await withE2eDb(async db => {
      await db.collection('users').insertOne({
        _id: actorId,
        username,
        displayName: 'Fictional Welcomer',
        roles: ['user', 'welcome-team'],
      });
      const admin = await db
        .collection('users')
        .findOne({ username: SEEDED_ADMIN.username });
      if (!admin) throw new Error('Missing seeded administrator');
      await db.collection('auditlogs').insertOne({
        _id: ownEntryId,
        user: admin._id,
        date: new Date(),
        route: '/api/admin/users',
        body: { search: 'fictional audit checkbox fixture' },
      });
      await db.collection('auditlogs').insertOne({
        _id: entryId,
        user: actorId,
        date: new Date(),
        route: '/api/admin/acquisition-stories',
        ip: '203.0.113.10',
        body: { userId: '', username: 'fictionalrecipient' },
        params: {},
        query: { page: 1, limit: 20 },
      });
    });
    await signInViaApi(page, request, SEEDED_ADMIN);
    await page.goto('/admin/audit-log');
    await expect(
      page.getByRole('option', { name: username, exact: true }),
    ).toHaveCount(1);
    await page.getByLabel('Performed by').selectOption(username);
    const rows = page.locator('.admin-audit-log-table tbody tr');
    await expect(rows).toHaveCount(1);
    await expect(rows.locator('.admin-audit-log-summary')).toHaveText(
      'username: fictionalrecipient',
    );
    await expect(rows.locator('details')).not.toHaveAttribute('open', '');
    await rows.getByText('Show details', { exact: true }).click();
    await expect(rows.getByText(/"page": 1/)).toBeVisible();
    await page.getByLabel('Team', { exact: true }).selectOption('admin');
    await expect(
      page.getByText('Nothing found...', { exact: true }),
    ).toBeVisible();
    await page.getByLabel('Team', { exact: true }).selectOption('welcome-team');
    await expect(rows).toHaveCount(1);
    await expect(
      rows.getByRole('link', { name: `${username} (Fictional Welcomer)` }),
    ).toHaveAttribute('href', `/admin/user/${username}`);
    const filtered = await request.get(
      `/api/admin/audit-log?username=${username}&team=welcome-team`,
    );
    expect(filtered.ok()).toBeTruthy();
    expect(
      ((await filtered.json()) as Array<{ _id: string }>).map(
        entry => entry._id,
      ),
    ).toEqual([String(entryId)]);
    await page.getByLabel('Performed by').selectOption(SEEDED_ADMIN.username);
    await page.getByLabel('Team', { exact: true }).selectOption('admin');
    const hideMyActions = page.getByRole('checkbox', {
      name: 'Don’t show my actions',
    });
    await expect(hideMyActions).toBeChecked();
    await expect(
      page.getByText('Nothing found...', { exact: true }),
    ).toBeVisible();
    await hideMyActions.uncheck();
    await expect(
      page
        .getByRole('link', { name: SEEDED_ADMIN.username, exact: false })
        .first(),
    ).toBeVisible();
  } finally {
    await withE2eDb(async db => {
      await db
        .collection('auditlogs')
        .deleteMany({ _id: { $in: [entryId, ownEntryId] } });
      await db.collection('users').deleteOne({ _id: actorId });
    });
  }
});

test('audit links reopen the recorded conversation and support case', async ({
  page,
  request,
}, testInfo) => {
  annotateFeature(testInfo, 'admin.audit-log', [
    'Audit entries link to the recorded member conversation and support case.',
  ]);
  const member = createUser();
  await registerViaApi(request, member);
  const admin = await findUserByUsername(SEEDED_ADMIN.username);
  const sender = await findUserByUsername(member.username);
  const recipient = await findUserByUsername('e2e-seeded-berlin');
  if (!admin || !sender || !recipient)
    throw new Error('Missing seeded members');
  const caseId = new ObjectId();
  const messageId = new ObjectId();
  const caseText = 'Fictional support request for the audit navigation test';
  const messageText =
    'Fictional member conversation for the audit navigation test';
  const user1 = String(sender._id);
  const user2 = String(recipient._id);
  const started = new Date();
  const casePath = `/admin/support/requests/${caseId}`;

  try {
    await withE2eDb(async db => {
      await db.collection('supportrequests').insertOne({
        _id: caseId,
        category: 'other',
        sent: started,
        email: 'requester@example.test',
        message: caseText,
        status: 'new',
      });
      await db.collection('messages').insertOne({
        _id: messageId,
        userFrom: sender._id,
        userTo: recipient._id,
        content: messageText,
        created: started,
        read: true,
        notificationCount: 0,
      });
    });
    await signInViaApi(page, request, SEEDED_ADMIN);
    expect(
      (
        await request.post('/api/admin/messages', { data: { user1, user2 } })
      ).ok(),
    ).toBeTruthy();
    expect(
      (await request.get(`/api/admin/support/${caseId}/conversation`)).ok(),
    ).toBeTruthy();

    async function openAuditLog() {
      await page.goto('/admin/audit-log');
      await page
        .getByRole('checkbox', { name: 'Don’t show my actions' })
        .uncheck();
      await page.getByLabel('Performed by').selectOption(SEEDED_ADMIN.username);
    }

    await openAuditLog();
    const conversationRow = page
      .getByRole('row')
      .filter({ hasText: user1 })
      .filter({ hasText: user2 })
      .first();
    const conversation = conversationRow.getByRole('link', {
      name: 'Member conversation',
    });
    await expect(conversation).toHaveAttribute(
      'href',
      `/admin/messages?userId1=${user1}&userId2=${user2}`,
    );
    await conversation.click();
    await expect(page.getByText(messageText, { exact: true })).toBeVisible();

    await openAuditLog();
    const caseLink = page
      .getByRole('row')
      .filter({ hasText: String(caseId) })
      .getByRole('link', { name: 'Support request', exact: true });
    await expect(caseLink).toHaveAttribute('href', casePath);
    await caseLink.click();
    await expect(page.getByText(caseText, { exact: true })).toBeVisible();
  } finally {
    await withE2eDb(async db => {
      await db.collection('supportrequests').deleteOne({ _id: caseId });
      await db.collection('messages').deleteOne({ _id: messageId });
      await db.collection('users').deleteOne({ _id: sender._id });
      await db.collection('auditlogs').deleteMany({
        user: admin._id,
        date: { $gte: started },
        $or: [
          { 'params.requestId': String(caseId) },
          {
            route: '/api/admin/messages',
            'body.user1': user1,
            'body.user2': user2,
          },
        ],
      });
    });
  }
});
