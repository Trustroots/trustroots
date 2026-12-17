import { expect } from 'vitest';
import {
  stubMethod,
  restoreMocks,
  overrideProperty,
} from '../../../../testutils/server/mocks.mts';
import express from '../../../../config/lib/express.mts';
import mongoose, { type HydratedDocument, Types } from 'mongoose';
import request from 'supertest';
import * as utils from '../../../../testutils/server/data.server.testutil.mts';
import config from '../../../../config/config.mts';
import agenda from '../../../../config/lib/agenda.mts';
import { migrateSupportInbox } from '../../../support/server/services/support-migration.server.service.mts';
import type { SupportRequestRecord } from '../../../support/server/models/support.server.model.mts';
import type { SupportMessageRecord } from '../../../support/server/models/support-message.server.model.mts';
import type {
  TestAgent,
  TestExpressApp,
} from '../../../../testutils/server/model-contracts.mts';

const Request = mongoose.model<SupportRequestRecord>('SupportRequest');
const SupportMessage = mongoose.model<SupportMessageRecord>('SupportMessage');
const Audit = mongoose.model('AuditLog');

describe('Shared support inbox', () => {
  let app: TestExpressApp;
  let agent: TestAgent;
  let report: HydratedDocument<SupportRequestRecord>;
  let users: Awaited<ReturnType<typeof utils.saveUsers>>;
  let raw: ReturnType<typeof utils.generateUsersWithSharedPassword>;
  before(async () => {
    app = await express.init(mongoose.connection);
  });
  beforeEach(async () => {
    raw = utils.generateUsersWithSharedPassword(3);
    raw[0].roles = ['user', 'support-team'];
    raw[1].roles = ['user', 'admin'];
    users = await utils.saveUsers(raw);
    agent = request.agent(app);
    await utils.signIn(raw[0], agent);
    report = await Request.create({
      category: 'account',
      email: 'fictional-requester@example.test',
      username: 'fictional-requester',
      message: 'Original fictional request [literal].',
      subject: 'Fictional account query',
      sent: new Date('2026-01-01'),
      status: 'new',
    });
  });
  afterEach(async () => {
    restoreMocks();
    await utils.clearDatabase();
  });
  const endpoint = (id: Types.ObjectId | string) => `/api/admin/support/${id}`;
  const write = (path: string, body: object) =>
    agent.post(path).set('X-Trustroots-Request', '1').send(body);

  it('combines literal search, category and six status filters with independent counts', async () => {
    for (const status of [
      'open',
      'pending',
      'hold',
      'solved',
      'closed',
      'resolved',
    ] as const) {
      await Request.create({
        category: 'account',
        message: 'Fictional other request',
        status,
      });
    }
    await Request.collection.insertOne({
      category: 'other',
      message: 'Fictional legacy request',
      sent: new Date(),
    });
    await Request.collection.insertOne({
      category: 'other',
      message: 'Fictional null status request',
      status: null,
      sent: new Date(),
    });
    const initial = await agent.get('/api/admin/support').expect(200);
    expect(initial.body.total).toBe(9);
    expect(initial.body.matchingTotal).toBe(6);
    expect(initial.body.statusCounts).toEqual({
      new: 1,
      open: 1,
      pending: 1,
      hold: 1,
      solved: 2,
      closed: 1,
    });
    expect(initial.body.unconfirmedCount).toBe(2);
    const unconfirmed = await agent
      .get('/api/admin/support?status=unconfirmed')
      .expect(200);
    expect(unconfirmed.body.matchingTotal).toBe(2);
    expect(
      unconfirmed.body.items.every(
        (item: { statusProvenance: string }) =>
          item.statusProvenance === 'missing',
      ),
    ).toBe(true);
    expect(Object.hasOwn(initial.body.items[0], 'message')).toBe(false);
    const filtered = await agent
      .get('/api/admin/support?status=closed&category=account')
      .expect(200);
    expect(filtered.body.total).toBe(9);
    expect(filtered.body.matchingTotal).toBe(1);
    expect(filtered.body.statusCounts.open).toBe(1);
    for (const status of [
      'new',
      'open',
      'pending',
      'hold',
      'solved',
      'closed',
      'all',
      'resolved',
      'unconfirmed',
    ]) {
      await agent
        .get(`/api/admin/support?status=${status}&category=account`)
        .expect(200);
    }
    const literal = await agent
      .get('/api/admin/support')
      .query({ q: '[literal]', status: 'all' })
      .expect(200);
    expect(literal.body.items.map((item: { _id: string }) => item._id)).toEqual(
      [String(report._id)],
    );
    const absent = await agent
      .get('/api/admin/support?q=unmatched-fictional-query')
      .expect(200);
    expect(absent.body.matchingTotal).toBe(0);
    expect(absent.body.statusCounts.new).toBe(0);
    await agent
      .get('/api/admin/support')
      .query({ q: ['invalid', 'second'] })
      .expect(400);
    await agent
      .get('/api/admin/support')
      .query({ q: 'x'.repeat(201) })
      .expect(400);
    expect(
      (await agent.get('/api/admin/support?q=%20%20').expect(200)).body.total,
    ).toBe(9);
  });

  it('searches replies and identifiers without copying search text into the audit log', async () => {
    await Request.updateOne(
      { _id: report._id },
      { $set: { zendeskTicketId: 12345 } },
    );
    await SupportMessage.create({
      request: report._id,
      direction: 'inbound',
      body: 'Fictional unique follow-up phrase',
      messageId: '<fictional-search@example.test>',
      deliveryState: 'received',
    });
    for (const q of [
      'unique FOLLOW-up',
      String(report._id),
      '12345',
      'fictional-requester@example.test',
      'Fictional account query',
    ]) {
      const result = await agent
        .get('/api/admin/support')
        .query({ q })
        .expect(200);
      expect(result.body.matchingTotal).toBe(1);
    }
    const logs = await Audit.find({ 'query.hasSearch': true }).lean();
    expect(logs.length).toBe(5);
    expect(JSON.stringify(logs).includes('unique FOLLOW-up')).toBe(false);
    expect(
      JSON.stringify(logs).includes('fictional-requester@example.test'),
    ).toBe(false);
  });

  it('shares a paginated conversation across support accounts without leaking mail internals', async () => {
    await SupportMessage.insertMany(
      Array.from({ length: 51 }, (_, i) => ({
        request: report._id,
        direction: 'outbound',
        kind: 'reply',
        body: `Fictional response ${i}`,
        createdAt: new Date(Date.UTC(2026, 1, 1, 0, i)),
        authorId: users[0]._id,
        authorName: 'Fictional Support',
        messageId: `<fictional-page-${i}@example.test>`,
        emailTo: 'fictional-requester@example.test',
        idempotencyKey: `fictional-page-${i}`,
        deliveryState: 'accepted',
      })),
    );
    const first = await agent
      .get(`${endpoint(report._id)}/conversation`)
      .expect(200);
    expect(first.body.items.length).toBe(50);
    expect(first.body.items[0].kind).toBe('initial');
    expect(first.body.items[0].body).toBe(report.message);
    expect(first.body.hasMore).toBe(true);
    expect(Object.hasOwn(first.body.items[1], 'messageId')).toBe(false);
    const second = await agent
      .get(`${endpoint(report._id)}/conversation?page=2`)
      .expect(200);
    expect(second.body.items.length).toBe(2);
    expect(second.body.hasMore).toBe(false);
    const another = request.agent(app);
    await utils.signIn(raw[1], another);
    expect(
      (await another.get(`${endpoint(report._id)}/conversation`).expect(200))
        .body.items[1].authorName,
    ).toBe('Fictional Support');
    await request(app)
      .get(`${endpoint(report._id)}/conversation`)
      .expect(403);
    await Request.collection.updateOne(
      { _id: report._id },
      { $unset: { username: '', initialAttachments: '' } },
    );
    const legacy = await agent
      .get(`${endpoint(report._id)}/conversation`)
      .expect(200);
    expect(legacy.body.items[0].authorName).toBe(
      'fictional-requester@example.test',
    );
    expect(legacy.body.items[0].attachments).toEqual([]);
  });

  it('updates all statuses, preserves legacy links and detects concurrent status updates', async () => {
    for (const status of [
      'new',
      'open',
      'pending',
      'hold',
      'solved',
      'closed',
      'resolved',
    ]) {
      const result = await agent
        .patch(endpoint(report._id))
        .set('X-Trustroots-Request', '1')
        .send({ status })
        .expect(200);
      expect(result.body.status).toBe(
        status === 'resolved' ? 'solved' : status,
      );
    }
    await Request.collection.updateOne(
      { _id: report._id },
      { $unset: { statusRevision: '' } },
    );
    await agent
      .patch(endpoint(report._id))
      .set('X-Trustroots-Request', '1')
      .send({ status: 'open' })
      .expect(200);
    stubMethod(Request, 'updateOne').mockResolvedValue({
      matchedCount: 0,
    } as unknown as Awaited<ReturnType<typeof Request.updateOne>>);
    await agent
      .patch(endpoint(report._id))
      .set('X-Trustroots-Request', '1')
      .send({ status: 'closed' })
      .expect(409);
  });

  it('queues and retries replies through explicit staff-only endpoints', async () => {
    overrideProperty(config, 'supportInbox', {
      ...config.supportInbox,
      enabled: true,
    });
    stubMethod(agenda, 'create').mockReturnValue({
      save: async () => ({}),
    } as unknown as ReturnType<typeof agenda.create>);
    const posted = await write(`${endpoint(report._id)}/replies`, {
      body: 'Fictional staff response',
      idempotencyKey: 'fictional-api-key',
    }).expect(201);
    expect(posted.body.deliveryState).toBe('queued');
    expect(Object.hasOwn(posted.body, 'emailTo')).toBe(false);
    await write(`${endpoint(report._id)}/replies`, {
      body: 'Fictional staff response',
      idempotencyKey: 'fictional-api-key',
    }).expect(201);
    expect(await SupportMessage.countDocuments({ request: report._id })).toBe(
      1,
    );
    await SupportMessage.updateOne(
      { _id: String(posted.body._id) },
      { $set: { deliveryState: 'failed' } },
    );
    const retried = await write(
      `${endpoint(report._id)}/replies/${posted.body._id}/retry`,
      { idempotencyKey: 'fictional-retry-key' },
    ).expect(200);
    expect(retried.body.deliveryState).toBe('queued');
    await write(`${endpoint(report._id)}/replies/bad/retry`, {
      idempotencyKey: 'fictional-retry',
    }).expect(400);
    await write(`${endpoint(report._id)}/replies`, {
      body: '',
      idempotencyKey: 'fictional-empty',
    }).expect(400);
    await request(app)
      .post(`${endpoint(report._id)}/replies`)
      .set('X-Trustroots-Request', '1')
      .send({ body: 'Denied' })
      .expect(403);
  });

  it('migrates legacy statuses without changing historical activity or sending messages', async () => {
    await Request.collection.updateOne(
      { _id: report._id },
      {
        $set: { status: 'resolved' },
        $unset: { statusRevision: '', lastActivityAt: '' },
      },
    );
    await Request.collection.insertOne({
      message: 'Fictional legacy',
      sent: new Date('2026-01-02'),
    });
    const before = await migrateSupportInbox();
    expect(before).toEqual({
      resolved: 1,
      missing: 1,
      missingActivity: 2,
      missingCategory: 1,
      applied: false,
    });
    expect((await Request.findById(report._id))!.status).toBe('resolved');
    await migrateSupportInbox(true);
    const after = await migrateSupportInbox(true);
    expect(after.resolved).toBe(0);
    expect(after.missing).toBe(0);
    expect(after.missingActivity).toBe(0);
    expect(after.missingCategory).toBe(0);
    expect(await SupportMessage.countDocuments()).toBe(0);
  });

  it('normalises historical categories without creating private investigation links', async () => {
    const inserted = await Request.collection.insertMany([
      {
        message: 'Fictional old member report',
        reportMember: 'fictional-former-name',
        sent: new Date(),
      },
      {
        message: 'Fictional old other request',
        reportMember: '  ',
        sent: new Date(),
      },
      {
        message: 'Fictional older guest request',
        category: null,
        sent: new Date(),
      },
      {
        message: 'Fictional malformed category',
        category: 'unknown',
        sent: new Date(),
      },
    ]);
    const legacyReport = String(inserted.insertedIds[0]);
    const listed = await agent
      .get('/api/admin/support?category=reportMember')
      .expect(200);
    expect(listed.body.matchingTotal).toBe(1);
    expect(listed.body.items[0]._id).toBe(legacyReport);
    const detail = await agent.get(endpoint(legacyReport)).expect(200);
    expect(detail.body.category).toBe('reportMember');
    await agent.get(`${endpoint(legacyReport)}/messages`).expect(403);
    expect(
      (await agent.get(endpoint(String(inserted.insertedIds[3]))).expect(200))
        .body.category,
    ).toBe('other');
    await migrateSupportInbox(true);
    expect((await Request.findById(inserted.insertedIds[0]))!.category).toBe(
      'reportMember',
    );
    expect((await Request.findById(inserted.insertedIds[1]))!.category).toBe(
      'other',
    );
    expect((await Request.findById(inserted.insertedIds[2]))!.category).toBe(
      'other',
    );
  });

  it('persists enabled web submissions and queues a threaded acknowledgement without mailbox forwarding', async () => {
    overrideProperty(config, 'supportInbox', {
      ...config.supportInbox,
      enabled: true,
    });
    stubMethod(agenda, 'create').mockReturnValue({
      save: async () => ({}),
    } as unknown as ReturnType<typeof agenda.create>);
    await write('/api/support', {
      category: 'account',
      message: 'Fictional new support question',
    }).expect(200);
    const created = await Request.findOne({
      message: 'Fictional new support question',
    }).lean();
    if (!created) throw new Error('Expected the saved request');
    expect(created.status).toBe('new');
    const ack = await SupportMessage.findOne({ request: created._id }).lean();
    if (!ack) throw new Error('Expected the queued acknowledgement');
    expect(ack.kind).toBe('acknowledgement');
    expect(ack.emailTo!).toBe(users[0].email);
  });

  it('fails enabled submissions closed on storage errors and reports acknowledgement queue failure', async () => {
    overrideProperty(config, 'supportInbox', {
      ...config.supportInbox,
      enabled: true,
    });
    const save = stubMethod(Request.prototype, 'save').mockRejectedValue(
      new Error('Fictional database failure'),
    );
    await write('/api/support', { message: 'Fictional storage error' }).expect(
      503,
    );
    expect(await SupportMessage.countDocuments()).toBe(0);
    save.mockRestore();
    stubMethod(agenda, 'create').mockReturnValue({
      save: async () => {
        throw new Error('Fictional queue unavailable');
      },
    } as unknown as ReturnType<typeof agenda.create>);
    await write('/api/support', {
      message: 'Fictional acknowledgement error',
    }).expect(503);
    expect(
      await Request.countDocuments({
        message: 'Fictional acknowledgement error',
      }),
    ).toBe(1);
  });

  it('retains requests without a usable return address without sending an acknowledgement', async () => {
    overrideProperty(config, 'supportInbox', {
      ...config.supportInbox,
      enabled: true,
    });
    await request(app)
      .post('/api/support')
      .set('X-Trustroots-Request', '1')
      .send({
        category: 'other',
        email: 'not-an-email',
        message: 'Fictional visitor question',
      })
      .expect(200);
    expect(
      await Request.countDocuments({ message: 'Fictional visitor question' }),
    ).toBe(1);
    expect(await SupportMessage.countDocuments()).toBe(0);
  });
});
