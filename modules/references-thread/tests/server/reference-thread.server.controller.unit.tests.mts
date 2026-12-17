import { expect, vi } from 'vitest';
import { stubMethod } from '../../../../testutils/server/mocks.mts';
import mongoose from 'mongoose';
import referenceController from './../../server/controllers/reference-thread.server.controller.mts';
import statService from './../../../stats/server/services/stats.server.service.mts';
import * as utils from '../../../../testutils/server/data.server.testutil.mts';
import mockModule from '../../../../testutils/server/mock-module.mts';
import type {
  MessageDocument,
  MessageModel,
  MessageRecord,
  ReferenceThreadDocument,
  ReferenceThreadModel,
  ReferenceThreadRecord,
  ThreadModel,
  ThreadRecord,
  UserDocument,
  UserModel,
  UserRecord,
} from '../../../../testutils/server/model-contracts.mts';
/**
 * Unit tests for reference-thread controller guard and validation branches.
 */

const ReferenceThread = mongoose.model<
  ReferenceThreadRecord,
  ReferenceThreadModel
>('ReferenceThread');
const Thread = mongoose.model<ThreadRecord, ThreadModel>('Thread');
const User = mongoose.model<UserRecord, UserModel>('User');
const Message = mongoose.model<MessageRecord, MessageModel>('Message');

type ResponseBody = {
  message?: string;
  allowCreatingReference?: boolean;
  userFrom?: import('mongoose').Types.ObjectId;
  userTo?: import('mongoose').Types.ObjectId;
  reference?: 'yes' | 'no';
  _id?: string | import('mongoose').Types.ObjectId;
};
type DeferredResponse = {
  statusCode: number;
  body: ResponseBody | null;
  status(code: number): DeferredResponse;
  send(body: ResponseBody): DeferredResponse;
  json(body: ResponseBody): DeferredResponse;
  waitForResponse(): Promise<DeferredResponse>;
};
function responseBody(response: DeferredResponse): ResponseBody {
  if (response.body === null) throw new Error('Expected a response body');
  return response.body;
}
type ReferenceRequest = {
  user?: UserDocument;
  referenceThread?: ReferenceThreadDocument | { _id: string; reference: 'yes' };
  body?: {
    userTo?: string;
    reference?: 'yes' | 'no';
    feedback?: string;
    [key: string]: unknown;
  };
};
type Next = (error?: unknown) => void;
type ReferenceController = {
  readReferenceThread(
    request: ReferenceRequest,
    response: DeferredResponse,
  ): void;
  readReferenceThreadById(
    request: ReferenceRequest,
    response: DeferredResponse,
    next: Next,
    userToId: string,
  ): void;
  createReferenceThread(
    request: ReferenceRequest,
    response: DeferredResponse,
  ): void;
};
const controller = referenceController as unknown as ReferenceController;

function deferredResponse(): DeferredResponse {
  let resolveResponse!: (response: DeferredResponse) => void;
  const promise = new Promise<DeferredResponse>(resolve => {
    resolveResponse = resolve;
  });
  const res: DeferredResponse = {
    statusCode: 200,
    body: null,
    status(code) {
      res.statusCode = code;
      return res;
    },
    send(body) {
      res.body = body;
      resolveResponse(res);
      return res;
    },
    json(body) {
      res.body = body;
      resolveResponse(res);
      return res;
    },
    waitForResponse() {
      return promise;
    },
  };
  return res;
}

type LogEntry = { level: string; message: string; detail?: unknown };
async function loadControllerWithLog(
  logged: LogEntry[],
): Promise<ReferenceController> {
  const { default: controller } = await mockModule<{
    default: ReferenceController;
  }>(
    new URL(
      './../../server/controllers/reference-thread.server.controller.mts',
      import.meta.url,
    ),
    {
      '@trustroots/logger': (
        level: string,
        message: string,
        detail?: unknown,
      ) => {
        logged.push({ level, message, detail });
      },
    },
  );
  return controller;
}

async function createThreadWithMessage(
  author: UserDocument,
  other: UserDocument,
  fromAuthor: boolean,
) {
  const userFrom = fromAuthor ? author._id : other._id;
  const userTo = fromAuthor ? other._id : author._id;
  const message = await new Message({
    content: 'Thread message',
    userFrom,
    userTo,
  }).save();
  const thread = await new Thread({
    userFrom: author._id,
    userTo: other._id,
    message: message._id,
    read: false,
    updated: Date.now(),
  }).save();
  return { message, thread };
}

describe('Reference thread controller unit tests', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    return utils.clearDatabase();
  });

  describe('readReferenceThread', () => {
    it('returns an empty object when no reference is attached', async () => {
      const res = deferredResponse();
      controller.readReferenceThread({}, res);
      await res.waitForResponse();
      expect(responseBody(res)).toEqual({});
    });
  });

  describe('readReferenceThreadById', () => {
    it('responds with 403 without a user', async () => {
      const res = deferredResponse();
      controller.readReferenceThreadById(
        {},
        res,
        () => {},
        new mongoose.Types.ObjectId().toString(),
      );
      await res.waitForResponse();
      expect(res.statusCode).toBe(403);
    });

    it('responds with 400 for an invalid id', async () => {
      const [user] = await utils.saveUsersWithCachedPasswords(
        utils.generateUsersWithSharedPassword(1, { public: true }),
      );
      const res = deferredResponse();
      controller.readReferenceThreadById({ user }, res, () => {}, 'bad-id');
      await res.waitForResponse();
      expect(res.statusCode).toBe(400);
    });

    it('calls next when a reference thread exists', async () => {
      const [author, other] = await utils.saveUsersWithCachedPasswords(
        utils.generateUsersWithSharedPassword(2, { public: true }),
      );
      const { thread: messageThread } = await createThreadWithMessage(
        author,
        other,
        false,
      );
      const thread = await new ReferenceThread({
        thread: messageThread._id,
        userFrom: author._id,
        userTo: other._id,
        reference: 'yes',
      }).save();

      const req: ReferenceRequest & {
        referenceThread?: ReferenceThreadDocument;
      } = { user: author };
      let nextCalled = false;
      await new Promise<void>(resolve => {
        controller.readReferenceThreadById(
          req,
          deferredResponse(),
          () => {
            nextCalled = true;
            resolve();
          },
          other._id.toString(),
        );
      });

      expect(nextCalled).toBe(true);
      if (!req.referenceThread) {
        throw new Error('Expected the controller to attach a reference thread');
      }
      expect(req.referenceThread._id.toString()).toBe(thread._id.toString());
    });

    it('responds with 404 and allowCreatingReference when messaging is allowed', async () => {
      const [author, other] = await utils.saveUsersWithCachedPasswords(
        utils.generateUsersWithSharedPassword(2, { public: true }),
      );
      await createThreadWithMessage(author, other, false);

      const res = deferredResponse();
      controller.readReferenceThreadById(
        { user: author },
        res,
        () => {},
        other._id.toString(),
      );
      await res.waitForResponse();
      expect(res.statusCode).toBe(404);
      expect(responseBody(res).allowCreatingReference!).toBe(true);
    });

    it('does not allow creating a reference when the other person has not messaged you', async () => {
      const [author, other, third] = await utils.saveUsersWithCachedPasswords(
        utils.generateUsersWithSharedPassword(3, { public: true }),
      );
      await createThreadWithMessage(author, other, true);
      await createThreadWithMessage(third, author, false);

      const res = deferredResponse();
      controller.readReferenceThreadById(
        { user: author },
        res,
        () => {},
        other._id.toString(),
      );
      await res.waitForResponse();

      expect(res.statusCode).toBe(404);
      expect(responseBody(res)).toEqual({
        message: 'Not found.',
        allowCreatingReference: false,
      });
    });

    it('passes message lookup errors to next when no reference exists', async () => {
      const [author, other] = await utils.saveUsersWithCachedPasswords(
        utils.generateUsersWithSharedPassword(2, { public: true }),
      );
      type CallbackQuery<T> = {
        sort(order: string): CallbackQuery<T>;
        exec(
          callback?: (error: Error | null, document: T | null) => void,
        ): void | Promise<T | null>;
      };
      const referenceThreadQueries = ReferenceThread as unknown as {
        findOne(query: object): CallbackQuery<ReferenceThreadDocument>;
      };
      const noReferenceQuery: CallbackQuery<ReferenceThreadDocument> = {
        sort() {
          return this;
        },
        exec(callback) {
          if (callback) callback(null, null);
          return Promise.resolve(null);
        },
      };
      stubMethod(referenceThreadQueries, 'findOne').mockReturnValue(
        noReferenceQuery,
      );
      const messageModelWithPromiseFindOne = Message as unknown as {
        findOne(query: object): { exec(): Promise<MessageDocument | null> };
      };
      stubMethod(messageModelWithPromiseFindOne, 'findOne').mockReturnValue({
        exec: () => Promise.reject(new Error('message lookup failed')),
      });

      let nextArg: unknown;
      await new Promise<void>(resolve => {
        controller.readReferenceThreadById(
          { user: author },
          deferredResponse(),
          err => {
            nextArg = err;
            resolve();
          },
          other._id.toString(),
        );
      });

      if (!(nextArg instanceof Error))
        throw new Error('Expected a callback error');
      expect(nextArg).toBeInstanceOf(Error);
      expect(nextArg.message).toBe('message lookup failed');
    });
  });

  describe('createReferenceThread', () => {
    it('responds with 403 without a public user', async () => {
      const res = deferredResponse();
      controller.createReferenceThread({}, res);
      await res.waitForResponse();
      expect(res.statusCode).toBe(403);
    });

    it('rejects an invalid userTo id', async () => {
      const [user] = await utils.saveUsersWithCachedPasswords(
        utils.generateUsersWithSharedPassword(1, { public: true }),
      );
      const res = deferredResponse();
      controller.createReferenceThread(
        { user, body: { userTo: 'bad-id' } },
        res,
      );
      await res.waitForResponse();
      expect(res.statusCode).toBe(400);
      expect(responseBody(res).message!).toBe('Cannot interpret id.');
    });

    it('rejects references for non-existing threads', async () => {
      const [user] = await utils.saveUsersWithCachedPasswords(
        utils.generateUsersWithSharedPassword(1, { public: true }),
      );
      const res = deferredResponse();
      controller.createReferenceThread(
        {
          user,
          body: { userTo: new mongoose.Types.ObjectId().toString() },
        },
        res,
      );
      await res.waitForResponse();
      expect(res.statusCode).toBe(400);
      expect(responseBody(res).message!).toBe('Thread does not exist.');
    });

    it('rejects references when the user is not in the thread', async () => {
      const [author, other, stranger] =
        await utils.saveUsersWithCachedPasswords(
          utils.generateUsersWithSharedPassword(3, { public: true }),
        );
      const threadModelWithCallbackFindOne = Thread as unknown as {
        findOne(
          query: object,
          fields: string,
        ): {
          exec(): Promise<{
            _id: import('mongoose').Types.ObjectId;
            userFrom: import('mongoose').Types.ObjectId;
            userTo: import('mongoose').Types.ObjectId;
          } | null>;
        };
      };
      stubMethod(threadModelWithCallbackFindOne, 'findOne').mockReturnValue({
        exec: () =>
          Promise.resolve({
            _id: new mongoose.Types.ObjectId(),
            userFrom: new mongoose.Types.ObjectId(author._id.toString()),
            userTo: new mongoose.Types.ObjectId(other._id.toString()),
          }),
      });

      const res = deferredResponse();
      controller.createReferenceThread(
        {
          user: stranger,
          body: {
            userTo: other._id.toString(),
            reference: 'yes',
          },
        },
        res,
      );
      await res.waitForResponse();
      expect(res.statusCode).toBe(403);
      expect(responseBody(res).message!).toBe('Forbidden.');
    });

    it('rejects references when the other person has not messaged you', async () => {
      const [author, other] = await utils.saveUsersWithCachedPasswords(
        utils.generateUsersWithSharedPassword(2, { public: true }),
      );
      const Message = mongoose.model<MessageRecord, MessageModel>('Message');
      const Thread = mongoose.model<ThreadRecord, ThreadModel>('Thread');
      const message = await new Message({
        content: 'Only from author',
        userFrom: author._id,
        userTo: other._id,
      }).save();
      await new Thread({
        userFrom: author._id,
        userTo: other._id,
        message: message._id,
        read: false,
        updated: Date.now(),
      }).save();

      const logged: LogEntry[] = [];
      const res = deferredResponse();
      (await loadControllerWithLog(logged)).createReferenceThread(
        {
          user: author,
          body: { userTo: other._id.toString(), feedback: 'Great guest' },
        },
        res,
      );
      await res.waitForResponse();
      expect(res.statusCode).toBe(403);
      expect(responseBody(res).message!).toBe(
        'Referenced person has not sent messages to you.',
      );
      expect(logged).toEqual([
        {
          level: 'error',
          message: 'Thread reference: Not allowed per message rules. #158472',
          detail: { error: null },
        },
      ]);
    });

    it('rejects references when the message lookup fails', async () => {
      const [author, other] = await utils.saveUsersWithCachedPasswords(
        utils.generateUsersWithSharedPassword(2, { public: true }),
      );
      await createThreadWithMessage(author, other, false);
      const messageModelWithPromiseFindOne = Message as unknown as {
        findOne(query: object): { exec(): Promise<MessageDocument | null> };
      };
      stubMethod(messageModelWithPromiseFindOne, 'findOne').mockReturnValue({
        exec: () => Promise.reject(new Error('message lookup failed')),
      });

      const logged: LogEntry[] = [];
      const res = deferredResponse();
      (await loadControllerWithLog(logged)).createReferenceThread(
        {
          user: author,
          body: { userTo: other._id.toString(), reference: 'yes' },
        },
        res,
      );
      await res.waitForResponse();

      expect(res.statusCode).toBe(403);
      expect(responseBody(res).message!).toBe(
        'Referenced person has not sent messages to you.',
      );
      expect(logged.length).toBe(1);
      expect(logged[0].level).toBe('error');
      expect(logged[0].message).toBe(
        'Thread reference: Not allowed per message rules. #158472',
      );
      const detail = logged[0].detail as { error: Error };
      expect(detail.error.message).toBe('message lookup failed');
    });

    it('rejects references when the referenced user disappears after lookup', async () => {
      const [author, other] = await utils.saveUsersWithCachedPasswords(
        utils.generateUsersWithSharedPassword(2, { public: true }),
      );
      await createThreadWithMessage(author, other, false);
      const userModelWithQuery = User as unknown as {
        findById(id: unknown): {
          select(fields: string): { exec(): Promise<UserDocument | null> };
        };
      };
      stubMethod(userModelWithQuery, 'findById').mockReturnValue({
        select: () => ({ exec: async () => null }),
      });

      const res = deferredResponse();
      controller.createReferenceThread(
        {
          user: author,
          body: { userTo: other._id.toString(), reference: 'yes' },
        },
        res,
      );
      await res.waitForResponse();
      expect(res.statusCode).toBe(400);
      expect(responseBody(res).message!).toBeTypeOf('string');
    });

    it('rejects references from unpublished users without creating anything', async () => {
      const [author, other] = await utils.saveUsersWithCachedPasswords(
        utils.generateUsersWithSharedPassword(2, { public: false }),
      );
      await createThreadWithMessage(author, other, false);

      const res = deferredResponse();
      controller.createReferenceThread(
        {
          user: author,
          body: { userTo: other._id.toString(), reference: 'yes' },
        },
        res,
      );
      await res.waitForResponse();

      expect(res.statusCode).toBe(403);
      expect(responseBody(res).message!).toBe('Forbidden.');
      expect(await ReferenceThread.countDocuments()).toBe(0);
    });

    it('treats a thread query without exec as a missing thread when it resolves empty', async () => {
      const [author, other] = await utils.saveUsersWithCachedPasswords(
        utils.generateUsersWithSharedPassword(2, { public: true }),
      );
      const threadModelWithExecOnly = Thread as unknown as {
        findOne(query: object, fields: string): { exec(): Promise<null> };
      };
      stubMethod(threadModelWithExecOnly, 'findOne').mockReturnValue({
        exec: () => Promise.resolve(null),
      });

      const res = deferredResponse();
      controller.createReferenceThread(
        {
          user: author,
          body: { userTo: other._id.toString(), reference: 'yes' },
        },
        res,
      );
      await res.waitForResponse();

      expect(res.statusCode).toBe(400);
      expect(responseBody(res).message!).toBe('Thread does not exist.');
    });

    it('accepts a message lookup that resolves without a query object', async () => {
      stubMethod(statService, 'stat').mockImplementation((_data, callback) =>
        callback?.(),
      );
      const [author, other] = await utils.saveUsersWithCachedPasswords(
        utils.generateUsersWithSharedPassword(2, { public: true }),
      );
      const { message } = await createThreadWithMessage(author, other, false);
      stubMethod(
        Message as unknown as { findOne(query: object): unknown },
        'findOne',
      ).mockResolvedValue(message);

      const res = deferredResponse();
      controller.createReferenceThread(
        {
          user: author,
          body: { userTo: other._id.toString(), reference: 'yes' },
        },
        res,
      );
      await res.waitForResponse();

      expect(res.statusCode).toBe(200);
      expect(responseBody(res).userTo!.toString()).toBe(other._id.toString());
    });

    it('reports the genders of both people in the thread reference stat', async () => {
      const stat = stubMethod(statService, 'stat').mockImplementation(
        (_data, callback) => callback?.(),
      );
      const [author, other] = await utils.saveUsersWithCachedPasswords(
        utils.generateUsersWithSharedPassword(2, { public: true }),
      );
      author.set('gender', 'female');
      await User.updateOne({ _id: other._id }, { gender: 'male' });
      await createThreadWithMessage(author, other, false);

      const res = deferredResponse();
      controller.createReferenceThread(
        {
          user: author,
          body: { userTo: other._id.toString(), reference: 'no' },
        },
        res,
      );
      await res.waitForResponse();

      expect(stat).toHaveBeenCalledTimes(1);
      expect(stat.mock.calls[0][0]).toEqual({
        namespace: 'threadReference',
        counts: { count: 1 },
        tags: {
          reference: 'no',
          reporterGender: 'female',
          reporteeGender: 'male',
        },
      });
    });

    it('reports unknown genders in the thread reference stat', async () => {
      const stat = stubMethod(statService, 'stat').mockImplementation(
        (_data, callback) => callback?.(),
      );
      const [author, other] = await utils.saveUsersWithCachedPasswords(
        utils.generateUsersWithSharedPassword(2, { public: true }),
      );
      await createThreadWithMessage(author, other, false);

      const res = deferredResponse();
      controller.createReferenceThread(
        {
          user: author,
          body: { userTo: other._id.toString(), reference: 'yes' },
        },
        res,
      );
      await res.waitForResponse();

      expect(stat).toHaveBeenCalledTimes(1);
      expect(stat.mock.calls[0][0]).toEqual({
        namespace: 'threadReference',
        counts: { count: 1 },
        tags: {
          reference: 'yes',
          reporterGender: 'unknown',
          reporteeGender: 'unknown',
        },
      });
    });

    it('creates a reference thread when messaging rules allow it', async () => {
      stubMethod(statService, 'stat').mockImplementation((_data, callback) =>
        callback?.(),
      );
      const [author, other] = await utils.saveUsersWithCachedPasswords(
        utils.generateUsersWithSharedPassword(2, { public: true }),
      );
      await createThreadWithMessage(author, other, false);
      const suppliedId = new mongoose.Types.ObjectId();
      const createdBefore = Date.now();

      const res = deferredResponse();
      controller.createReferenceThread(
        {
          user: author,
          body: {
            userTo: other._id.toString(),
            reference: 'yes',
            _id: suppliedId.toString(),
            created: '2000-01-01',
            userFrom: other.id,
          },
        },
        res,
      );
      await res.waitForResponse();

      expect(responseBody(res).userFrom!.toString()).toBe(
        author._id.toString(),
      );
      expect(responseBody(res).userTo!.toString()).toBe(other._id.toString());
      expect(responseBody(res).reference!).toBe('yes');

      const saved = await ReferenceThread.findOne({
        userFrom: author._id,
        userTo: other._id,
      });
      if (!saved) throw new Error('Expected a saved reference');
      expect(saved.reference).toBe('yes');
      expect(saved._id.equals(suppliedId)).toBe(false);
      if (!saved.created) throw new Error('Expected created timestamp');
      expect(saved.created.getTime() >= createdBefore).toBe(true);
    });
  });
});
