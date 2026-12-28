import { expect, vi, type Mock } from 'vitest';
import { stubMethod } from '../../../../testutils/server/mocks.mts';
import mongoose, { type QueryFilter, type UpdateQuery } from 'mongoose';
import messagesController from './../../server/controllers/messages.server.controller.mts';
import {
  findConversationPeers,
  memberMessages,
} from '../../server/services/member-messages.server.service.mts';
import config from './../../../../config/config.mts';
import messageStatService from './../../server/services/message-stat.server.service.mts';
import * as utils from '../../../../testutils/server/data.server.testutil.mts';
import winston from 'winston';
import messageThrottleAlerts from '../../server/services/message-throttle-alert.server.service.mts';
import statService from './../../../stats/server/services/stats.server.service.mts';
/**
 * Unit tests for the messages controller guard, validation and error
 * branches that the higher-level route tests do not reach. Handlers are
 * called directly with mock req/res objects against the test database.
 */
import type {
  MessageDocument,
  MessageModel,
  MessageRecord,
  ThreadModel,
  ThreadRecord,
  UserDocument,
  UserModel,
  UserRecord,
} from '../../../../testutils/server/model-contracts.mts';

type LegacyCallback<T = unknown> = (error: Error | null, result?: T) => void;
type PaginationPayload = {
  docs: object[] | null;
  pages?: number;
  total?: number;
};

const User = mongoose.model('User') as unknown as UserModel;
const Thread = mongoose.model('Thread') as ThreadModel;
type MessagePaginationResult = {
  docs: MessageDocument[];
  pages: number;
  total: number;
};
type MessageTestModel = MessageModel & {
  paginate(
    query: QueryFilter<MessageRecord>,
    options: { page: number; limit: number; sort?: Record<string, 1 | -1> },
  ): Promise<MessagePaginationResult>;
};
const Message = mongoose.model('Message') as unknown as MessageTestModel;

function typedStub<TArgs extends readonly unknown[]>(
  target: object,
  method: string,
): Mock<(...args: TArgs) => unknown> {
  const methods = target as Record<string, (...args: TArgs) => unknown>;
  return stubMethod(methods, method) as unknown as Mock<
    (...args: TArgs) => unknown
  >;
}

/**
 * Response mock that resolves a promise when the controller responds, so both
 * synchronous guards and async waterfalls can be awaited.
 */
interface DeferredResponse {
  statusCode: number;
  body: object;
  locals?: { paginate?: { href(input: { page: number }): string } };
  linkHeader?: { next?: string };
  links(links?: { next?: string }): DeferredResponse;
  status(code: number): DeferredResponse;
  send(body: object): DeferredResponse;
  json(body: object): DeferredResponse;
  waitForResponse(): Promise<DeferredResponse>;
}

function bodyField<T>(body: object, field: string): T {
  return (body as Record<string, unknown>)[field] as T;
}

function bodyArray<T>(body: object): T[] {
  return body as T[];
}

function required<T>(value: T): NonNullable<T> {
  if (value === null || value === undefined) throw new Error('Expected value');
  return value as NonNullable<T>;
}

function deferredResponse(): DeferredResponse {
  let resolveResponse: (response: DeferredResponse) => void;
  const promise = new Promise<DeferredResponse>(resolve => {
    resolveResponse = resolve;
  });

  const res = {
    statusCode: 200,
    body: {},
    links: () => res,
  } as DeferredResponse;
  res.status = function (code) {
    res.statusCode = code;
    return res;
  };
  res.send = function (body: object) {
    res.body = body;
    resolveResponse(res);
    return res;
  };
  res.json = function (body: object) {
    res.body = body;
    resolveResponse(res);
    return res;
  };
  res.waitForResponse = () => promise;
  return res;
}

describe('Messages controller unit tests', () => {
  describe('hosting description acknowledgement', () => {
    const Offer = mongoose.model('Offer');
    let sender: UserDocument;
    let host: UserDocument;

    beforeEach(async () => {
      [sender, host] = await utils.saveUsers(
        utils.generateUsers(2, { public: true }),
      );
      sender.description =
        'A fictional member who enjoys sharing food, travelling slowly and meeting other members. '.repeat(
          4,
        );
      await sender.save();
      host.description = sender.description;
      await host.save();
      await new Offer({
        user: host._id,
        type: 'host',
        location: [12, 34],
        description: 'Please arrive before sunset.',
        requireHostingDescriptionAcknowledgement: true,
      }).save();
    });

    async function send(
      acknowledgement?: unknown,
      reverse = false,
      hostingDetails: unknown = { guests: 1 },
    ) {
      const res = deferredResponse();
      await messagesController.send(
        {
          user: reverse ? host : sender,
          body: {
            userTo: (reverse ? sender : host)._id.toString(),
            content: 'A fictional request.',
            hostingDescriptionAcknowledged: acknowledgement,
            hostingDetails,
          },
          headers: {},
        },
        res,
      );
      return res.waitForResponse();
    }

    async function context(
      user: UserDocument = sender,
      userTo: unknown = host._id.toString(),
    ) {
      const res = deferredResponse();
      await messagesController.hostingContext({ user, query: { userTo } }, res);
      return res;
    }

    it('allows ordinary contact but still requires acknowledgement for the first hosting message', async () => {
      const invalid = await send(undefined, false, null);
      expect(invalid.statusCode).toBe(400);
      expect(invalid.body).toEqual({
        error: 'invalid-hosting-details',
        message: 'Invalid hosting details.',
      });
      const ordinary = deferredResponse();
      await messagesController.send(
        {
          user: sender,
          body: {
            userTo: host._id.toString(),
            content: 'A friendly introduction.',
          },
          headers: {},
        },
        ordinary,
      );
      expect((await ordinary.waitForResponse()).statusCode).toBe(200);
      expect((await send()).statusCode).toBe(400);
      expect((await send(true)).statusCode).toBe(200);
      const response = await context();
      expect(bodyField<boolean>(response.body, 'acknowledgementRequired')).toBe(
        false,
      );
    });

    it('returns required hosting context without depending on message pagination', async () => {
      const initial = await context();
      expect(bodyField<string>(initial.body, 'description')).toBe(
        'Please arrive before sunset.',
      );
      expect(bodyField<boolean>(initial.body, 'acknowledgementRequired')).toBe(
        true,
      );
      expect(
        (
          await send(true, false, {
            guests: 2,
            arrival: '2028-02-29',
            departure: '2028-03-02',
          })
        ).statusCode,
      ).toBe(200);
      await Message.insertMany(
        Array.from({ length: 25 }, () => ({
          userFrom: host._id,
          userTo: sender._id,
          content: 'A later note.',
        })),
      );
      expect(
        bodyField<boolean>((await context()).body, 'acknowledgementRequired'),
      ).toBe(false);
      const stored = await Message.findOne({
        hostingDetails: { $exists: true },
      });
      expect(required(stored).get('hostingDetails.guests')).toBe(2);
    });

    it('hides the requester’s offer from the host even after an ordinary reply', async () => {
      expect((await send(undefined, true)).statusCode).toBe(200);
      await new Message({
        userFrom: sender._id,
        userTo: host._id,
        content: 'Let me check the dates.',
      }).save();
      expect((await context()).body).toEqual({
        description: '',
        acknowledgementRequired: false,
      });

      expect((await send()).statusCode).toBe(200);
      expect(bodyField<string>((await context()).body, 'description')).toBe(
        'Please arrive before sunset.',
      );
    });

    it('checks only the sender of the latest hosting request, breaking ties by id', async () => {
      const findRequest = vi.spyOn(Message, 'findOne');
      expect((await context()).statusCode).toBe(200);
      const query = findRequest.mock.results[0].value;
      expect(query.getOptions().sort!).toEqual({ created: -1, _id: -1 });
      expect(query.projection()!).toEqual({ userFrom: 1 });
    });

    it('looks up opted-in offers first and selects only hosting context fields', async () => {
      const findOffer = vi.spyOn(Offer, 'findOne');
      try {
        expect((await context()).statusCode).toBe(200);
        const query = findOffer.mock.results[0].value;
        expect(query.getOptions().sort!).toEqual({
          requireHostingDescriptionAcknowledgement: -1,
        });
        expect(query.projection()!).toEqual({
          description: 1,
          requireHostingDescriptionAcknowledgement: 1,
        });
      } finally {
        findOffer.mockRestore();
      }
    });

    it('requires authentication and valid recipients for hosting context', async () => {
      const unauthenticated = deferredResponse();
      await messagesController.hostingContext({}, unauthenticated);
      expect(unauthenticated.statusCode).toBe(403);
      const missingRecipient = deferredResponse();
      await messagesController.hostingContext(
        { user: sender },
        missingRecipient,
      );
      expect(missingRecipient.statusCode).toBe(400);
      for (const userTo of [null, [], 'invalid', host._id]) {
        const invalid = await context(sender, userTo);
        expect(invalid.statusCode).toBe(400);
        expect(invalid.body).toEqual({ message: 'Cannot interpret id.' });
      }
      expect(
        (await context(sender, new mongoose.Types.ObjectId().toString()))
          .statusCode,
      ).toBe(404);
      host.public = false;
      await host.save();
      expect((await context()).statusCode).toBe(404);
      sender.roles = ['admin'];
      expect((await context()).statusCode).toBe(200);
    });

    for (const restrictedRole of ['suspended', 'shadowban']) {
      it(`hides hosting context for a ${restrictedRole} recipient from other members`, async () => {
        await User.updateOne(
          { _id: host._id },
          { $set: { roles: ['user', restrictedRole] } },
        );
        expect((await context()).statusCode).toBe(404);

        sender.roles = ['admin'];
        expect((await context()).statusCode).toBe(200);
      });
    }

    it('returns errors from the context offer lookup', async () => {
      const stub = stubMethod(Offer, 'findOne').mockThrow(
        new Error('Lookup failed'),
      );
      try {
        expect((await context()).statusCode).toBe(400);
      } finally {
        stub.mockRestore();
      }
    });

    it('does not count hosting history hidden by a block', async () => {
      expect((await send(true)).statusCode).toBe(200);
      sender.blocked = [host._id];
      expect(
        bodyField<boolean>((await context()).body, 'acknowledgementRequired'),
      ).toBe(true);
    });

    it('removes contact details from hosting context for restricted senders', async () => {
      await Offer.updateMany(
        {},
        { $set: { description: '<p>Write to fictional@example.org</p>' } },
      );
      sender.roles = ['user', 'shadowban'];
      const hidden = await context();
      expect(bodyField<string>(hidden.body, 'description')).not.toContain(
        'fictional@example.org',
      );
      sender.roles = ['user', 'shadowban', 'admin'];
      const visible = await context();
      expect(bodyField<string>(visible.body, 'description')).toContain(
        'fictional@example.org',
      );
    });

    for (const value of [undefined, false, 'true', 1, {}, []]) {
      it(`rejects first contact without literal true: ${JSON.stringify(value)}`, async () => {
        const res = await send(value);
        expect(res.statusCode).toBe(400);
        expect(bodyField<string>(res.body, 'error')).toBe(
          'hosting-description-acknowledgement-required',
        );
        expect(bodyField<string>(res.body, 'message')).toBe(
          'Please acknowledge this host’s hosting description and requirements before sending your first hosting message.',
        );
        expect(await Message.countDocuments({})).toBe(0);
        expect(await Thread.countDocuments({})).toBe(0);
      });
    }

    it('allows acknowledgement once and subsequent messages in either direction', async () => {
      expect((await send(true)).statusCode).toBe(200);
      expect((await send()).statusCode).toBe(200);
      expect((await send(undefined, true)).statusCode).toBe(200);
    });

    it('allows follow-ups when outgoing messages have no inbox thread', async () => {
      sender.roles = ['user', 'shadowban'];
      await sender.save();
      expect((await send()).statusCode).toBe(400);
      expect((await send(true)).statusCode).toBe(200);
      expect(await Thread.countDocuments({})).toBe(0);
      expect((await send()).statusCode).toBe(200);
      expect(await Message.countDocuments({ shadowHidden: true })).toBe(2);
      expect(await Thread.countDocuments({})).toBe(0);
    });

    for (const shadowHidden of [false, true]) {
      it(`uses only visible incoming history without an inbox thread: ${shadowHidden}`, async () => {
        await new Message({
          userFrom: host._id,
          userTo: sender._id,
          content: 'A fictional earlier greeting.',
          shadowHidden,
          hostingDetails: { guests: 1 },
        }).save();
        expect((await send()).statusCode).toBe(shadowHidden ? 400 : 200);
      });
    }

    it('reports history lookup failures without creating a conversation', async () => {
      const stub = stubMethod(Message, 'findOne').mockThrow(
        new Error('Lookup failed'),
      );
      try {
        expect((await send()).statusCode).toBe(400);
        expect(await Message.countDocuments({})).toBe(0);
      } finally {
        stub.mockRestore();
      }
    });

    it('does not enforce a preference on meetup offers', async () => {
      await Offer.updateMany({}, { $set: { type: 'meet' } });
      expect((await context()).body).toEqual({
        description: '',
        acknowledgementRequired: false,
      });
      expect((await send()).statusCode).toBe(200);
    });

    it('allows first contact after the host disables the preference', async () => {
      await Offer.updateMany(
        {},
        { $set: { requireHostingDescriptionAcknowledgement: false } },
      );
      expect((await send()).statusCode).toBe(200);
    });

    it('omits saved hosting instructions while the host is unavailable', async () => {
      await Offer.updateMany({}, { $set: { status: 'no' } });
      expect((await context()).body).toEqual({
        description: '',
        acknowledgementRequired: false,
      });
      expect((await send()).statusCode).toBe(200);
    });

    it('ignores expired legacy host offers that are not visible to guests', async () => {
      await Offer.updateMany(
        {},
        { $set: { validUntil: new Date('2000-01-01') } },
      );
      expect((await send()).statusCode).toBe(200);
    });

    it('requires acknowledgement for an unexpired legacy host offer', async () => {
      await Offer.updateMany(
        {},
        { $set: { validUntil: new Date('2100-01-01') } },
      );
      expect((await send()).statusCode).toBe(400);
    });

    it('does not enforce the sender’s own hosting preference', async () => {
      expect((await send(undefined, true)).statusCode).toBe(200);
      expect((await send()).statusCode).toBe(200);
    });

    it('reports offer query failures without creating a conversation', async () => {
      const stub = stubMethod(Offer, 'findOne').mockThrow(
        new Error('Fictional lookup failure'),
      );
      try {
        expect((await send()).statusCode).toBe(400);
        expect(await Thread.countDocuments({})).toBe(0);
      } finally {
        stub.mockRestore();
      }
    });
  });
  describe('draft previews', () => {
    it('requires authentication', () => {
      const res = deferredResponse();
      messagesController.preview({}, res);
      expect(res.statusCode).toBe(403);
    });

    for (const content of [undefined, null, 7, {}, '', '<p> </p>']) {
      it(`rejects invalid draft content: ${JSON.stringify(content)}`, () => {
        const res = deferredResponse();
        messagesController.preview({ user: {}, body: { content } }, res);
        expect(res.statusCode).toBe(400);
      });
    }

    it('rejects a missing body', () => {
      const res = deferredResponse();
      messagesController.preview({ user: {} }, res);
      expect(res.statusCode).toBe(400);
    });

    it('formats and sanitises a draft without altering messages, threads or statistics', async () => {
      const res = deferredResponse();
      const content =
        '<p><strong>Fictional draft</strong> <a href="javascript:alert(1)">Link</a></p><script>alert(1)</script>';
      const { default: textService } =
        await import('../../../core/server/services/text.server.service.mts');
      const messageBefore = await Message.find({}).lean();
      const threadBefore = await Thread.find({}).lean();
      const statsBefore = await mongoose.model('MessageStat').find({}).lean();
      messagesController.preview({ user: {}, body: { content } }, res);
      expect(bodyField<string>(res.body, 'content')).toBe(
        textService.html(content),
      );
      expect(bodyField<string>(res.body, 'content')).toContain(
        '<b>Fictional draft</b>',
      );
      expect(bodyField<string>(res.body, 'content')).not.toContain('<script');
      expect(bodyField<string>(res.body, 'content')).not.toContain(
        'javascript:',
      );
      expect(await Message.find({}).lean()).toEqual(messageBefore);
      expect(await Thread.find({}).lean()).toEqual(threadBefore);
      expect(await mongoose.model('MessageStat').find({}).lean()).toEqual(
        statsBefore,
      );
    });
  });
  afterEach(() => {
    vi.restoreAllMocks();
    return utils.clearDatabase();
  });

  it('paginates stored messages with the existing Mongoose plugin', async () => {
    const [sender, recipient] = await utils.saveUsers(
      utils.generateUsers(2, { public: true }),
    );
    await Message.create(
      [1, 2, 3].map(sequence => ({
        userFrom: sender._id,
        userTo: recipient._id,
        content: `Anonymous message ${sequence}`,
        created: new Date(Date.UTC(2020, 0, sequence)),
      })),
    );

    const page = await Message.paginate(
      { userFrom: sender._id },
      { page: 2, limit: 1, sort: { created: -1 } },
    );

    expect(page.total).toBe(3);
    expect(page.pages).toBe(3);
    expect(page.docs.length).toBe(1);
    expect(page.docs[0].content!).toBe('Anonymous message 2');
  });

  describe('guards require an authenticated user', () => {
    it('requires authentication to read a meeting confirmation', async () => {
      const res = deferredResponse();
      await messagesController.metInRealLife({}, res);
      expect(res.statusCode).toBe(403);
    });

    it('requires a conversation member ID', async () => {
      const res = deferredResponse();
      await messagesController.metInRealLife({ user: {} }, res);
      expect(res.statusCode).toBe(400);
    });

    it('requires a string conversation member ID', async () => {
      const res = deferredResponse();
      await messagesController.metInRealLife(
        {
          user: { _id: new mongoose.Types.ObjectId() },
          params: {
            conversationUserId:
              new mongoose.Types.ObjectId() as unknown as string,
          },
        },
        res,
      );
      expect(res.statusCode).toBe(400);
    });

    it('rejects a PUT with a missing body', async () => {
      const [sender, recipient] = await utils.saveUsers(
        utils.generateUsers(2, { public: true }),
      );
      await Message.create({
        userFrom: sender._id,
        userTo: recipient._id,
        content: 'Anonymous message',
      });
      const res = deferredResponse();
      await messagesController.metInRealLife(
        {
          user: sender,
          params: { conversationUserId: String(recipient._id) },
          method: 'PUT',
        },
        res,
      );
      expect(res.statusCode).toBe(400);
      expect(bodyField<string>(res.body, 'message')).toBe(
        'metInRealLife must be a boolean.',
      );
    });

    it('inbox responds with 403', async () => {
      const res = deferredResponse();
      messagesController.inbox({}, res);
      await res.waitForResponse();
      expect(res.statusCode).toBe(403);
    });

    it('send responds with 403', async () => {
      const res = deferredResponse();
      messagesController.send({}, res);
      await res.waitForResponse();
      expect(res.statusCode).toBe(403);
    });

    it('markRead responds with 403', async () => {
      const res = deferredResponse();
      messagesController.markRead({}, res);
      await res.waitForResponse();
      expect(res.statusCode).toBe(403);
    });

    it('messagesCount responds with 403', async () => {
      const res = deferredResponse();
      messagesController.messagesCount({}, res);
      await res.waitForResponse();
      expect(res.statusCode).toBe(403);
    });

    it('sync responds with 403', async () => {
      const res = deferredResponse();
      messagesController.sync({}, res);
      await res.waitForResponse();
      expect(res.statusCode).toBe(403);
    });

    it('threadByUser responds with 403', async () => {
      const res = deferredResponse();
      messagesController.threadByUser({}, res, () => {}, 'x');
      await res.waitForResponse();
      expect(res.statusCode).toBe(403);
    });
  });

  describe('send validation', () => {
    let sender: UserDocument;
    let notify: Mock;

    beforeEach(async () => {
      [sender] = await utils.saveUsers(
        utils.generateUsers(1, { public: true }),
      );
      sender.roles = ['user'];
      notify = stubMethod(messageThrottleAlerts, 'notify').mockResolvedValue(
        undefined,
      );
    });

    it('requires a userTo field', async () => {
      const res = deferredResponse();
      messagesController.send({ user: sender, body: {} }, res);
      await res.waitForResponse();
      expect(res.statusCode).toBe(400);
      expect(bodyField<string>(res.body, 'message')).toBe(
        'Missing `userTo` field.',
      );
    });

    it('rejects an invalid userTo id', async () => {
      const res = deferredResponse();
      messagesController.send(
        { user: sender, body: { userTo: 'not-an-id' } },
        res,
      );
      await res.waitForResponse();
      expect(res.statusCode).toBe(400);
    });

    it('rejects messaging yourself', async () => {
      const res = deferredResponse();
      messagesController.send(
        { user: sender, body: { userTo: sender._id.toString() } },
        res,
      );
      await res.waitForResponse();
      expect(res.statusCode).toBe(403);
    });

    it('requires message content', async () => {
      const res = deferredResponse();
      messagesController.send(
        {
          user: sender,
          body: { userTo: new mongoose.Types.ObjectId().toString() },
        },
        res,
      );
      await res.waitForResponse();
      expect(res.statusCode).toBe(400);
      expect(bodyField<string>(res.body, 'message')).toBe(
        'Please write a message.',
      );
    });

    it('returns 404 when the recipient does not exist', async () => {
      const res = deferredResponse();
      messagesController.send(
        {
          user: sender,
          body: {
            userTo: new mongoose.Types.ObjectId().toString(),
            content: 'Hello there friend',
          },
        },
        res,
      );
      await res.waitForResponse();
      expect(res.statusCode).toBe(404);
      expect(notify).not.toHaveBeenCalled();
    });

    it('rejects a first message from an empty profile', async () => {
      const [receiver] = await utils.saveUsers(
        utils.generateUsers(1, { public: true }),
      );
      const res = deferredResponse();
      messagesController.send(
        {
          user: sender,
          body: {
            userTo: receiver._id.toString(),
            content: 'Hello there friend',
          },
        },
        res,
      );
      await res.waitForResponse();
      expect(res.statusCode).toBe(400);
      expect(bodyField<string>(res.body, 'error')).toBe('empty-profile');
    });

    it('throttles users who message too many people', async () => {
      const throttle = config.limits.messagesToIndividualsThrottle;
      const originalCount = throttle.count;
      throttle.count = -1;
      try {
        const distinct = stubMethod(Message, 'distinct').mockResolvedValue([]);
        const res = deferredResponse();
        messagesController.send(
          {
            user: sender,
            body: {
              userTo: new mongoose.Types.ObjectId().toString(),
              content: 'Hello there friend',
            },
          },
          res,
        );
        await res.waitForResponse();
        expect(res.statusCode).toBe(429);
        const { windowStart, windowEnd } = notify.mock.calls[0][2];
        expect(notify).toHaveBeenCalledExactlyOnceWith(sender, 0, {
          windowStart,
          windowEnd,
        });
        expect(distinct).toHaveBeenCalledTimes(1);
        expect(distinct.mock.calls[0]).toEqual([
          'userTo',
          {
            userFrom: sender._id,
            created: { $gte: windowStart, $lte: windowEnd },
          },
        ]);
      } finally {
        throttle.count = originalCount;
      }
    });

    it('retains HTTP 429 when throttle notification fails', async () => {
      stubMethod(Message, 'distinct').mockResolvedValue(
        Array.from(
          { length: config.limits.messagesToIndividualsThrottle.count + 1 },
          () => new mongoose.Types.ObjectId(),
        ),
      );
      notify.mockRejectedValue(new Error('Notification unavailable'));
      const res = deferredResponse();
      await messagesController.send(
        {
          user: sender,
          body: {
            userTo: new mongoose.Types.ObjectId().toString(),
            content: 'A fictional greeting.',
          },
        },
        res,
      );
      expect(res.statusCode).toBe(429);
      expect(bodyField<string>(res.body, 'message')).toBe(
        'You are writing too many messages.',
      );
    });

    for (const role of ['welcome-team', 'admin']) {
      it(`exempts ${role} from throttling while retaining recipient validation`, async () => {
        sender.roles = ['user', role];
        const distinct = stubMethod(Message, 'distinct').mockResolvedValue(
          Array.from(
            { length: config.limits.messagesToIndividualsThrottle.count + 1 },
            () => new mongoose.Types.ObjectId(),
          ),
        );
        const res = deferredResponse();
        await messagesController.send(
          {
            user: sender,
            body: {
              userTo: new mongoose.Types.ObjectId().toString(),
              content: 'Welcome to the community.',
            },
          },
          res,
        );
        await res.waitForResponse();
        expect(res.statusCode).toBe(404);
        expect(distinct).not.toHaveBeenCalled();
        expect(notify).not.toHaveBeenCalled();

        sender.roles = ['user'];
        const revokedResponse = deferredResponse();
        await messagesController.send(
          {
            user: sender,
            body: {
              userTo: new mongoose.Types.ObjectId().toString(),
              content: 'Welcome to the community.',
            },
          },
          revokedResponse,
        );
        await revokedResponse.waitForResponse();
        expect(revokedResponse.statusCode).toBe(429);
        expect(distinct).toHaveBeenCalledTimes(1);
      });
    }

    it('sends a message successfully', async () => {
      const senderDoc = required(await User.findById(sender._id));
      senderDoc.description =
        'I am a long-time member of this community and I love to travel and host people from all over the world. ' +
        'I enjoy cooking, cycling, hiking and sharing stories with travellers passing through my town.';
      await senderDoc.save();

      const [receiver] = await utils.saveUsers(
        utils.generateUsers(1, { public: true }),
      );

      const res = deferredResponse();
      messagesController.send(
        {
          user: senderDoc,
          body: {
            userTo: receiver._id.toString(),
            content: 'Hello there, would love to host you!',
          },
          headers: {},
        },
        res,
      );
      await res.waitForResponse();
      expect(res.statusCode).toBe(200);
      expect(bodyField<string>(res.body, 'content')).toContain('Hello there');
    });
  });

  describe('threadByUser validation', () => {
    for (const id of [undefined, '', 'not-an-id']) {
      it(`rejects a missing or invalid user id (${String(id)})`, async () => {
        const [user] = await utils.saveUsers(utils.generateUsers(1));
        const res = deferredResponse();
        const next = vi.fn();
        messagesController.threadByUser({ user }, res, next, id);
        await res.waitForResponse();
        expect(res.statusCode).toBe(400);
        expect(res.body).toEqual({ message: 'Cannot interpret id.' });
        expect(next).not.toHaveBeenCalled();
      });
    }
  });

  describe('thread', () => {
    it('returns sanitized messages', () => {
      const res = deferredResponse();
      messagesController.thread(
        { messages: [{ content: '<b>hi</b><script>x</script>' }] },
        res,
      );
      expect(res.body).toBeInstanceOf(Array);
      expect(bodyArray<{ content: string }>(res.body)[0].content).toBe(
        '<b>hi</b>',
      );
    });

    it('returns an empty array without messages', () => {
      const res = deferredResponse();
      messagesController.thread({}, res);
      expect(res.body).toEqual([]);
    });
  });

  describe('sync date validation', () => {
    let user: UserDocument;

    beforeEach(async () => {
      [user] = await utils.saveUsers(utils.generateUsers(1));
    });

    it('rejects an invalid dateFrom', async () => {
      const res = deferredResponse();
      messagesController.sync({ user, query: { dateFrom: 'nonsense' } }, res);
      await res.waitForResponse();
      expect(res.statusCode).toBe(400);
      expect(bodyField<string>(res.body, 'message')).toBe(
        'Invalid `dateFrom`.',
      );
    });

    it('rejects an invalid dateTo', async () => {
      const res = deferredResponse();
      messagesController.sync(
        { user, query: { dateFrom: '2020-01-01', dateTo: 'nonsense' } },
        res,
      );
      await res.waitForResponse();
      expect(res.statusCode).toBe(400);
      expect(bodyField<string>(res.body, 'message')).toBe('Invalid `dateTo`.');
    });

    for (const field of ['dateFrom', 'dateTo'])
      for (const value of [['2020', '0', '1'], ['2020-01-01']])
        it(`rejects ${field} query lists like ${value}`, async () => {
          const res = deferredResponse();
          messagesController.sync({ user, query: { [field]: value } }, res);
          await res.waitForResponse();
          expect(res.statusCode).toBe(400);
          expect(bodyField<string>(res.body, 'message')).toBe(
            `Invalid \`${field}\`.`,
          );
        });

    it('rejects dateFrom later than dateTo', async () => {
      const res = deferredResponse();
      messagesController.sync(
        {
          user,
          query: { dateFrom: '2021-01-01', dateTo: '2020-01-01' },
        },
        res,
      );
      await res.waitForResponse();
      expect(res.statusCode).toBe(400);
      expect(bodyField<string>(res.body, 'message')).toContain(
        'cannot be later',
      );
    });

    it('returns data for equal date bounds', async () => {
      const res = deferredResponse();
      messagesController.sync(
        { user, query: { dateFrom: '2020-01-01', dateTo: '2020-01-01' } },
        res,
      );
      await res.waitForResponse();
      expect(res.body).toHaveProperty('messages');
      expect(res.body).toHaveProperty('users');
    });
  });

  describe('member data removal', () => {
    it('marks every message to the user without changing other recipients', async () => {
      const [sender, recipient, otherRecipient] = await utils.saveUsers(
        utils.generateUsers(3, { public: true }),
      );
      await Message.create([
        {
          userFrom: sender._id,
          userTo: recipient._id,
          content: 'First message',
        },
        {
          userFrom: sender._id,
          userTo: recipient._id,
          content: 'Second message',
        },
        {
          userFrom: sender._id,
          userTo: otherRecipient._id,
          content: 'Other message',
        },
      ]);

      await memberMessages.removal.remove({ _id: recipient._id, member: [] });

      const messages = await Message.find().sort('content');
      const recipientMessages = messages.filter(message =>
        required(message.userTo).equals(recipient._id),
      );
      const otherMessages = messages.filter(message =>
        required(message.userTo).equals(otherRecipient._id),
      );
      expect(recipientMessages.length).toBe(2);
      expect(
        recipientMessages.every(message => message.notificationCount === 2),
      ).toBe(true);
      expect(
        otherMessages.every(message => message.notificationCount === 0),
      ).toBe(true);
    });
  });

  describe('sanitizeMessages', () => {
    it('returns an empty array for missing input', () => {
      const sanitizeMessages = messagesController.sanitizeMessages as (
        input: MessageRecord[] | null,
      ) => MessageRecord[];
      expect(sanitizeMessages(null)).toEqual([]);
      expect(sanitizeMessages([])).toEqual([]);
    });
  });

  describe('markRead', () => {
    for (const messageIds of [
      undefined,
      null,
      'invalid',
      [null],
      [1],
      [{}],
      [{ $ne: null }],
      ['invalid'],
      ['abcdefghijklmnopqrstuvwx'],
    ]) {
      it(`rejects invalid message identifiers ${JSON.stringify(
        messageIds,
      )}`, async () => {
        const update = vi.spyOn(Message, 'updateMany');
        const res = deferredResponse();
        messagesController.markRead(
          {
            user: { _id: new mongoose.Types.ObjectId() },
            body: { messageIds },
          },
          res,
        );
        await res.waitForResponse();
        expect(res.statusCode).toBe(400);
        expect(update).not.toHaveBeenCalled();
      });
    }

    it('rejects a missing body and accepts an empty acknowledgement', async () => {
      const user = { _id: new mongoose.Types.ObjectId() };
      const missing = deferredResponse();
      messagesController.markRead({ user }, missing);
      await missing.waitForResponse();
      expect(missing.statusCode).toBe(400);
      const empty = deferredResponse();
      messagesController.markRead({ user, body: { messageIds: [] } }, empty);
      await empty.waitForResponse();
      expect(empty.statusCode).toBe(200);
    });

    it('acknowledges only the recipient’s threads whose latest message is read', async () => {
      const [sender, receiver, stranger] = await utils.saveUsers(
        utils.generateUsers(3, { public: true }),
      );
      const messages = await Message.create([
        {
          content: 'Earlier hello',
          userFrom: sender._id,
          userTo: receiver._id,
        },
        { content: 'Latest hello', userFrom: sender._id, userTo: receiver._id },
        {
          content: 'Separate hello',
          userFrom: sender._id,
          userTo: stranger._id,
        },
      ]);
      const threads = await Thread.create([
        {
          userFrom: sender._id,
          userTo: receiver._id,
          message: messages[1]._id,
          read: false,
        },
        {
          userFrom: sender._id,
          userTo: stranger._id,
          message: messages[2]._id,
          read: false,
        },
      ]);
      const acknowledge = async (ids: import('mongoose').Types.ObjectId[]) => {
        const res = deferredResponse();
        messagesController.markRead(
          {
            user: receiver,
            body: { messageIds: ids.map(id => id.toString()) },
          },
          res,
        );
        await res.waitForResponse();
        expect(res.statusCode).toBe(200);
      };
      await acknowledge([messages[0]._id]);
      expect(required(await Thread.findById(threads[0]._id)).read!).toBe(false);
      await acknowledge([messages[1]._id, messages[2]._id]);
      expect(required(await Thread.findById(threads[0]._id)).read!).toBe(true);
      expect(required(await Thread.findById(threads[1]._id)).read!).toBe(false);
      expect(required(await Message.findById(messages[2]._id)).read!).toBe(
        false,
      );
    });

    it('returns 400 when thread acknowledgement fails', async () => {
      typedStub<
        [
          query: QueryFilter<ThreadRecord>,
          update: UpdateQuery<ThreadRecord>,
          callback: LegacyCallback,
        ]
      >(Thread, 'updateMany').mockImplementation((query, update, callback) => {
        callback(new Error('Thread update failed'));
      });
      const [receiver] = await utils.saveUsers(utils.generateUsers(1));
      const res = deferredResponse();
      messagesController.markRead(
        {
          user: receiver,
          body: { messageIds: [new mongoose.Types.ObjectId().toString()] },
        },
        res,
      );
      await res.waitForResponse();
      expect(res.statusCode).toBe(400);
    });
    it('marks messages as read', async () => {
      const [sender, receiver] = await utils.saveUsers(
        utils.generateUsers(2, { public: true }),
      );
      const Message = mongoose.model('Message');
      const message = await new Message({
        content: 'Unread hello',
        userFrom: sender._id,
        userTo: receiver._id,
        read: false,
      }).save();

      const res = deferredResponse();
      messagesController.markRead(
        {
          user: { _id: receiver._id, id: receiver._id.toString() },
          body: { messageIds: [message._id.toString()] },
        },
        res,
      );
      await res.waitForResponse();
      expect(res.statusCode).toBe(200);

      const reloaded = required(await Message.findById(message._id));
      expect(reloaded.read).toBe(true);
    });

    it('does not mark another member’s incoming message as read', async () => {
      const [sender, receiver, stranger] = await utils.saveUsers(
        utils.generateUsers(3, { public: true }),
      );
      const Message = mongoose.model('Message');
      const message = await new Message({
        content: 'Unread hello',
        userFrom: sender._id,
        userTo: receiver._id,
        read: false,
      }).save();

      const res = deferredResponse();
      messagesController.markRead(
        {
          user: { _id: stranger._id, id: stranger._id.toString() },
          body: { messageIds: [message._id.toString()] },
        },
        res,
      );
      await res.waitForResponse();
      expect(res.statusCode).toBe(200);

      const reloaded = required(await Message.findById(message._id));
      expect(reloaded.read).toBe(false);
    });
  });

  describe('messagesCount', () => {
    it('returns zero for a user with no unread threads', async () => {
      const [user] = await utils.saveUsers(utils.generateUsers(1));
      const res = deferredResponse();
      messagesController.messagesCount({ user: { _id: user._id } }, res);
      await res.waitForResponse();
      expect(bodyField<number>(res.body, 'unread')).toBe(0);
    });
  });

  describe('inbox', () => {
    it('returns an empty inbox', async () => {
      const [user] = await utils.saveUsers(utils.generateUsers(1));
      const res = deferredResponse();
      messagesController.inbox({ user: { _id: user._id }, query: {} }, res);
      await res.waitForResponse();
      expect(res.statusCode).toBe(200);
      expect(res.body).toEqual([]);
    });

    it('returns sanitized threads for the inbox', async () => {
      const [sender, receiver] = await utils.saveUsers(
        utils.generateUsers(2, { public: true }),
      );
      const Message = mongoose.model('Message');
      const Thread = mongoose.model('Thread');
      const message = await new Message({
        content: '<b>Hello</b> there',
        userFrom: sender._id,
        userTo: receiver._id,
      }).save();
      await new Thread({
        userFrom: sender._id,
        userTo: receiver._id,
        message: message._id,
        read: false,
        updated: Date.now(),
      }).save();

      const res = deferredResponse();
      messagesController.inbox({ user: { _id: receiver._id }, query: {} }, res);
      await res.waitForResponse();
      expect(res.statusCode).toBe(200);
      expect(res.body).toBeInstanceOf(Array);
      expect(res.body).toHaveLength(1);
      expect(
        bodyArray<{ message: { excerpt: string } }>(res.body)[0].message
          .excerpt,
      ).toContain('Hello');
    });

    it('marks threads read when the latest message was sent by the viewer', async () => {
      const [sender, receiver] = await utils.saveUsers(
        utils.generateUsers(2, { public: true }),
      );
      const Message = mongoose.model('Message');
      const Thread = mongoose.model('Thread');
      const message = await new Message({
        content: 'My own message',
        userFrom: sender._id,
        userTo: receiver._id,
      }).save();
      await new Thread({
        userFrom: sender._id,
        userTo: receiver._id,
        message: message._id,
        read: false,
        updated: Date.now(),
      }).save();

      const res = deferredResponse();
      messagesController.inbox({ user: { _id: sender._id }, query: {} }, res);
      await res.waitForResponse();
      expect(bodyArray<{ read: boolean }>(res.body)[0].read).toBe(true);
    });

    it('shows exactly the threads counted as unread', async () => {
      const [viewer, sender, other] = await utils.saveUsers(
        utils.generateUsers(3, { public: true }),
      );
      const messages = await Message.create([
        {
          content: 'Unread conversation',
          userFrom: sender._id,
          userTo: viewer._id,
        },
        {
          content: 'Read conversation',
          userFrom: other._id,
          userTo: viewer._id,
        },
        {
          content: 'Sent conversation',
          userFrom: viewer._id,
          userTo: other._id,
        },
      ]);
      await Thread.create([
        {
          userFrom: sender._id,
          userTo: viewer._id,
          message: messages[0]._id,
          read: false,
        },
        {
          userFrom: other._id,
          userTo: viewer._id,
          message: messages[1]._id,
          read: true,
        },
        {
          userFrom: viewer._id,
          userTo: other._id,
          message: messages[2]._id,
          read: false,
        },
      ]);

      const count = deferredResponse();
      messagesController.messagesCount({ user: viewer }, count);
      await count.waitForResponse();

      const inbox = deferredResponse();
      messagesController.inbox(
        { user: viewer, query: { filter: 'unread' } },
        inbox,
      );
      await inbox.waitForResponse();

      expect(bodyField<number>(count.body, 'unread')).toBe(1);
      expect(inbox.body).toBeInstanceOf(Array);
      expect(inbox.body).toHaveLength(1);
      expect(
        bodyArray<{ message: { excerpt: string } }>(inbox.body)[0].message
          .excerpt,
      ).toBe('Unread conversation');
    });
  });

  describe('threadByUser middleware', () => {
    interface ThreadByUserRequest {
      user?: UserDocument;
      query: Record<string, unknown>;
      messages?: object[];
    }
    interface ThreadByUserResult {
      res: DeferredResponse;
      nextCalled: boolean;
      req: ThreadByUserRequest;
    }
    function runThreadByUser(
      req: ThreadByUserRequest,
      userId: string,
      markThreadRead = false,
    ): Promise<ThreadByUserResult> {
      return new Promise<ThreadByUserResult>(resolve => {
        const res = deferredResponse();
        const finish = (nextCalled: boolean) =>
          resolve({ res, nextCalled, req });
        res.status = (code: number) => {
          res.statusCode = code;
          return res;
        };
        res.send = (body: object) => {
          res.body = body;
          finish(false);
          return res;
        };
        res.json = (body: object) => {
          res.body = body;
          finish(false);
          return res;
        };
        messagesController.threadByUser(
          req,
          res,
          () => finish(true),
          userId,
          markThreadRead,
        );
      });
    }

    it('loads messages without changing message or thread read state', async () => {
      const [sender, receiver] = await utils.saveUsers(
        utils.generateUsers(2, { public: true }),
      );
      const Message = mongoose.model('Message');
      const Thread = mongoose.model('Thread');
      const message = await new Message({
        content: 'Unread thread message',
        userFrom: sender._id,
        userTo: receiver._id,
        read: false,
      }).save();
      await new Thread({
        userFrom: sender._id,
        userTo: receiver._id,
        message: message._id,
        read: false,
        updated: Date.now(),
      }).save();

      const { nextCalled, req } = await runThreadByUser(
        { user: receiver, query: {} },
        sender._id.toString(),
      );
      expect(nextCalled).toBe(true);
      expect(req.messages!).toBeInstanceOf(Array);
      expect(req.messages!).toHaveLength(1);
      const thread = required(
        await Thread.findOne({
          userFrom: sender._id,
          userTo: receiver._id,
        }),
      );
      expect(thread.read).toBe(false);
      expect(required(await Message.findById(message._id)).read).toBe(false);
    });

    it('skips marking read when the latest message was sent by the viewer', async () => {
      const [sender, receiver] = await utils.saveUsers(
        utils.generateUsers(2, { public: true }),
      );
      const Message = mongoose.model('Message');
      const Thread = mongoose.model('Thread');
      const message = await new Message({
        content: 'Sent by viewer',
        userFrom: sender._id,
        userTo: receiver._id,
      }).save();
      await new Thread({
        userFrom: sender._id,
        userTo: receiver._id,
        message: message._id,
        read: false,
        updated: Date.now(),
      }).save();

      const { nextCalled } = await runThreadByUser(
        { user: sender, query: {} },
        receiver._id.toString(),
        true,
      );
      expect(nextCalled).toBe(true);
    });

    it('acknowledges received messages only when mobile reading is requested', async () => {
      const [sender, receiver] = await utils.saveUsers(
        utils.generateUsers(2, { public: true }),
      );
      const message = await Message.create({
        content: 'A fictional mobile conversation',
        userFrom: sender._id,
        userTo: receiver._id,
        read: false,
      });
      const thread = await Thread.create({
        userFrom: sender._id,
        userTo: receiver._id,
        message: message._id,
        read: false,
        updated: new Date(),
      });

      const { nextCalled } = await runThreadByUser(
        { user: receiver, query: {} },
        sender._id.toString(),
        true,
      );

      expect(nextCalled).toBe(true);
      expect(required(await Message.findById(message._id)).read!).toBe(true);
      expect(required(await Thread.findById(thread._id)).read!).toBe(true);
    });

    it('returns an acknowledgement failure without continuing to the thread response', async () => {
      const [sender, receiver] = await utils.saveUsers(
        utils.generateUsers(2, { public: true }),
      );
      await Message.create({
        content: 'A fictional unread message',
        userFrom: sender._id,
        userTo: receiver._id,
        read: false,
      });
      stubMethod(Message, 'updateMany').mockRejectedValue(
        new Error('Read update failed'),
      );

      const { nextCalled, res } = await runThreadByUser(
        { user: receiver, query: {} },
        sender._id.toString(),
        true,
      );

      expect(nextCalled).toBe(false);
      expect(res.statusCode).toBe(400);
    });

    it('can load sent messages after the recipient has been removed', async () => {
      const [sender, receiver] = await utils.saveUsers(
        utils.generateUsers(2, { public: true }),
      );
      await Message.create({
        content: 'A fictional saved conversation',
        userFrom: sender._id,
        userTo: receiver._id,
        read: false,
      });
      await User.deleteOne({ _id: receiver._id });

      const { nextCalled } = await runThreadByUser(
        { user: sender, query: {} },
        receiver._id.toString(),
        true,
      );

      expect(nextCalled).toBe(true);
    });
  });

  describe('send follow-up messages', () => {
    const longDescription =
      'I am a long-time member of this community and I love to travel and host people from all over the world. ' +
      'I enjoy cooking, cycling, hiking and sharing stories with travellers passing through my town.';

    async function prepareSender() {
      const [sender, receiver] = await utils.saveUsers(
        utils.generateUsers(2, { public: true }),
      );
      const senderDoc = required(await User.findById(sender._id));
      senderDoc.description = longDescription;
      senderDoc.roles = ['user'];
      await senderDoc.save();
      return { sender: senderDoc, receiver };
    }

    it('allows a follow-up message in an existing thread', async () => {
      const { sender, receiver } = await prepareSender();
      const Message = mongoose.model('Message');
      const Thread = mongoose.model('Thread');
      const first = await new Message({
        content: 'First hello',
        userFrom: sender._id,
        userTo: receiver._id,
      }).save();
      await new Thread({
        userFrom: sender._id,
        userTo: receiver._id,
        message: first._id,
        read: false,
        updated: Date.now(),
      }).save();

      const res = deferredResponse();
      messagesController.send(
        {
          user: sender,
          body: {
            userTo: receiver._id.toString(),
            content: 'Second hello',
          },
          headers: {},
        },
        res,
      );
      await res.waitForResponse();
      expect(res.statusCode).toBe(200);
      expect(bodyField<string>(res.body, 'content')).toContain('Second hello');
    });

    it('rejects a profile that is too short but not empty', async () => {
      const [sender, receiver] = await utils.saveUsers(
        utils.generateUsers(2, { public: true }),
      );
      const senderDoc = required(await User.findById(sender._id));
      senderDoc.description = 'Too short.';
      await senderDoc.save();

      const res = deferredResponse();
      messagesController.send(
        {
          user: senderDoc,
          body: {
            userTo: receiver._id.toString(),
            content: 'Hello there friend',
          },
          headers: {},
        },
        res,
      );
      await res.waitForResponse();
      expect(res.statusCode).toBe(400);
      expect(bodyField<string>(res.body, 'message')).toContain(
        'longer profile description',
      );
    });

    it('does not let regular users message suspended members', async () => {
      const { sender, receiver } = await prepareSender();
      const receiverDoc = required(await User.findById(receiver._id));
      receiverDoc.roles = ['user', 'suspended'];
      await receiverDoc.save();

      const res = deferredResponse();
      messagesController.send(
        {
          user: sender,
          body: {
            userTo: receiver._id.toString(),
            content: 'Hello suspended user',
          },
          headers: {},
        },
        res,
      );
      await res.waitForResponse();
      expect(res.statusCode).toBe(404);
    });

    it('lets admins message suspended members', async () => {
      const { sender, receiver } = await prepareSender();
      sender.roles = ['user', 'admin'];
      await sender.save();
      const receiverDoc = required(await User.findById(receiver._id));
      receiverDoc.roles = ['user', 'suspended'];
      await receiverDoc.save();

      const res = deferredResponse();
      messagesController.send(
        {
          user: sender,
          body: {
            userTo: receiver._id.toString(),
            content: 'Hello suspended member from admin',
          },
          headers: {},
        },
        res,
      );
      await res.waitForResponse();
      expect(res.statusCode).toBe(200);
      expect(bodyField<string>(res.body, 'content')).toContain(
        'Hello suspended member',
      );
    });

    it('returns 404 when recipient lookup errors', async () => {
      const { sender, receiver } = await prepareSender();
      typedStub<[query?: QueryFilter<UserRecord>]>(
        User,
        'findOne',
      ).mockReturnValue({
        exec: () => Promise.reject(new Error('recipient lookup failed')),
      });

      const res = deferredResponse();
      messagesController.send(
        {
          user: sender,
          body: {
            userTo: receiver._id.toString(),
            content: 'Hello unreachable member',
          },
          headers: {},
        },
        res,
      );
      await res.waitForResponse();
      expect(res.statusCode).toBe(404);
    });

    it('returns 400 when thread upsert fails', async () => {
      const { sender, receiver } = await prepareSender();
      typedStub<
        [
          query: QueryFilter<ThreadRecord>,
          update: UpdateQuery<ThreadRecord>,
          options: Record<string, unknown>,
          callback: LegacyCallback,
        ]
      >(Thread, 'updateOne').mockImplementation(() =>
        Promise.reject(new Error('thread upsert failed')),
      );

      const res = deferredResponse();
      messagesController.send(
        {
          user: sender,
          body: {
            userTo: receiver._id.toString(),
            content: 'Hello without thread write',
          },
          headers: {},
        },
        res,
      );
      await res.waitForResponse();
      expect(res.statusCode).toBe(400);
    });

    it('shadow-hides messages from restricted senders', async () => {
      const { sender, receiver } = await prepareSender();
      sender.roles = ['user', 'shadowban'];
      await sender.save();
      const updateMessageStat = stubMethod(
        messageStatService,
        'updateMessageStat',
      );

      const res = deferredResponse();
      messagesController.send(
        {
          user: sender,
          body: {
            userTo: receiver._id.toString(),
            content: 'Hidden from recipient',
          },
          headers: {},
        },
        res,
      );
      await res.waitForResponse();
      expect(res.statusCode).toBe(200);

      const Message = mongoose.model('Message');
      const saved = required(
        await Message.findOne({ userFrom: sender._id }).sort({
          created: -1,
        }),
      );
      expect(saved.shadowHidden).toBe(true);
      expect(saved.read).toBe(true);
      expect(updateMessageStat).not.toHaveBeenCalled();
    });
  });

  describe('sync with messages', () => {
    it('groups messages and returns related users', async () => {
      const [sender, receiver] = await utils.saveUsers(
        utils.generateUsers(2, { public: true }),
      );
      const Message = mongoose.model('Message');
      await new Message({
        content: 'Sync test message',
        userFrom: sender._id,
        userTo: receiver._id,
      }).save();

      const res = deferredResponse();
      messagesController.sync({ user: receiver, query: {} }, res);
      await res.waitForResponse();
      expect(bodyField<object[]>(res.body, 'users')).toBeInstanceOf(Array);
      expect(bodyField<object[]>(res.body, 'users')).toHaveLength(2);
      expect(
        Object.keys(
          bodyField<Record<string, Array<{ content?: string }>>>(
            res.body,
            'messages',
          ),
        ).length,
      ).toBeGreaterThanOrEqual(1);
    });
  });

  describe('messagesCount with unread threads', () => {
    it('returns the unread thread count', async () => {
      const [sender, receiver] = await utils.saveUsers(
        utils.generateUsers(2, { public: true }),
      );
      const Message = mongoose.model('Message');
      const Thread = mongoose.model('Thread');
      const message = await new Message({
        content: 'Unread',
        userFrom: sender._id,
        userTo: receiver._id,
      }).save();
      await new Thread({
        userFrom: sender._id,
        userTo: receiver._id,
        message: message._id,
        read: false,
        updated: Date.now(),
      }).save();

      const res = deferredResponse();
      messagesController.messagesCount({ user: { _id: receiver._id } }, res);
      await res.waitForResponse();
      expect(bodyField<number>(res.body, 'unread')).toBe(1);
    });
  });

  describe('sanitizeMessages with content', () => {
    it('strips unsafe html from message content', () => {
      const cleaned = messagesController.sanitizeMessages([
        { content: '<b>hi</b><script>x</script>' },
      ]);
      expect(cleaned[0].content).toBe('<b>hi</b>');
    });
  });

  describe('error paths', () => {
    it('returns 400 when inbox pagination fails', async () => {
      typedStub<
        [
          query: QueryFilter<ThreadRecord>,
          options: Record<string, unknown>,
          callback: LegacyCallback<PaginationPayload>,
        ]
      >(Thread, 'paginate').mockImplementation((query, options, cb) => {
        cb(new Error('paginate failed'));
      });
      const [user] = await utils.saveUsers(utils.generateUsers(1));
      const res = deferredResponse();
      messagesController.inbox({ user: { _id: user._id }, query: {} }, res);
      await res.waitForResponse();
      expect(res.statusCode).toBe(400);
    });

    it('uses excerpt fallback when the thread message is missing', async () => {
      const [sender, receiver] = await utils.saveUsers(
        utils.generateUsers(2, { public: true }),
      );
      const message = await new Message({
        content: 'Will be deleted',
        userFrom: sender._id,
        userTo: receiver._id,
      }).save();
      const thread = await new Thread({
        userFrom: sender._id,
        userTo: receiver._id,
        message: message._id,
        read: false,
        updated: Date.now(),
      }).save();
      await Message.deleteOne({ _id: message._id });

      const res = deferredResponse();
      messagesController.inbox({ user: { _id: receiver._id }, query: {} }, res);
      await res.waitForResponse();
      expect(
        bodyArray<{ message: { excerpt: string } }>(res.body)[0].message
          .excerpt,
      ).toBe('…');
      expect(thread._id).toBeTruthy();
    });

    it('returns 400 when markRead update fails', async () => {
      typedStub<
        [
          query: QueryFilter<MessageRecord>,
          update: UpdateQuery<MessageRecord>,
          options: Record<string, unknown>,
          callback: LegacyCallback,
        ]
      >(Message, 'updateMany').mockImplementation(() =>
        Promise.reject(new Error('update failed')),
      );
      const [user] = await utils.saveUsers(utils.generateUsers(1));
      const res = deferredResponse();
      messagesController.markRead(
        {
          user: { id: user._id.toString(), _id: user._id },
          body: { messageIds: [new mongoose.Types.ObjectId().toString()] },
        },
        res,
      );
      await res.waitForResponse();
      expect(res.statusCode).toBe(400);
    });

    it('returns 400 when messagesCount lookup fails', async () => {
      typedStub<
        [query: QueryFilter<ThreadRecord>, callback: LegacyCallback<number>]
      >(Thread, 'countDocuments').mockImplementation(() =>
        Promise.reject(new Error('count failed')),
      );
      const [user] = await utils.saveUsers(utils.generateUsers(1));
      const res = deferredResponse();
      messagesController.messagesCount({ user: { _id: user._id } }, res);
      await res.waitForResponse();
      expect(res.statusCode).toBe(400);
    });

    it('returns 400 when sync message lookup fails', async () => {
      typedStub<[query?: QueryFilter<MessageRecord>]>(
        Message,
        'find',
      ).mockReturnValue({
        sort: () => ({
          select: () => ({
            exec: () => Promise.reject(new Error('find failed')),
          }),
        }),
      });
      const [user] = await utils.saveUsers(utils.generateUsers(1));
      const res = deferredResponse();
      messagesController.sync({ user, query: {} }, res);
      await res.waitForResponse();
      expect(res.statusCode).toBe(400);
    });

    it('returns 400 when threadByUser pagination fails', async () => {
      const [sender, receiver] = await utils.saveUsers(
        utils.generateUsers(2, { public: true }),
      );
      typedStub<
        [
          query: QueryFilter<MessageRecord>,
          options: Record<string, unknown>,
          callback: LegacyCallback<PaginationPayload>,
        ]
      >(Message, 'paginate').mockImplementation((query, options, cb) => {
        cb(new Error('paginate failed'));
      });

      const res = deferredResponse();
      messagesController.threadByUser(
        { user: receiver, query: {} },
        res,
        () => {},
        sender._id.toString(),
      );
      const response = await res.waitForResponse();
      expect(response.statusCode).toBe(400);
    });
  });

  describe('uncovered controller paths', () => {
    const longDescription =
      'I am a long-time member of this community and I love to travel and host people from all over the world. ' +
      'I enjoy cooking, cycling, hiking and sharing stories with travellers passing through my town.';

    async function prepareSender() {
      const [sender, receiver] = await utils.saveUsers(
        utils.generateUsers(2, { public: true }),
      );
      const senderDoc = required(await User.findById(sender._id));
      senderDoc.description = longDescription;
      senderDoc.roles = ['user'];
      await senderDoc.save();
      return { sender: senderDoc, receiver };
    }

    it('backfills deleted profile ids in inbox threads', async () => {
      const [sender, receiver] = await utils.saveUsers(
        utils.generateUsers(2, { public: true }),
      );
      const message = await new Message({
        content: 'Hello before deletion',
        userFrom: sender._id,
        userTo: receiver._id,
      }).save();
      await new Thread({
        userFrom: sender._id,
        userTo: receiver._id,
        message: message._id,
        read: false,
        updated: Date.now(),
      }).save();
      await User.deleteOne({ _id: sender._id });

      const res = deferredResponse();
      messagesController.inbox({ user: { _id: receiver._id }, query: {} }, res);
      await res.waitForResponse();
      expect(res.statusCode).toBe(200);
      expect(res.body).toBeInstanceOf(Array);
      expect(res.body).toHaveLength(1);
      expect(
        bodyArray<{ userFrom: { _id: { toString(): string } } }>(
          res.body,
        )[0].userFrom._id.toString(),
      ).toBe(sender._id.toString());
    });

    it('backfills deleted recipient ids in inbox threads', async () => {
      const [sender, receiver] = await utils.saveUsers(
        utils.generateUsers(2, { public: true }),
      );
      const message = await new Message({
        content: 'Hello deleted recipient',
        userFrom: sender._id,
        userTo: receiver._id,
      }).save();
      await new Thread({
        userFrom: sender._id,
        userTo: receiver._id,
        message: message._id,
        read: false,
        updated: Date.now(),
      }).save();
      await User.deleteOne({ _id: receiver._id });

      const res = deferredResponse();
      messagesController.inbox({ user: { _id: sender._id }, query: {} }, res);
      await res.waitForResponse();
      expect(res.statusCode).toBe(200);
      expect(res.body).toBeInstanceOf(Array);
      expect(res.body).toHaveLength(1);
      expect(
        bodyArray<{ userTo: { _id: { toString(): string } } }>(
          res.body,
        )[0].userTo._id.toString(),
      ).toBe(receiver._id.toString());
    });

    it('adds a next page link and excerpt fallback for empty thread messages', async () => {
      const originalHttps = config.https;
      config.https = true;
      const viewerId = new mongoose.Types.ObjectId();
      const otherId = new mongoose.Types.ObjectId();
      const threadId = new mongoose.Types.ObjectId();
      typedStub<
        [
          query: QueryFilter<ThreadRecord>,
          options: Record<string, unknown>,
          callback: LegacyCallback<PaginationPayload>,
        ]
      >(Thread, 'paginate').mockImplementation((query, options, cb) => {
        cb(null, {
          docs: [
            {
              _id: threadId,
              message: { content: '' },
              read: false,
              userFrom: { _id: viewerId },
              userTo: { _id: otherId },
              toObject() {
                return {
                  _id: threadId,
                  message: { content: '' },
                  read: false,
                  userFrom: { _id: viewerId },
                  userTo: { _id: otherId },
                };
              },
            },
          ],
          pages: 2,
        });
      });

      try {
        const res = deferredResponse();
        res.locals = {
          paginate: {
            href: ({ page }) => `/api/messages?page=${page}`,
          },
        };
        res.links = links => {
          res.linkHeader = links;
          return res;
        };

        messagesController.inbox(
          { user: { _id: viewerId }, query: { page: 1, limit: 1 } },
          res,
        );
        await res.waitForResponse();
        expect(res.statusCode).toBe(200);
        expect(res.linkHeader!.next!).toContain('https://');
        expect(res.linkHeader!.next!).toContain('page=2');
        expect(
          bodyArray<{ message: { excerpt: string } }>(res.body)[0].message
            .excerpt,
        ).toBe('…');
      } finally {
        config.https = originalHttps;
      }
    });

    it('keeps deleted profile fields empty when backfill lookup errors', async () => {
      const viewerId = new mongoose.Types.ObjectId();
      const threadId = new mongoose.Types.ObjectId();
      typedStub<
        [
          query: QueryFilter<ThreadRecord>,
          options: Record<string, unknown>,
          callback: LegacyCallback<PaginationPayload>,
        ]
      >(Thread, 'paginate').mockImplementation((query, options, cb) => {
        cb(null, {
          docs: [
            {
              _id: threadId,
              message: { content: 'Deleted profile' },
              read: false,
              userFrom: { _id: viewerId },
              userTo: null,
              toObject() {
                return {
                  _id: threadId,
                  message: { content: 'Deleted profile' },
                  read: false,
                  userFrom: { _id: viewerId },
                  userTo: null,
                };
              },
            },
          ],
          pages: 1,
        });
      });
      typedStub<
        [
          id: import('mongoose').Types.ObjectId,
          field: string,
          callback: LegacyCallback,
        ]
      >(Thread, 'findById').mockImplementation(() =>
        Promise.reject(new Error('backfill failed')),
      );

      const res = deferredResponse();
      messagesController.inbox({ user: { _id: viewerId }, query: {} }, res);
      await res.waitForResponse();

      expect(res.statusCode).toBe(200);
      expect(
        bodyArray<{ userTo?: object | null }>(res.body)[0].userTo === null ||
          bodyArray<{ userTo?: object | null }>(res.body)[0].userTo ===
            undefined,
      ).toBe(true);
    });

    it('keeps deleted profile fields empty when backfill finds no thread', async () => {
      const viewerId = new mongoose.Types.ObjectId();
      const threadId = new mongoose.Types.ObjectId();
      typedStub<
        [
          query: QueryFilter<ThreadRecord>,
          options: Record<string, unknown>,
          callback: LegacyCallback<PaginationPayload>,
        ]
      >(Thread, 'paginate').mockImplementation((query, options, cb) => {
        cb(null, {
          docs: [
            {
              _id: threadId,
              message: { content: 'Deleted profile' },
              read: false,
              userFrom: null,
              userTo: { _id: viewerId },
              toObject() {
                return {
                  _id: threadId,
                  message: { content: 'Deleted profile' },
                  read: false,
                  userFrom: null,
                  userTo: { _id: viewerId },
                };
              },
            },
          ],
          pages: 1,
        });
      });
      typedStub<
        [
          id: import('mongoose').Types.ObjectId,
          field: string,
          callback: LegacyCallback,
        ]
      >(Thread, 'findById').mockImplementation(() => Promise.resolve(null));

      const res = deferredResponse();
      messagesController.inbox({ user: { _id: viewerId }, query: {} }, res);
      await res.waitForResponse();

      expect(res.statusCode).toBe(200);
      expect(
        bodyArray<{ userFrom?: object | null }>(res.body)[0].userFrom ===
          null ||
          bodyArray<{ userFrom?: object | null }>(res.body)[0].userFrom ===
            undefined,
      ).toBe(true);
    });

    it('sends and stores messages without an automatic spam classification', async () => {
      const { sender, receiver } = await prepareSender();
      const res = deferredResponse();
      messagesController.send(
        {
          user: sender,
          body: {
            userTo: receiver._id.toString(),
            content: 'A fictional greeting.',
          },
        },
        res,
      );
      await res.waitForResponse();
      expect(res.statusCode).toBe(200);
      expect(bodyField<string>(res.body, 'content')).toBe(
        'A fictional greeting.',
      );
      const saved = required(
        await Message.findOne({ userFrom: sender._id }).sort({ created: -1 }),
      );
      expect(saved.spam === undefined).toBe(true);
      expect(saved.read === false).toBe(true);
      expect(saved.shadowHidden === false).toBe(true);
      required(await Thread.findOne({ message: saved._id }));
    });

    it('returns 400 when first-message profile lookup fails', async () => {
      const { sender, receiver } = await prepareSender();
      typedStub<[id: import('mongoose').Types.ObjectId]>(
        User,
        'findById',
      ).mockReturnValue({
        exec: () => Promise.reject(new Error('profile lookup failed')),
      });

      const res = deferredResponse();
      messagesController.send(
        {
          user: sender,
          body: {
            userTo: receiver._id.toString(),
            content: 'Hello there friend',
          },
          headers: {},
        },
        res,
      );
      await res.waitForResponse();
      expect(res.statusCode).toBe(400);
    });

    it('returns 400 when send populate fails', async () => {
      typedStub<[callback: LegacyCallback]>(
        Message.prototype,
        'save',
      ).mockImplementation(function () {
        const fakeMessage = {
          populate: vi.fn().mockRejectedValue(new Error('populate failed')),
        };
        return Promise.resolve(fakeMessage);
      });
      const { sender, receiver } = await prepareSender();

      const res = deferredResponse();
      messagesController.send(
        {
          user: sender,
          body: {
            userTo: receiver._id.toString(),
            content: 'Hello there friend',
          },
          headers: {},
        },
        res,
      );
      await res.waitForResponse();
      expect(res.statusCode).toBe(400);
    });

    it('returns 400 when message save fails', async () => {
      typedStub<[callback: LegacyCallback]>(
        Message.prototype,
        'save',
      ).mockImplementation(() => Promise.reject(new Error('save failed')));
      const { sender, receiver } = await prepareSender();

      const res = deferredResponse();
      messagesController.send(
        {
          user: sender,
          body: {
            userTo: receiver._id.toString(),
            content: 'This will not save',
          },
          headers: {},
        },
        res,
      );
      await res.waitForResponse();
      expect(res.statusCode).toBe(400);
    });

    it('returns 400 when threadByUser pagination returns no docs', async () => {
      const [sender, receiver] = await utils.saveUsers(
        utils.generateUsers(2, { public: true }),
      );
      typedStub<
        [
          query: QueryFilter<MessageRecord>,
          options: Record<string, unknown>,
          callback: LegacyCallback<PaginationPayload>,
        ]
      >(Message, 'paginate').mockImplementation((query, options, cb) => {
        cb(null, { docs: null });
      });

      const res = deferredResponse();
      messagesController.threadByUser(
        { user: receiver, query: {} },
        res,
        () => {},
        sender._id.toString(),
      );
      await res.waitForResponse();
      expect(res.statusCode).toBe(400);
    });

    it('groups incoming sync messages by sender id', async () => {
      const [sender, receiver] = await utils.saveUsers(
        utils.generateUsers(2, { public: true }),
      );
      const viewerId = receiver._id;
      const incoming = {
        content: 'Incoming sync message',
        userFrom: sender._id,
        userTo: viewerId,
        created: new Date(),
      };
      typedStub<[query?: QueryFilter<MessageRecord>]>(
        Message,
        'find',
      ).mockReturnValue({
        sort: () => ({
          select: () => ({
            exec: () => Promise.resolve([incoming]),
          }),
        }),
      });

      const res = deferredResponse();
      messagesController.sync({ user: { _id: viewerId }, query: {} }, res);
      await res.waitForResponse();
      expect(res.statusCode).toBe(200);
      const senderKey = sender._id.toString();
      expect(
        bodyField<Record<string, Array<{ content?: string }>>>(
          res.body,
          'messages',
        ),
      ).toHaveProperty(senderKey);
      expect(
        bodyField<Record<string, Array<{ content?: string }>>>(
          res.body,
          'messages',
        )[senderKey],
      ).toMatchObject([expect.anything()]);
      expect(
        bodyField<Record<string, Array<{ content?: string }>>>(
          res.body,
          'messages',
        )[senderKey][0].content!,
      ).toContain('Incoming sync message');
    });

    it('groups outgoing sync messages by recipient id', async () => {
      const [sender, receiver] = await utils.saveUsers(
        utils.generateUsers(2, { public: true }),
      );
      const viewerId = sender._id;
      const outgoing = {
        content: 'Outgoing sync message',
        userFrom: viewerId,
        userTo: receiver._id,
        created: new Date(),
      };
      typedStub<[query?: QueryFilter<MessageRecord>]>(
        Message,
        'find',
      ).mockReturnValue({
        sort: () => ({
          select: () => ({
            exec: () => Promise.resolve([outgoing]),
          }),
        }),
      });

      const res = deferredResponse();
      messagesController.sync({ user: { _id: viewerId }, query: {} }, res);
      await res.waitForResponse();
      expect(res.statusCode).toBe(200);
      const receiverKey = receiver._id.toString();
      expect(
        bodyField<Record<string, Array<{ content?: string }>>>(
          res.body,
          'messages',
        ),
      ).toHaveProperty(receiverKey);
      expect(
        bodyField<Record<string, Array<{ content?: string }>>>(
          res.body,
          'messages',
        )[receiverKey],
      ).toMatchObject([expect.anything()]);
      expect(
        bodyField<Record<string, Array<{ content?: string }>>>(
          res.body,
          'messages',
        )[receiverKey][0].content!,
      ).toContain('Outgoing sync message');
    });

    it('returns 400 when sync user lookup fails', async () => {
      const [sender, receiver] = await utils.saveUsers(
        utils.generateUsers(2, { public: true }),
      );
      const viewerId = receiver._id;
      typedStub<[query?: QueryFilter<MessageRecord>]>(
        Message,
        'find',
      ).mockReturnValue({
        sort: () => ({
          select: () => ({
            exec: () =>
              Promise.resolve([
                {
                  content: 'Sync test message',
                  userFrom: sender._id,
                  userTo: viewerId,
                  created: new Date(),
                },
              ]),
          }),
        }),
      });
      typedStub<[query?: QueryFilter<UserRecord>]>(
        User,
        'find',
      ).mockReturnValue({
        select: () => ({
          exec: () => Promise.reject(new Error('user lookup failed')),
        }),
      });

      const res = deferredResponse();
      messagesController.sync({ user: { _id: viewerId }, query: {} }, res);
      await res.waitForResponse();

      expect(res.statusCode).toBe(400);
    });

    it('returns 400 when sync user lookup fails', async () => {
      typedStub<[query?: QueryFilter<MessageRecord>]>(
        Message,
        'find',
      ).mockReturnValue({
        sort: () => ({
          select: () => ({
            exec: () => Promise.resolve([]),
          }),
        }),
      });
      typedStub<[query?: QueryFilter<UserRecord>]>(
        User,
        'find',
      ).mockReturnValue({
        select: () => ({
          exec: () => Promise.reject(new Error('user lookup failed')),
        }),
      });
      const [user] = await utils.saveUsers(utils.generateUsers(1));

      const res = deferredResponse();
      messagesController.sync({ user: { _id: user._id }, query: {} }, res);
      await res.waitForResponse();
      expect(res.statusCode).toBe(400);
    });
  });

  describe('query scoping and response details', () => {
    const longDescription =
      'I am a long-time member of this community and I love to travel and host people from all over the world. ' +
      'I enjoy cooking, cycling, hiking and sharing stories with travellers passing through my town.';
    const genericError =
      'Snap! Something went wrong. If this keeps happening, please contact us.';

    function saveMembers(count: number): Promise<UserDocument[]> {
      return utils.saveUsersWithCachedPasswords(
        utils.generateUsersWithSharedPassword(count, { public: true }),
      );
    }

    async function prepareSender() {
      const [sender, receiver] = await saveMembers(2);
      const senderDoc = required(await User.findById(sender._id));
      senderDoc.description = longDescription;
      senderDoc.roles = ['user'];
      await senderDoc.save();
      return { sender: senderDoc, receiver };
    }

    async function sendMessage(
      user: object,
      body: Record<string, unknown>,
    ): Promise<DeferredResponse> {
      const res = deferredResponse();
      messagesController.send({ user, body, headers: {} }, res);
      return res.waitForResponse();
    }

    async function seedThread(
      from: UserDocument,
      to: UserDocument,
      content: string,
      read: boolean,
      updated: Date,
    ) {
      const message = await Message.create({
        content,
        userFrom: from._id,
        userTo: to._id,
        read,
      });
      return Thread.create({
        userFrom: from._id,
        userTo: to._id,
        message: message._id,
        read,
        updated,
      });
    }

    it('matches only visible history between the viewer and the requested peers', async () => {
      const [viewer, sent, received, hidden, stranger, outside] =
        await saveMembers(6);
      await Message.create([
        { userFrom: viewer._id, userTo: sent._id, content: 'Sent' },
        { userFrom: received._id, userTo: viewer._id, content: 'Received' },
        {
          userFrom: hidden._id,
          userTo: viewer._id,
          content: 'Hidden',
          shadowHidden: true,
        },
        {
          userFrom: outside._id,
          userTo: viewer._id,
          content: 'Outside the list',
        },
        { userFrom: viewer._id, userTo: outside._id, content: 'Also outside' },
        { userFrom: stranger._id, userTo: outside._id, content: 'Unrelated' },
        {
          userFrom: outside._id,
          userTo: stranger._id,
          content: 'Unrelated reply',
        },
      ]);
      const peers = await findConversationPeers(viewer._id, [
        sent._id,
        received._id,
        hidden._id,
        stranger._id,
      ]);
      expect(peers).toEqual(new Set([String(sent._id), String(received._id)]));
    });

    describe('inbox', () => {
      async function seedInbox() {
        const [viewer, alice, bob, carol] = await saveMembers(4);
        const now = Date.now();
        const incomingUnread = await seedThread(
          alice,
          viewer,
          'first line\nsecond line',
          false,
          new Date(now - 1000),
        );
        await seedThread(viewer, bob, 'Sent', false, new Date(now - 2000));
        await seedThread(bob, viewer, 'Old', true, new Date(now - 3000));
        await seedThread(alice, carol, 'Unrelated', false, new Date(now - 500));
        return { viewer, alice, incomingUnread };
      }
      type Summary = {
        read: boolean;
        message: { excerpt: string };
        userFrom: { username: string };
      };

      it('withholds inbox identities if the block lookup fails', async () => {
        const { viewer } = await seedInbox();
        stubMethod(User, 'distinct').mockImplementationOnce(() => {
          throw new Error('Cannot check inbox visibility');
        });
        const res = deferredResponse();
        messagesController.inbox({ user: viewer, query: {} }, res);
        await res.waitForResponse();
        expect(res.statusCode).toBe(400);
        expect(res.body).toEqual({ message: genericError });
      });

      it('lists only the threads the viewer takes part in, newest first', async () => {
        const { viewer, alice } = await seedInbox();
        const res = deferredResponse();
        messagesController.inbox({ user: viewer, query: {} }, res);
        await res.waitForResponse();

        const threads = bodyArray<Summary>(res.body);
        expect(threads.map(thread => thread.message.excerpt)).toEqual([
          'first line second line',
          'Sent',
          'Old',
        ]);
        expect(threads.map(thread => thread.read)).toEqual([false, true, true]);
        expect(threads[0].userFrom.username).toBe(alice.username);
      });

      it('lists only unread threads addressed to the viewer when asked', async () => {
        const { viewer } = await seedInbox();
        const res = deferredResponse();
        messagesController.inbox(
          { user: viewer, query: { filter: 'unread' } },
          res,
        );
        await res.waitForResponse();

        expect(
          bodyArray<Summary>(res.body).map(thread => thread.message.excerpt),
        ).toEqual(['first line second line']);
      });

      it('honours the requested page and page size', async () => {
        const { viewer } = await seedInbox();
        const res = deferredResponse();
        messagesController.inbox(
          { user: viewer, query: { page: 2, limit: 2 } },
          res,
        );
        await res.waitForResponse();

        expect(
          bodyArray<Summary>(res.body).map(thread => thread.message.excerpt),
        ).toEqual(['Old']);
      });

      it('shortens long excerpts to 100 characters', async () => {
        const [viewer, alice] = await saveMembers(2);
        await seedThread(alice, viewer, 'x'.repeat(150), false, new Date());
        const res = deferredResponse();
        messagesController.inbox({ user: viewer, query: {} }, res);
        await res.waitForResponse();

        expect(bodyArray<Summary>(res.body)[0].message.excerpt).toBe(
          'x'.repeat(100),
        );
      });

      it('returns an empty list when pagination yields no documents', async () => {
        typedStub<
          [
            query: QueryFilter<ThreadRecord>,
            options: Record<string, unknown>,
            callback: LegacyCallback<PaginationPayload>,
          ]
        >(Thread, 'paginate').mockImplementation((query, options, cb) => {
          cb(null, { docs: null, pages: 0 });
        });
        const [viewer] = await saveMembers(1);
        const res = deferredResponse();
        messagesController.inbox({ user: viewer, query: {} }, res);
        await res.waitForResponse();

        expect(res.statusCode).toBe(200);
        expect(res.body).toEqual([]);
      });
    });

    describe('send', () => {
      let notify: Mock;
      const throttle = config.limits.messagesToIndividualsThrottle;
      const originalCount = throttle.count;

      beforeEach(() => {
        notify = stubMethod(messageThrottleAlerts, 'notify').mockResolvedValue(
          undefined,
        );
      });
      afterEach(() => {
        throttle.count = originalCount;
      });

      it('rejects content that is empty once its markup is stripped', async () => {
        const { sender, receiver } = await prepareSender();
        const res = await sendMessage(sender, {
          userTo: receiver._id.toString(),
          content: '<p> </p>',
        });

        expect(res.statusCode).toBe(400);
        expect(bodyField<string>(res.body, 'message')).toBe(
          'Please write a message.',
        );
      });

      it('throttles only above the limit and counts only the sender’s own recipients', async () => {
        throttle.count = 1;
        const { sender, receiver } = await prepareSender();
        const [stranger, other, another] = await saveMembers(3);
        await Message.create([
          { content: 'Mine', userFrom: sender._id, userTo: other._id },
          { content: 'Theirs', userFrom: stranger._id, userTo: receiver._id },
          {
            content: 'Theirs too',
            userFrom: stranger._id,
            userTo: another._id,
          },
        ]);

        const atLimit = await sendMessage(sender, {
          userTo: new mongoose.Types.ObjectId().toString(),
          content: 'Hello there friend',
        });
        expect(atLimit.statusCode).toBe(404);
        expect(notify).not.toHaveBeenCalled();

        await Message.create({
          content: 'Mine again',
          userFrom: sender._id,
          userTo: another._id,
        });
        const overLimit = await sendMessage(sender, {
          userTo: new mongoose.Types.ObjectId().toString(),
          content: 'Hello there friend',
        });
        expect(overLimit.statusCode).toBe(429);
        expect(notify).toHaveBeenCalledExactlyOnceWith(
          sender,
          2,
          expect.objectContaining({
            windowStart: expect.any(Date),
            windowEnd: expect.any(Date),
          }),
        );
      });

      it('records the throttle hit in the statistics', async () => {
        throttle.count = -1;
        const stat = stubMethod(statService, 'stat');
        const { sender } = await prepareSender();
        await sendMessage(sender, {
          userTo: new mongoose.Types.ObjectId().toString(),
          content: 'Hello there friend',
        });

        expect(stat).toHaveBeenCalledTimes(1);
        expect(stat.mock.calls[0][0]).toEqual({
          namespace: 'message-throttle',
          counts: { count: 1 },
          tags: {},
        });
      });

      it('logs a failure to queue the throttle alert', async () => {
        throttle.count = -1;
        const failure = new Error('Notification unavailable');
        notify.mockRejectedValue(failure);
        const log = stubMethod(winston.Logger.prototype, 'log');
        const { sender } = await prepareSender();
        await sendMessage(sender, {
          userTo: new mongoose.Types.ObjectId().toString(),
          content: 'Hello there friend',
        });

        const entry = required(
          log.mock.calls
            .map(args => ({ args }))
            .find(
              call =>
                call.args[1] ===
                'Failed queuing message throttle notification.',
            ),
        );
        expect(entry.args[0]).toBe('error');
        expect((entry.args as unknown[])[2] as object).toHaveProperty('error');
      });

      it('tells the sender when the recipient does not exist', async () => {
        const { sender } = await prepareSender();
        const res = await sendMessage(sender, {
          userTo: new mongoose.Types.ObjectId().toString(),
          content: 'Hello there friend',
        });

        expect(res.statusCode).toBe(404);
        expect(bodyField<string>(res.body, 'message')).toBe(
          'Member you are writing to does not exist.',
        );
      });

      it('gives the same answer when the recipient lookup fails', async () => {
        const { sender, receiver } = await prepareSender();
        typedStub<[query?: QueryFilter<UserRecord>]>(
          User,
          'findOne',
        ).mockReturnValue({
          exec: () => Promise.reject(new Error('recipient lookup failed')),
        });
        const res = await sendMessage(sender, {
          userTo: receiver._id.toString(),
          content: 'Hello there friend',
        });

        expect(res.statusCode).toBe(404);
        expect(bodyField<string>(res.body, 'message')).toBe(
          'Member you are writing to does not exist.',
        );
      });

      it('asks a sender without a profile description to write one', async () => {
        const [sender, receiver] = await saveMembers(2);
        const res = await sendMessage(sender, {
          userTo: receiver._id.toString(),
          content: 'Hello there friend',
        });

        expect(res.statusCode).toBe(400);
        expect(bodyField<string>(res.body, 'error')).toBe('empty-profile');
        expect(bodyField<string>(res.body, 'message')).toBe(
          'Please fill out your profile description before you send messages.',
        );
        expect(bodyField<number>(res.body, 'limit')).toBeGreaterThan(0);
      });

      it('treats a sender missing from the database as having no profile', async () => {
        const [receiver] = await saveMembers(1);
        const ghost = utils.createTestUser();
        ghost.roles = ['user'];
        const res = await sendMessage(ghost, {
          userTo: receiver._id.toString(),
          content: 'Hello there friend',
        });

        expect(res.statusCode).toBe(400);
        expect(bodyField<string>(res.body, 'error')).toBe('empty-profile');
      });

      it('only lets a sender without a description reply in a thread they take part in', async () => {
        const [sender, receiver, third, fourth] = await saveMembers(4);
        await seedThread(third, fourth, 'Not ours', false, new Date());
        const unrelated = await sendMessage(sender, {
          userTo: receiver._id.toString(),
          content: 'Hello there friend',
        });
        expect(unrelated.statusCode).toBe(400);
        expect(bodyField<string>(unrelated.body, 'error')).toBe(
          'empty-profile',
        );

        await seedThread(receiver, sender, 'Hi first', false, new Date());
        const reply = await sendMessage(sender, {
          userTo: receiver._id.toString(),
          content: 'Hello there friend',
        });
        expect(reply.statusCode).toBe(200);
      });

      it('stores the message and its thread as unread for the recipient', async () => {
        const { sender, receiver } = await prepareSender();
        const res = await sendMessage(sender, {
          userTo: receiver._id.toString(),
          content: 'Hello there friend',
        });

        expect(res.statusCode).toBe(200);
        const thread = required(
          await Thread.findOne({ userFrom: sender._id, userTo: receiver._id }),
        );
        expect(thread.read!).toBe(false);
        expect(thread.message!.toString()).toBe(
          bodyField<string>(res.body, '_id').toString(),
        );
      });

      it('updates the existing thread of the pair, whichever way round it was started', async () => {
        const { sender, receiver } = await prepareSender();
        const [third, fourth] = await saveMembers(2);
        const unrelated = await seedThread(
          third,
          fourth,
          'Not ours',
          false,
          new Date('2020-01-01'),
        );
        const pair = await seedThread(
          receiver,
          sender as unknown as UserDocument,
          'Started by them',
          true,
          new Date('2020-01-02'),
        );
        const res = await sendMessage(sender, {
          userTo: receiver._id.toString(),
          content: 'Hello there friend',
        });

        expect(res.statusCode).toBe(200);
        expect(await Thread.countDocuments({})).toBe(2);
        expect(
          required(await Thread.findById(unrelated._id)).message!.toString(),
        ).toBe(unrelated.message!.toString());
        const updated = required(await Thread.findById(pair._id));
        expect(updated.message!.toString()).toBe(
          bodyField<string>(res.body, '_id').toString(),
        );
        expect(updated.read!).toBe(false);
      });

      it('creates no thread for a restricted sender', async () => {
        const { sender, receiver } = await prepareSender();
        sender.roles = ['user', 'shadowban'];
        await sender.save();
        const res = await sendMessage(sender, {
          userTo: receiver._id.toString(),
          content: 'Hidden from recipient',
        });

        expect(res.statusCode).toBe(200);
        expect(await Thread.countDocuments({})).toBe(0);
      });

      it('logs a failure to save the message', async () => {
        typedStub<[callback: LegacyCallback]>(
          Message.prototype,
          'save',
        ).mockImplementation(() => Promise.reject(new Error('save failed')));
        const log = stubMethod(winston.Logger.prototype, 'log');
        const { sender, receiver } = await prepareSender();
        const res = await sendMessage(sender, {
          userTo: receiver._id.toString(),
          content: 'This will not save',
        });

        expect(res.statusCode).toBe(400);
        const entry = required(
          log.mock.calls
            .map(args => ({ args }))
            .find(call => call.args[1] === 'Message failed to send. #sa239'),
        );
        expect(entry.args[0]).toBe('error');
      });
    });

    describe('markRead', () => {
      for (const messageIds of [
        ['aaaaaaaaaaaaaaaaaaaaaaaaa'],
        ['xaaaaaaaaaaaaaaaaaaaaaaaa'],
        [['aaaaaaaaaaaaaaaaaaaaaaaa']],
      ]) {
        it(`rejects malformed identifiers ${JSON.stringify(messageIds)}`, async () => {
          const res = deferredResponse();
          messagesController.markRead(
            {
              user: { _id: new mongoose.Types.ObjectId() },
              body: { messageIds },
            },
            res,
          );
          await res.waitForResponse();

          expect(res.statusCode).toBe(400);
          expect(bodyField<string>(res.body, 'message')).toBe(
            'Invalid message identifiers.',
          );
        });
      }

      it('clears private badges but sends receipts only for unblocked conversations in a batch', async () => {
        const [viewer, sender, hidden, other] = await saveMembers(4);
        await User.updateOne({ _id: sender._id }, { blocked: [viewer._id] });
        viewer.blocked = [hidden._id];
        await viewer.save();
        const threads = await Promise.all(
          [sender, hidden, other].map(peer =>
            seedThread(peer, viewer, 'Incoming message', false, new Date()),
          ),
        );
        const messageIds = threads.map(thread => String(thread.message));
        const res = deferredResponse();
        await messagesController.markRead(
          { user: viewer, body: { messageIds } },
          res,
        );
        expect(res.statusCode).toBe(200);
        expect(await Thread.countDocuments({ read: true })).toBe(3);
        expect(await Message.distinct('userFrom', { read: true })).toEqual([
          other._id,
        ]);
        expect(await Message.countDocuments({ privatelyRead: true })).toBe(2);
        expect(
          await Message.countDocuments({ privatelyRead: true, read: true }),
        ).toBe(0);
        const privateMessage = await Message.findById(messageIds[0]).lean();
        expect(privateMessage).not.toHaveProperty('privatelyRead');
      });

      it('accepts an empty list without touching any message', async () => {
        const update = vi.spyOn(Message, 'updateMany');
        const res = deferredResponse();
        messagesController.markRead(
          {
            user: { _id: new mongoose.Types.ObjectId() },
            body: { messageIds: [] },
          },
          res,
        );
        await res.waitForResponse();

        expect(res.statusCode).toBe(200);
        expect(update).not.toHaveBeenCalled();
      });

      it('explains why marking messages read failed', async () => {
        stubMethod(Message, 'updateMany').mockRejectedValue(
          new Error('update failed'),
        );
        const [user] = await saveMembers(1);
        const res = deferredResponse();
        messagesController.markRead(
          {
            user: { id: user._id.toString(), _id: user._id },
            body: { messageIds: [new mongoose.Types.ObjectId().toString()] },
          },
          res,
        );
        await res.waitForResponse();

        expect(res.statusCode).toBe(400);
        expect(bodyField<string>(res.body, 'message')).toBe(genericError);
      });
    });

    describe('guards and failures', () => {
      it('answers unauthenticated count and sync requests with the forbidden message', async () => {
        const count = deferredResponse();
        messagesController.messagesCount({}, count);
        const sync = deferredResponse();
        messagesController.sync({}, sync);
        await count.waitForResponse();
        await sync.waitForResponse();

        for (const res of [count, sync]) {
          expect(res.statusCode).toBe(403);
          expect(bodyField<string>(res.body, 'message')).toBe('Forbidden.');
        }
      });

      it('answers unauthenticated and empty draft previews with their messages', () => {
        const unauthenticated = deferredResponse();
        messagesController.preview({}, unauthenticated);
        expect(unauthenticated.statusCode).toBe(403);
        expect(bodyField<string>(unauthenticated.body, 'message')).toBe(
          'Forbidden.',
        );

        const empty = deferredResponse();
        messagesController.preview({ user: {}, body: { content: ' ' } }, empty);
        expect(empty.statusCode).toBe(400);
        expect(bodyField<string>(empty.body, 'message')).toBe(
          'Please write a message.',
        );
      });

      it('explains why counting unread threads failed', async () => {
        stubMethod(Thread, 'countDocuments').mockRejectedValue(
          new Error('count failed'),
        );
        const [user] = await saveMembers(1);
        const res = deferredResponse();
        messagesController.messagesCount({ user }, res);
        await res.waitForResponse();

        expect(res.statusCode).toBe(400);
        expect(bodyField<string>(res.body, 'message')).toBe(genericError);
      });

      it('explains why a sync failed', async () => {
        stubMethod(Message, 'find').mockReturnValue({
          sort: () => ({
            select: () => ({
              exec: () => Promise.reject(new Error('find failed')),
            }),
          }),
        } as unknown as ReturnType<typeof Message.find>);
        const [user] = await saveMembers(1);
        const res = deferredResponse();
        messagesController.sync({ user, query: {} }, res);
        await res.waitForResponse();

        expect(res.statusCode).toBe(400);
        expect(bodyField<string>(res.body, 'message')).toBe(genericError);
      });
    });

    describe('threadByUser', () => {
      async function seedConversations() {
        const [viewer, alice, bob] = await saveMembers(3);
        const fromAlice = await seedThread(
          alice,
          viewer,
          'From Alice',
          false,
          new Date(),
        );
        const fromBob = await seedThread(
          bob,
          viewer,
          'From Bob',
          false,
          new Date(),
        );
        return { viewer, alice, bob, fromAlice, fromBob };
      }

      async function readFirstMessage(
        viewer: UserDocument,
        other: UserDocument,
      ) {
        const req = {
          user: viewer,
          query: { page: 1, limit: 1, includeHostingReplyStatus: 'true' },
        };
        const res = deferredResponse();
        res.locals = {
          paginate: { href: ({ page }) => `/thread?page=${page}` },
        };
        messagesController.threadByUser(
          req,
          res,
          () => messagesController.thread(req, res),
          other._id.toString(),
        );
        return (await res.waitForResponse()).body;
      }

      it('rejects the username fallback for a normal conversation', async () => {
        const { viewer, alice } = await seedConversations();
        const lookup = vi.spyOn(User, 'findOne');
        const res = deferredResponse();
        const next = vi.fn();
        await messagesController.threadByUser(
          { user: viewer, query: {} },
          res,
          next,
          '@' + alice.username,
        );
        expect(lookup.mock.results[0].value.projection()).toEqual({ _id: 1 });
        expect(res.statusCode).toBe(404);
        expect(res.body).toEqual({ message: 'Not found.' });
        expect(next).not.toHaveBeenCalled();
      });

      it('never falls back to a visible profile when checking a block fails', async () => {
        const { viewer, alice } = await seedConversations();
        stubMethod(User, 'exists').mockImplementationOnce(() => {
          throw new Error('Cannot check conversation permissions');
        });
        const res = deferredResponse();
        const next = vi.fn();
        await messagesController.threadByUser(
          { user: viewer, query: {} },
          res,
          next,
          String(alice._id),
        );
        expect(res.statusCode).toBe(400);
        expect(res.body).toEqual({ message: genericError });
        expect(next).not.toHaveBeenCalled();
      });

      it('retains the incoming message if the blocked sender’s profile has gone', async () => {
        const { viewer, alice } = await seedConversations();
        await User.updateOne({ _id: viewer._id }, { blocked: [alice._id] });
        await User.deleteOne({ _id: alice._id });
        expect(await readFirstMessage(viewer, alice)).toMatchObject({
          readOnly: true,
          messages: [{ userFrom: null, read: false }],
        });
      });

      it('does not disclose a block through an empty conversation page', async () => {
        const [viewer, peer] = await saveMembers(2);
        viewer.description = '';
        const empty = {
          messages: [],
          profileMinimumLength: config.profileMinimumLength,
          hasUnansweredHostingMessage: false,
          hostingRequest: null,
        };
        expect(await readFirstMessage(viewer, peer)).toEqual(empty);
        await User.updateOne({ _id: peer._id }, { blocked: [viewer._id] });
        expect(await readFirstMessage(viewer, peer)).toEqual(empty);
      });

      it('checks plain text at the exact minimum and exempts existing threads', async () => {
        const [viewer, peer] = await saveMembers(2);
        const limit = config.profileMinimumLength;
        viewer.description = '<p>' + 'a'.repeat(limit - 1) + '</p>';
        expect(await readFirstMessage(viewer, peer)).toMatchObject({
          profileMinimumLength: limit,
        });
        viewer.description = 'a'.repeat(limit);
        expect(await readFirstMessage(viewer, peer)).not.toHaveProperty(
          'profileMinimumLength',
        );
        viewer.description = 'short';
        const thread = await seedThread(peer, viewer, 'Hi', true, new Date());
        await Message.deleteOne({ _id: thread.message });
        expect(await readFirstMessage(viewer, peer)).not.toHaveProperty(
          'profileMinimumLength',
        );
      });

      it('skips the profile check on legacy and nonempty pages', async () => {
        const [viewer, peer] = await saveMembers(2);
        viewer.description = 'short';
        const lookup = vi.spyOn(Thread, 'findOne');
        const req = { user: viewer, query: {} };
        const res = deferredResponse();
        messagesController.threadByUser(
          req,
          res,
          () => messagesController.thread(req, res),
          peer._id.toString(),
        );
        expect((await res.waitForResponse()).body).toEqual([]);
        expect(lookup).not.toHaveBeenCalled();

        await Message.create({
          userFrom: peer._id,
          userTo: viewer._id,
          content: 'Hi',
        });
        const page = await readFirstMessage(viewer, peer);
        expect(page).not.toHaveProperty('profileMinimumLength');
        expect(lookup).not.toHaveBeenCalled();
      });

      it('handles a failed thread lookup for a short profile', async () => {
        const [viewer, peer] = await saveMembers(2);
        viewer.description = 'short';
        stubMethod(Thread, 'findOne').mockImplementationOnce(() => {
          throw new Error('Thread lookup failed');
        });
        expect(await readFirstMessage(viewer, peer)).toEqual({
          message: genericError,
        });
      });

      it('orders messages created at the same moment newest first', async () => {
        const [viewer, guest] = await saveMembers(2);
        const created = new Date('2026-10-01');
        await Message.create([
          {
            userFrom: guest._id,
            userTo: viewer._id,
            content: 'First',
            created,
          },
          {
            userFrom: guest._id,
            userTo: viewer._id,
            content: 'Second',
            created,
          },
        ]);

        const page = await readFirstMessage(viewer, guest);
        expect(
          bodyField<string>(
            bodyField<object[]>(page, 'messages')[0],
            'content',
          ),
        ).toContain('Second');
      });

      it('reports an unanswered hosting message across pages and hides it after a reply', async () => {
        const [viewer, guest] = await saveMembers(2);
        const incoming = {
          userFrom: guest._id,
          userTo: viewer._id,
          content: 'A fictional hosting request.',
          hostingDetails: { guests: 1 },
        };
        async function readPage() {
          const req = {
            user: viewer,
            query: { page: 1, limit: 1, includeHostingReplyStatus: 'true' },
          };
          const res = deferredResponse();
          res.locals = {
            paginate: { href: ({ page }) => `/thread?page=${page}` },
          };
          messagesController.threadByUser(
            req,
            res,
            () => messagesController.thread(req, res),
            guest._id.toString(),
          );
          return (await res.waitForResponse()).body;
        }

        const findLatest = vi.spyOn(Message, 'findOne');
        expect(
          bodyField<boolean>(await readPage(), 'hasUnansweredHostingMessage'),
        ).toBe(false);
        expect(findLatest.mock.results[0].value.projection()!).toEqual({
          userFrom: 1,
        });
        const hostingQuery = findLatest.mock.results[1].value;
        expect(hostingQuery.getOptions().sort!).toEqual({
          created: -1,
          _id: -1,
        });
        expect(hostingQuery.projection()!).toEqual({ hostingDetails: 1 });

        await Message.create([
          { ...incoming, created: new Date('2026-10-01') },
          {
            userFrom: guest._id,
            userTo: viewer._id,
            content: 'A fictional follow-up.',
            created: new Date('2026-10-02'),
          },
        ]);

        const page = await readPage();
        expect(bodyField<object[]>(page, 'messages').length).toBe(1);
        expect(
          bodyField<string>(
            bodyField<object[]>(page, 'messages')[0],
            'content',
          ),
        ).toContain('A fictional follow-up.');
        expect(bodyField<object>(page, 'hostingRequest')).toHaveProperty(
          'departure',
          undefined,
        );
        expect(bodyField<boolean>(page, 'hasUnansweredHostingMessage')).toBe(
          true,
        );

        await Message.create([
          {
            userFrom: viewer._id,
            userTo: guest._id,
            content: 'A fictional reply.',
            created: new Date('2026-10-03'),
          },
          { ...incoming, created: new Date('2026-10-04'), shadowHidden: true },
        ]);
        expect(
          bodyField<boolean>(await readPage(), 'hasUnansweredHostingMessage'),
        ).toBe(false);

        const datedRequest = {
          ...incoming,
          hostingDetails: {
            guests: 1,
            arrival: '2026-10-08',
            departure: '2026-10-10',
          },
          created: new Date('2026-10-03'),
        };
        await Message.create(datedRequest);
        const tiedPage = await readPage();
        expect(
          bodyField<boolean>(tiedPage, 'hasUnansweredHostingMessage'),
        ).toBe(true);
        expect(
          bodyField<string>(
            bodyField<object[]>(tiedPage, 'messages')[0],
            'content',
          ),
        ).toContain(incoming.content);
        const reply = { userFrom: viewer._id, userTo: guest._id };
        await Message.create({
          ...reply,
          content: '<p data-hosting="yes">Yes</p>',
          created: new Date('2026-10-05'),
        });
        await Message.create({
          ...reply,
          content: 'Welcome!',
          created: new Date('2026-10-06'),
        });
        expect(bodyField<object>(await readPage(), 'hostingRequest')).toEqual({
          departure: '2026-10-10',
        });
        await Message.create({
          ...reply,
          content: '<p data-hosting="no">No</p>',
          created: new Date('2026-10-07'),
        });
        expect(await readPage()).toHaveProperty('hostingRequest', null);
      });

      it('returns a bad request if the hosting reply query fails', async () => {
        const [viewer, guest] = await saveMembers(2);
        typedStub(Message, 'findOne').mockReturnValue({
          sort() {
            return this;
          },
          select() {
            return this;
          },
          exec: async () => {
            throw new Error('Fictional database error');
          },
        });
        const res = deferredResponse();
        messagesController.threadByUser(
          { user: viewer, query: { includeHostingReplyStatus: 'true' } },
          res,
          () => {
            throw new Error('Unexpected successful response');
          },
          guest._id.toString(),
        );
        expect((await res.waitForResponse()).statusCode).toBe(400);
      });

      it('leaves messages unread unless asked to mark them read', async () => {
        const { viewer, alice, fromAlice } = await seedConversations();
        const res = deferredResponse();
        let nextCalled = false;
        messagesController.threadByUser(
          { user: viewer, query: {} },
          res,
          () => {
            nextCalled = true;
          },
          alice._id.toString(),
        );
        await new Promise(resolve => setTimeout(resolve, 100));

        expect(nextCalled).toBe(true);
        expect(required(await Thread.findById(fromAlice._id)).read!).toBe(
          false,
        );
        expect(await Message.countDocuments({ read: true })).toBe(0);
      });

      it('clears only the private badge when opening blocked history on mobile', async () => {
        const { viewer, alice, fromAlice, fromBob } = await seedConversations();
        await User.updateOne({ _id: alice._id }, { blocked: [viewer._id] });
        const req = { user: viewer, query: {} };
        const res = deferredResponse();
        await messagesController.threadByUser(
          req,
          res,
          () => messagesController.thread(req, res),
          String(alice._id),
          true,
        );
        await res.waitForResponse();
        expect(res.statusCode).toBe(200);
        expect(required(await Thread.findById(fromAlice._id)).read).toBe(true);
        expect(required(await Thread.findById(fromBob._id)).read).toBe(false);
        expect(await Message.countDocuments({ read: true })).toBe(0);
        expect(await Message.distinct('_id', { privatelyRead: true })).toEqual([
          fromAlice.message,
        ]);
      });

      it('marks only the opened conversation read', async () => {
        const { viewer, alice, fromAlice, fromBob } = await seedConversations();
        await new Promise<void>(resolve => {
          messagesController.threadByUser(
            { user: viewer, query: {} },
            deferredResponse(),
            () => resolve(),
            alice._id.toString(),
            true,
          );
        });

        expect(required(await Thread.findById(fromAlice._id)).read!).toBe(true);
        expect(required(await Thread.findById(fromBob._id)).read!).toBe(false);
        expect(await Message.countDocuments({ read: true })).toBe(1);
      });

      it('does not write anything when the viewer received nothing', async () => {
        const { viewer, alice } = await seedConversations();
        const messageUpdate = vi.spyOn(Message, 'updateMany');
        const threadUpdate = vi.spyOn(Thread, 'updateMany');
        await new Promise<void>(resolve => {
          messagesController.threadByUser(
            { user: alice, query: {} },
            deferredResponse(),
            () => resolve(),
            viewer._id.toString(),
            true,
          );
        });

        expect(messageUpdate).not.toHaveBeenCalled();
        expect(threadUpdate).not.toHaveBeenCalled();
      });

      it('stops when pagination reports an error', async () => {
        const { viewer, alice } = await seedConversations();
        typedStub<
          [
            query: QueryFilter<MessageRecord>,
            options: Record<string, unknown>,
            callback: LegacyCallback<PaginationPayload>,
          ]
        >(Message, 'paginate').mockImplementation((query, options, cb) => {
          cb(new Error('paginate failed'), { docs: [], pages: 1 });
        });
        const res = deferredResponse();
        let nextCalled = false;
        messagesController.threadByUser(
          { user: viewer, query: {} },
          res,
          () => {
            nextCalled = true;
          },
          alice._id.toString(),
        );
        await res.waitForResponse();

        expect(res.statusCode).toBe(400);
        expect(nextCalled).toBe(false);
      });

      it('sets no pagination link for an empty page', async () => {
        const { viewer, alice } = await seedConversations();
        typedStub<
          [
            query: QueryFilter<MessageRecord>,
            options: Record<string, unknown>,
            callback: LegacyCallback<PaginationPayload>,
          ]
        >(Message, 'paginate').mockImplementation((query, options, cb) => {
          cb(null, { docs: [], pages: 2 });
        });
        const res = deferredResponse();
        res.locals = { paginate: { href: ({ page }) => `/x?page=${page}` } };
        let linked = false;
        res.links = () => {
          linked = true;
          return res;
        };
        await new Promise<void>(resolve => {
          messagesController.threadByUser(
            { user: viewer, query: { page: 1, limit: 1 } },
            res,
            () => resolve(),
            alice._id.toString(),
          );
        });

        expect(linked).toBe(false);
      });
    });

    describe('sync', () => {
      type SyncBody = {
        messages: Record<string, Array<{ content: string }>>;
        users: Array<{ _id: string }>;
      };
      async function seedSync() {
        const [viewer, alice, bob, carol] = await saveMembers(4);
        const at = (iso: string) => new Date(iso);
        await Message.create([
          {
            content: 'January',
            userFrom: alice._id,
            userTo: viewer._id,
            created: at('2020-01-01'),
          },
          {
            content: 'February',
            userFrom: viewer._id,
            userTo: alice._id,
            created: at('2020-02-01'),
          },
          {
            content: 'March',
            userFrom: alice._id,
            userTo: viewer._id,
            created: at('2020-03-01'),
          },
          {
            content: 'Hidden',
            userFrom: alice._id,
            userTo: viewer._id,
            shadowHidden: true,
            created: at('2020-02-15'),
          },
          {
            content: 'Unrelated',
            userFrom: bob._id,
            userTo: carol._id,
            created: at('2020-02-10'),
          },
        ]);
        return { viewer, alice };
      }
      async function runSync(
        user: UserDocument,
        query: Record<string, unknown>,
      ) {
        const res = deferredResponse();
        messagesController.sync({ user, query }, res);
        await res.waitForResponse();
        const body = res.body as SyncBody;
        return {
          res,
          contents: Object.values(body.messages)
            .flat()
            .map(message => message.content)
            .sort(),
          users: body.users.map(user => String(user._id)).sort(),
        };
      }

      it('returns only visible messages of the viewer and only the members involved', async () => {
        const { viewer, alice } = await seedSync();
        const { contents, users } = await runSync(viewer, {});

        expect(contents).toEqual(['February', 'January', 'March']);
        expect(users).toEqual([String(viewer._id), String(alice._id)].sort());
      });

      it('limits messages to the requested date range', async () => {
        const { viewer } = await seedSync();

        expect(
          (
            await runSync(viewer, {
              dateFrom: '2020-01-15',
              dateTo: '2020-02-20',
            })
          ).contents,
        ).toEqual(['February']);
        expect(
          (await runSync(viewer, { dateFrom: '2020-01-15' })).contents,
        ).toEqual(['February', 'March']);
        expect(
          (await runSync(viewer, { dateTo: '2020-02-20' })).contents,
        ).toEqual(['February', 'January']);
      });

      it('accepts a start date in the future when no end date is given', async () => {
        const { viewer } = await seedSync();
        const { res, contents } = await runSync(viewer, {
          dateFrom: '2999-01-01',
        });

        expect(res.statusCode).toBe(200);
        expect(contents).toEqual([]);
      });
    });
  });
});
