import { expect } from 'vitest';
import {
  stubMethod,
  restoreMocks,
  overrideProperty,
} from '../../../../testutils/server/mocks.mts';
import mongoose from 'mongoose';
import config from '../../../../config/config.mts';
import * as utils from '../../../../testutils/server/data.server.testutil.mts';
import controller from '../../server/controllers/admin.support.server.controller.mts';
/**
 * Unit tests for the admin support controller, run against the test database.
 */

type StoredRecord = Record<string, unknown>;
type StoredRequest = {
  status: string;
  resolvedAt: Date | null;
  resolvedBy: unknown;
  statusChangedAt: Date;
  statusRevision: number;
};
type StoredAudit = { query?: StoredRecord; body?: StoredRecord };
type StoredMember = { roles: string[] };

const SupportRequest = mongoose.model('SupportRequest');
const SupportMessage = mongoose.model('SupportMessage');
const User = mongoose.model('User');
const Message = mongoose.model('Message');
const Experience = mongoose.model('Experience');
const AuditLog = mongoose.model('AuditLog');

async function storedRequest(id: unknown): Promise<StoredRequest> {
  return (await SupportRequest.findById(id).lean()) as unknown as StoredRequest;
}

type Action = typeof controller.list;
type ActionRequest = Parameters<Action>[0];
type MockResponse = {
  statusCode: number;
  body: unknown;
  set(field: string, value: string): MockResponse;
  status(code: number): MockResponse;
  send(body: unknown): MockResponse;
  json(body: unknown): MockResponse;
};
type RequestInput = {
  params?: Record<string, unknown>;
  query?: Record<string, unknown>;
  body?: unknown;
  route?: { path: string };
};
type ListItem = Record<string, unknown> & { _id: string; status: string };
type ListBody = {
  items: ListItem[];
  page: number;
  hasMore: boolean;
  total: number;
  matchingTotal: number;
};
type PagedBody = {
  items: Array<Record<string, unknown> & { _id: string; createdAt?: string }>;
  page: number;
  hasMore: boolean;
};
type MemberBody = Record<string, unknown> & { username: string };

const staff = {
  _id: new mongoose.Types.ObjectId(),
  username: 'fictional-staff',
};

function mockResponse(): MockResponse {
  const res: MockResponse = {
    statusCode: 200,
    body: undefined,
    set() {
      return res;
    },
    status(code) {
      res.statusCode = code;
      return res;
    },
    send(body) {
      res.body = body;
      return res;
    },
    json(body) {
      res.body = body;
      return res;
    },
  };
  return res;
}

async function call(
  action: Action,
  input: RequestInput = {},
): Promise<MockResponse> {
  const res = mockResponse();
  await action(
    {
      params: {},
      query: {},
      body: {},
      route: { path: '/api/admin/support/test' },
      user: staff,
      ...input,
    } as unknown as ActionRequest,
    res,
  );
  return res;
}

function plain<T>(res: MockResponse): T {
  return JSON.parse(JSON.stringify(res.body)) as T;
}

function expectError(res: MockResponse, status: number, message: string) {
  expect(res.statusCode).toBe(status);
  expect(res.body).toEqual({ message });
}

function hexId(): string {
  return new mongoose.Types.ObjectId().toHexString();
}

let messageSequence = 0;
function supportMessage(
  request: unknown,
  createdAt: Date,
  body = 'Fictional reply',
) {
  messageSequence += 1;
  return {
    request,
    direction: 'outbound',
    kind: 'reply',
    body,
    createdAt,
    deliveryState: 'accepted',
    messageId: `<fictional-${messageSequence}-${hexId()}@example.test>`,
  };
}

async function listIds(query: Record<string, unknown>): Promise<string[]> {
  const res = await call(controller.list, {
    query: { status: 'all', ...query },
  });
  expect(res.statusCode).toBe(200);
  return plain<ListBody>(res).items.map(item => item._id);
}

function stubFailingTextSearch(): void {
  const originalFind = User.find;
  stubMethod(User, 'find').mockImplementation(function (
    this: typeof User,
    ...args: Parameters<typeof User.find>
  ) {
    const criteria = args[0];
    if (
      typeof criteria === 'object' &&
      criteria !== null &&
      '$text' in criteria
    ) {
      const failing = {
        select: () => failing,
        sort: () => failing,
        limit: () => failing,
        lean: () => Promise.reject(new Error('text index unavailable')),
      };
      return failing as unknown as ReturnType<typeof User.find>;
    }
    return originalFind.apply(this, args);
  });
}

describe('Admin support controller unit tests', () => {
  afterEach(async () => {
    restoreMocks();
    await utils.clearDatabase();
  });

  describe('validation and errors', () => {
    it('validates page numbers', async () => {
      expectError(
        await call(controller.list, { query: { page: '01' } }),
        400,
        'Invalid page.',
      );
      const res = await call(controller.list, { query: { page: '12' } });
      expect(res.statusCode).toBe(200);
      expect(plain<ListBody>(res).page).toBe(12);
    });

    it('validates request ids and reports missing requests', async () => {
      for (const requestId of [
        `z${hexId()}`,
        `${hexId()}z`,
        new mongoose.Types.ObjectId(),
      ]) {
        expectError(
          await call(controller.detail, { params: { requestId } }),
          400,
          'Invalid ID.',
        );
      }
      expectError(
        await call(controller.detail, { params: { requestId: hexId() } }),
        404,
        'Support request not found.',
      );
    });

    it('limits searches to 200 characters', async () => {
      expect(
        (await call(controller.list, { query: { q: 'x'.repeat(200) } }))
          .statusCode,
      ).toBe(200);
      expectError(
        await call(controller.list, { query: { q: 'x'.repeat(201) } }),
        400,
        'Invalid support filters.',
      );
    });

    it('hides unexpected errors behind a generic message', async () => {
      stubMethod(SupportRequest, 'findById').mockThrow(new Error('db down'));
      expectError(
        await call(controller.detail, { params: { requestId: hexId() } }),
        500,
        'Unable to load support information.',
      );
    });
  });

  describe('audit log', () => {
    it('records only the given filters, whether a search was made and the status change', async () => {
      const report = await SupportRequest.create({ message: 'Fictional' });
      await call(controller.list, {
        query: { status: 'all', page: '1', q: 'secret words', extra: 'x' },
        route: { path: '/api/admin/support' },
      });
      await call(controller.list, {
        query: { category: 'account' },
        route: { path: '/api/admin/support' },
      });
      await call(controller.setStatus, {
        params: { requestId: String(report._id) },
        body: { status: 'open', note: 'Private note' },
        route: { path: '/api/admin/support/:requestId' },
      });
      const audits = (await AuditLog.find({ user: staff._id })
        .sort({ _id: 1 })
        .lean()) as unknown as StoredAudit[];
      expect(audits.map(item => item.query)).toEqual([
        { status: 'all', page: '1', hasSearch: true },
        { category: 'account' },
        undefined,
      ]);
      expect(audits[2].body).toEqual({ status: 'open' });
    });
  });

  describe('list', () => {
    it('searches subjects, messages, usernames, emails, replies, ids and ticket numbers literally', async () => {
      const [subject, message, username, email, ticket, replied, byId] =
        await SupportRequest.create([
          { subject: 'Fictional alpha subject', message: 'one' },
          { message: 'Fictional bravo message' },
          { username: 'fictional-charlie', message: 'three' },
          { email: 'delta-member@example.test', message: 'four' },
          { message: 'five', zendeskTicketId: 1000 },
          { message: 'six' },
          { message: 'seven' },
        ]);
      await SupportMessage.insertMany([
        supportMessage(replied._id, new Date(), 'An echo in a reply'),
        supportMessage(byId._id, new Date(), 'Another fictional reply'),
      ]);
      await SupportRequest.collection.insertOne({
        status: 'new',
        sent: new Date(),
      });

      const id = (doc?: { _id: unknown }) => (doc ? [String(doc._id)] : []);
      for (const [q, expected] of [
        ['alpha', subject],
        ['  bravo  ', message],
        ['charlie', username],
        ['delta-member', email],
        ['echo', replied],
        [String(byId._id), byId],
        ['1000', ticket],
        ['1e3'],
        [`z${byId._id}`],
        [`${byId._id}z`],
      ] as Array<[string, { _id: unknown }?]>)
        expect(await listIds({ q })).toEqual(id(expected));
      expect((await listIds({ q: '   ' })).length).toBe(8);
    });

    it('orders by latest activity then newest id and returns only list fields', async () => {
      const [a, b, c, d] = await SupportRequest.create([
        {
          message: 'a',
          sent: new Date('2026-01-01T00:00:00Z'),
          lastActivityAt: new Date('2026-03-01T00:00:00Z'),
          status: 'resolved',
        },
        { message: 'b', sent: new Date('2026-02-01T00:00:00Z') },
        ...['hold', 'pending'].map(status => ({
          message: status,
          sent: new Date('2026-01-15T00:00:00Z'),
          status,
        })),
      ]);

      const res = await call(controller.list, { query: { status: 'all' } });
      const { items } = plain<ListBody>(res);
      expect(items.map(item => [item._id, item.status])).toEqual([
        [String(a._id), 'solved'],
        [String(b._id), 'new'],
        [String(d._id), 'pending'],
        [String(c._id), 'hold'],
      ]);
      expect(Object.keys(items[0]).sort()).toEqual([
        '_id',
        'category',
        'lastActivityAt',
        'sent',
        'status',
        'statusProvenance',
      ]);
    });

    it('lists only explicitly open requests as open and missing statuses as unconfirmed', async () => {
      const open = await SupportRequest.create({
        message: 'open',
        status: 'open',
      });
      const legacy = await SupportRequest.collection.insertOne({
        message: 'legacy',
        sent: new Date(),
      });
      await SupportRequest.create({ message: 'new' });

      expect(await listIds({ status: 'open' })).toEqual([String(open._id)]);
      expect(await listIds({ status: 'unconfirmed' })).toEqual([
        String(legacy.insertedId),
      ]);
    });

    it('reports whether more pages follow', async () => {
      await SupportRequest.insertMany(
        Array.from({ length: 50 }, (_, index) => ({ message: `r${index}` })),
      );
      const full = plain<ListBody>(
        await call(controller.list, { query: { status: 'all' } }),
      );
      expect(full.matchingTotal).toBe(50);
      expect(full.hasMore).toBe(false);

      await SupportRequest.create({ message: 'one more' });
      expect(
        plain<ListBody>(
          await call(controller.list, { query: { status: 'all' } }),
        ).hasMore,
      ).toBe(true);
      const second = plain<ListBody>(
        await call(controller.list, { query: { status: 'all', page: 2 } }),
      );
      expect(second.items.length).toBe(1);
      expect(second.hasMore).toBe(false);
    });
  });

  describe('detail', () => {
    it('returns the request fields with their status provenance', async () => {
      const report = await SupportRequest.create({
        message: 'Fictional request',
        status: 'resolved',
        userAgent: 'Fictional agent',
        initialMessageId: '<fictional@example.test>',
      });
      const res = await call(controller.detail, {
        params: { requestId: String(report._id) },
      });
      const body = plain<Record<string, unknown>>(res);
      expect(body.status!).toBe('solved');
      expect(body.statusProvenance!).toBe('explicit');
      expect(Object.keys(body).sort()).toEqual([
        '_id',
        'category',
        'initialAttachments',
        'message',
        'oversized',
        'sent',
        'status',
        'statusProvenance',
        'statusRevision',
        'truncated',
      ]);

      for (const status of [undefined, null]) {
        const { insertedId } = await SupportRequest.collection.insertOne({
          message: 'Legacy',
          ...(status === null ? { status } : {}),
        });
        const legacy = plain<Record<string, unknown>>(
          await call(controller.detail, {
            params: { requestId: String(insertedId) },
          }),
        );
        expect(legacy.status!).toBe('open');
        expect(legacy.statusProvenance!).toBe('missing');
      }
    });
  });

  describe('setStatus', () => {
    it('records who resolved a request and when, and clears it on reopening', async () => {
      const [other, report] = await SupportRequest.create([
        { message: 'other' },
        { message: 'target' },
      ]);
      const setStatus = (status: string) =>
        call(controller.setStatus, {
          params: { requestId: String(report._id) },
          body: { status },
        });

      for (const status of ['closed', 'solved']) {
        const res = await setStatus(status);
        expect(res.body).toEqual({ status });
        const saved = await storedRequest(report._id);
        expect(saved.status).toBe(status);
        expect(saved.resolvedAt).toBeInstanceOf(Date);
        expect(String(saved.resolvedBy)).toBe(String(staff._id));
        expect(saved.statusChangedAt).toBeInstanceOf(Date);
      }
      await setStatus('open');
      const reopened = await storedRequest(report._id);
      expect(reopened.resolvedAt).toBeNull();
      expect(reopened.resolvedBy).toBeNull();
      expect(reopened.statusRevision).toBe(3);

      await setStatus('resolved');
      expect((await storedRequest(report._id)).status).toBe('solved');
      const untouched = await storedRequest(other._id);
      expect(untouched.status).toBe('new');
      expect(untouched.statusRevision).toBe(0);
    });

    it('rejects missing and unknown statuses', async () => {
      const report = await SupportRequest.create({ message: 'target' });
      for (const body of [undefined, { status: 'bogus' }]) {
        expectError(
          await call(controller.setStatus, {
            params: { requestId: String(report._id) },
            body,
          }),
          400,
          'Invalid status.',
        );
      }
    });

    it('refuses to overwrite a request that changed while it was updated', async () => {
      const report = await SupportRequest.create({
        message: 'target',
        statusRevision: 3,
      });
      const { insertedId: legacyId } =
        await SupportRequest.collection.insertOne({
          message: 'legacy',
          status: 'new',
        });
      const legacyUnchanged = await SupportRequest.collection.insertOne({
        message: 'legacy unchanged',
        status: 'new',
      });

      expect(
        (
          await call(controller.setStatus, {
            params: { requestId: String(legacyUnchanged.insertedId) },
            body: { status: 'pending' },
          })
        ).statusCode,
      ).toBe(200);
      expect(
        (await storedRequest(legacyUnchanged.insertedId)).statusRevision!,
      ).toBe(1);

      const save = AuditLog.prototype.save;
      const concurrentChanges: Record<string, unknown> = {
        [String(report._id)]: 4,
        [String(legacyId)]: null,
      };
      stubMethod(AuditLog.prototype, 'save').mockImplementation(async function (
        this: InstanceType<typeof AuditLog>,
      ) {
        const requestId = (
          (this as unknown as { params: unknown }).params as {
            requestId: string;
          }
        ).requestId;
        await SupportRequest.collection.updateOne(
          { _id: new mongoose.Types.ObjectId(requestId) },
          { $set: { statusRevision: concurrentChanges[requestId] } },
        );
        return save.call(this);
      });

      for (const requestId of [report._id, legacyId]) {
        expectError(
          await call(controller.setStatus, {
            params: { requestId: String(requestId) },
            body: { status: 'closed' },
          }),
          409,
          'This request changed. Reload before updating it.',
        );
        expect((await storedRequest(requestId)).status).toBe('new');
      }
    });
  });

  describe('conversation', () => {
    it('pages the conversation of one request, oldest first, after the initial message', async () => {
      const [report, busy] = await SupportRequest.create([
        {
          message: 'Initial fictional request',
          username: 'fictional-requester',
          sent: new Date('2026-01-01T00:00:00Z'),
          initialAttachments: [
            { filename: 'a.txt', contentType: 'text/plain', size: 3 },
          ],
          oversized: true,
        },
        { message: 'Busy request', email: 'busy@example.test' },
      ]);
      const day = (offset: number) =>
        new Date(Date.UTC(2026, 1, 1) + offset * 86_400_000);
      await SupportMessage.insertMany([
        // Inserted newest first, so the natural order is not the page order.
        ...Array.from({ length: 49 }, (_, index) =>
          supportMessage(report._id, day(200 - index)),
        ),
        ...Array.from({ length: 100 }, (_, index) =>
          supportMessage(busy._id, day(100 - index)),
        ),
      ]);

      // Without the ordering index the scan returns insertion order, so only
      // the explicit sort gives the oldest-first page.
      const index = { request: 1, createdAt: 1, _id: 1 } as const;
      await SupportMessage.collection.dropIndex('request_1_createdAt_1__id_1');
      const first = plain<PagedBody>(
        await call(controller.conversation, {
          params: { requestId: String(report._id) },
        }).finally(() => SupportMessage.collection.createIndex(index)),
      );
      expect(first.items.length).toBe(50);
      expect(first.hasMore).toBe(false);
      const { attachments, ...initial } = first.items[0];
      expect(initial).toEqual({
        _id: `initial-${report._id}`,
        request: String(report._id),
        kind: 'initial',
        direction: 'inbound',
        body: 'Initial fictional request',
        createdAt: '2026-01-01T00:00:00.000Z',
        authorName: 'fictional-requester',
        deliveryState: 'received',
        oversized: true,
        truncated: false,
      });
      expect(
        (attachments as Array<{ filename: string }>).map(item => item.filename),
      ).toEqual(['a.txt']);
      const replies = first.items.slice(1);
      expect(replies.every(item => item.request === String(report._id))).toBe(
        true,
      );
      expect(replies.map(item => item.createdAt)).toEqual(
        Array.from({ length: 49 }, (_, index) =>
          day(152 + index).toISOString(),
        ),
      );
      expect(Object.keys(replies[0]).sort()).toEqual([
        '_id',
        'attachments',
        'body',
        'createdAt',
        'deliveryState',
        'direction',
        'kind',
        'oversized',
        'request',
        'truncated',
      ]);

      const second = plain<PagedBody>(
        await call(controller.conversation, {
          params: { requestId: String(busy._id) },
          query: { page: 2 },
        }),
      );
      expect(second.items.length).toBe(50);
      expect(second.items[0].createdAt!).toBe(day(50).toISOString());
      expect(second.hasMore).toBe(true);
    });
  });

  describe('replies', () => {
    it('passes missing reply input on to the support inbox validation', async () => {
      overrideProperty(config, 'supportInbox', {
        ...config.supportInbox,
        enabled: true,
      });
      const report = await SupportRequest.create({
        message: 'Fictional',
        email: 'requester@example.test',
      });
      expectError(
        await call(controller.reply, {
          params: { requestId: String(report._id) },
          body: undefined,
        }),
        400,
        'Reply body must be text',
      );
      expectError(
        await call(controller.retry, {
          params: { requestId: String(report._id), messageId: hexId() },
          body: undefined,
        }),
        400,
        'An idempotency key is required',
      );
    });
  });

  describe('investigation', () => {
    it('only investigates member reports about another member', async () => {
      const [reporter, reported] = [
        new mongoose.Types.ObjectId(),
        new mongoose.Types.ObjectId(),
      ];
      const account = await SupportRequest.create({
        category: 'account',
        message: 'Fictional',
        user: reporter,
        reportedUser: reported,
      });
      expectError(
        await call(controller.investigation, {
          params: { requestId: String(account._id), kind: 'messages' },
        }),
        403,
        'This report has no verified member pair.',
      );
      const report = await SupportRequest.create({
        category: 'reportMember',
        message: 'Fictional',
        user: reporter,
        reportedUser: reported,
      });
      expectError(
        await call(controller.investigation, {
          params: { requestId: String(report._id), kind: 'notes' },
        }),
        400,
        'Invalid investigation type.',
      );
    });

    it('lists messages and experiences between the pair with investigation fields only', async () => {
      const [reporter, reported, bystander] =
        await utils.saveUsersWithCachedPasswords(
          utils.generateUsersWithSharedPassword(3),
        );
      const report = await SupportRequest.create({
        category: 'reportMember',
        message: 'Fictional',
        user: reporter._id,
        reportedUser: reported._id,
      });
      await Message.insertMany([
        ...Array.from({ length: 50 }, (_, index) => ({
          content: `Message ${index}`,
          userFrom: index % 2 ? reporter._id : reported._id,
          userTo: index % 2 ? reported._id : reporter._id,
        })),
        {
          content: 'Unrelated',
          userFrom: reported._id,
          userTo: bystander._id,
        },
      ]);
      await Experience.create({
        userFrom: reported._id,
        userTo: reporter._id,
        feedbackPublic: 'Fictional feedback',
        removedAt: new Date(),
      });
      const investigate = async (kind: string) =>
        plain<PagedBody>(
          await call(controller.investigation, {
            params: { requestId: String(report._id), kind },
          }),
        );

      const messages = await investigate('messages');
      expect(messages.items.length).toBe(50);
      expect(messages.hasMore).toBe(false);
      expect(Object.keys(messages.items[0]).sort()).toEqual([
        '_id',
        'content',
        'created',
        'shadowHidden',
        'userFrom',
        'userTo',
      ]);
      expect(Object.keys(messages.items[0].userFrom as object).sort()).toEqual([
        '_id',
        'displayName',
        'username',
      ]);

      await Message.create({
        content: 'One more',
        userFrom: reporter._id,
        userTo: reported._id,
      });
      const more = await investigate('messages');
      expect(more.items.length).toBe(50);
      expect(more.hasMore).toBe(true);

      const experiences = await investigate('experiences');
      expect(experiences.items.length).toBe(1);
      expect(Object.keys(experiences.items[0]).sort()).toEqual([
        '_id',
        'created',
        'feedbackPublic',
        'interactions',
        'public',
        'recommend',
        'userFrom',
        'userTo',
      ]);
    });
  });

  describe('member search', () => {
    function rawMember(username: string, extra: Record<string, unknown> = {}) {
      return {
        username,
        email: `${username}@example.test`,
        displayName: 'Fictional Member',
        roles: ['user'],
        public: true,
        password: 'fictional-hash',
        salt: 'fictional-salt',
        emailToken: 'fictional-token',
        ...extra,
      };
    }

    async function search(term: unknown): Promise<MockResponse> {
      return call(controller.searchMembers, { query: { search: term } });
    }

    async function searchNames(term: string): Promise<string[]> {
      const res = await search(term);
      expect(res.statusCode).toBe(200);
      return plain<MemberBody[]>(res).map(item => item.username);
    }

    it('validates the search term', async () => {
      for (const term of [['abcd'], '  ab  ', 'x'.repeat(255)]) {
        expectError(
          await search(term),
          400,
          'Enter at least three characters.',
        );
      }
      expect((await search('abc')).statusCode).toBe(200);
      expect((await search('x'.repeat(254))).statusCode).toBe(200);
    });

    it('matches username and email prefixes literally and case-insensitively', async () => {
      await User.collection.insertMany([
        rawMember('fictional-dot-y', { email: 'abcd@example.test' }),
        rawMember('fictional-dot-x', {
          email: 'ab.cd@example.test',
          removeProfileToken: 'fictional-removal',
        }),
      ]);

      expect(await searchNames('AB.CD')).toEqual(['fictional-dot-x']);
      expect(await searchNames('  ab.cd  ')).toEqual(['fictional-dot-x']);
      expect(await searchNames('fictional-dot')).toEqual([
        'fictional-dot-x',
        'fictional-dot-y',
      ]);

      const [member] = plain<MemberBody[]>(await search('ab.cd'));
      expect(member.pendingDeletion!).toBe(true);
      expect(Object.keys(member).sort()).toEqual([
        '_id',
        'displayName',
        'email',
        'pendingDeletion',
        'public',
        'roles',
        'username',
      ]);
    });

    it('adds text matches by relevance after indexed matches, up to one page', async () => {
      // Insertion order and the index order of the terms both put the
      // weaker match first; only sorting by relevance puts it last.
      await User.collection.insertMany([
        rawMember('fictional-low', { tagline: 'alphafish' }),
        rawMember('fictional-high', { firstName: 'zebrafish' }),
      ]);
      expect(await searchNames('alphafish zebrafish')).toEqual([
        'fictional-high',
        'fictional-low',
      ]);

      await User.collection.insertMany([
        ...Array.from({ length: 49 }, (_, index) =>
          rawMember(`slicefix${index}`),
        ),
        rawMember('fictional-c', { tagline: 'slicefix' }),
        rawMember('fictional-d', { tagline: 'slicefix' }),
      ]);
      const names = await searchNames('slicefix');
      expect(names.length).toBe(50);
      expect(
        names.slice(0, 49).every(name => name.startsWith('slicefix')),
      ).toBe(true);
    });

    it('falls back to case-insensitive name patterns without text search', async () => {
      stubFailingTextSearch();
      await User.collection.insertMany([
        rawMember('fallback-c', { lastName: 'Ada Lovelace-Byron' }),
        rawMember('fallback-a', { displayName: 'Ada  Lovelace' }),
        rawMember('fallback-d', { displayName: 'Grace Hopper' }),
        rawMember('fallback-b', { firstName: 'ada lovelace' }),
      ]);
      expect(await searchNames('ada lovelace')).toEqual([
        'fallback-a',
        'fallback-b',
        'fallback-c',
      ]);
    });

    it('reports members that are not found by username or id', async () => {
      for (const memberId of [`z${hexId()}`, `${hexId()}z`]) {
        expectError(
          await call(controller.member, { params: { memberId } }),
          404,
          'Member not found.',
        );
      }
    });
  });

  describe('flags', () => {
    it('lists flagged members by id on bounded pages', async () => {
      const ids = Array.from(
        { length: 51 },
        () => new mongoose.Types.ObjectId(),
      );
      await User.collection.insertMany(
        ids
          .slice(0, 50)
          .reverse()
          .map((_id, index) => ({
            _id,
            username: `flagged-${index}`,
            email: `flagged-${index}@example.test`,
            roles: ['user', 'flagged'],
          })),
      );
      const first = plain<PagedBody>(await call(controller.flaggedMembers));
      expect(first.items.map(item => item._id)).toEqual(
        ids.slice(0, 50).map(String),
      );
      expect(first.hasMore).toBe(false);

      await User.collection.insertOne({
        _id: ids[50],
        username: 'flagged-last',
        email: 'flagged-last@example.test',
        roles: ['user', 'flagged'],
      });
      expect(
        plain<PagedBody>(await call(controller.flaggedMembers)).hasMore,
      ).toBe(true);
    });

    it('sets flags and rejects invalid input or missing members', async () => {
      const { insertedId } = await User.collection.insertOne({
        username: 'flag-target',
        roles: ['user'],
      });
      const res = await call(controller.setFlag, {
        params: { memberId: String(insertedId) },
        body: { flagged: true },
      });
      expect(res.body).toEqual({ flagged: true });
      expect(
        ((await User.findById(insertedId).lean()) as unknown as StoredMember)
          .roles,
      ).toEqual(['user', 'flagged']);
      expectError(
        await call(controller.setFlag, {
          params: { memberId: String(insertedId) },
          body: { flagged: 'yes' },
        }),
        400,
        'A boolean flag is required.',
      );
      expectError(
        await call(controller.setFlag, {
          params: { memberId: hexId() },
          body: { flagged: false },
        }),
        404,
        'Member not found.',
      );
    });
  });
});
