import { expect, vi } from 'vitest';
import { stubMethod } from '../../../../testutils/server/mocks.mts';
import type {
  ContactModel,
  ContactRecord,
  ExperienceModel,
  ExperienceRecord,
} from '../../../../testutils/server/model-contracts.mts';
/**
 * Unit tests for experiences controller branches not covered by route tests.
 */
import mongoose, { type Types } from 'mongoose';

import './../../../contacts/server/models/contacts.server.model.mts';
import './../../server/models/experiences.server.model.mts';
import experiencesController from './../../server/controllers/experiences.server.controller.mts';
import * as utils from '../../../../testutils/server/data.server.testutil.mts';

const Experience = mongoose.model<ExperienceRecord, ExperienceModel>(
  'Experience',
);
const Contact = mongoose.model<ContactRecord, ContactModel>('Contact');

interface DeferredResponse<Body> {
  statusCode: number;
  body: Body;
  status(code: number): this;
  send(body: unknown): this;
  json(body: unknown): this;
  waitForResponse(): Promise<this>;
}

function deferredResponse<Body = null>(): DeferredResponse<Body> {
  let resolveResponse: (response: DeferredResponse<Body>) => void = () => {};
  const promise = new Promise<DeferredResponse<Body>>(resolve => {
    resolveResponse = resolve;
  });
  const res: DeferredResponse<Body> = {
    statusCode: 200,
    body: null as Body,
    status(code: number) {
      res.statusCode = code;
      return res;
    },
    send(body: unknown) {
      res.body = body as Body;
      resolveResponse(res);
      return res;
    },
    json(body: unknown) {
      res.body = body as Body;
      resolveResponse(res);
      return res;
    },
    waitForResponse() {
      return promise;
    },
  };
  return res;
}

describe('Experiences controller unit tests', () => {
  it('passes reply recipient lookup failures to the error handler', async () => {
    const error = new Error('lookup failed');
    stubMethod(mongoose.model('User'), 'findOne').mockThrow(error);
    const next = vi.fn();
    await experiencesController.readReplyRecipient(
      {
        user: { _id: new mongoose.Types.ObjectId() },
        body: {},
        query: {},
        params: { recipientUsername: 'example-member' },
      },
      deferredResponse(),
      next,
    );
    expect(next).toHaveBeenCalledExactlyOnceWith(error);
  });
  afterEach(() => {
    vi.restoreAllMocks();
    return utils.clearDatabase();
  });

  describe('create validation', () => {
    it('rejects missing interactions without unexpected interaction fields', async () => {
      const [viewer, target] = await utils.saveUsersWithCachedPasswords(
        utils.generateUsersWithSharedPassword(2, { public: true }),
      );
      const res = deferredResponse<{
        details: { interactions: { any: string }; fields?: unknown };
      }>();

      await experiencesController.create(
        {
          user: viewer,
          body: {
            userTo: target._id.toString(),
            recommend: 'yes',
          },
          query: {},
          params: {},
        },
        res,
        () => {},
      );

      expect(res.statusCode).toBe(400);
      expect(res.body.details.interactions.any).toBe('missing');
      expect(res.body.details).not.toHaveProperty('fields');
    });
  });

  describe('getCount', () => {
    it('returns the experience count for another user', async () => {
      const [viewer, target] = await utils.saveUsersWithCachedPasswords(
        utils.generateUsersWithSharedPassword(2, { public: true }),
      );
      await new Experience({
        userFrom: viewer._id,
        userTo: target._id,
        public: true,
        recommend: 'yes',
        interactions: { met: true },
      }).save();

      const res = deferredResponse<{ count: number }>();
      experiencesController.getCount(
        {
          user: viewer,
          body: {},
          query: { userTo: target._id.toString() },
          params: {},
        },
        res,
        () => {},
      );
      await res.waitForResponse();

      expect(res.statusCode).toBe(200);
      expect(res.body.count).toBe(1);
      expect(res.body).not.toHaveProperty('hasPending');
    });

    it('includes pending experiences for the authenticated user', async () => {
      const [user, author] = await utils.saveUsersWithCachedPasswords(
        utils.generateUsersWithSharedPassword(2, { public: true }),
      );
      await new Experience({
        userFrom: author._id,
        userTo: user._id,
        public: false,
        recommend: 'yes',
        interactions: { met: true },
      }).save();

      const res = deferredResponse<{ count: number; hasPending: boolean }>();
      experiencesController.getCount(
        { user, body: {}, query: { userTo: user._id.toString() }, params: {} },
        res,
        () => {},
      );
      await res.waitForResponse();

      expect(res.body.count).toBe(1);
      expect(res.body.hasPending).toBe(true);
    });

    it('rejects a userTo that is not a string, even if it is an id', async () => {
      const [user] = await utils.saveUsersWithCachedPasswords(
        utils.generateUsersWithSharedPassword(1, { public: true }),
      );
      const res = deferredResponse<{ message: string }>();
      experiencesController.getCount(
        {
          user,
          body: {},
          query: { userTo: user._id },
          params: {},
        } as unknown as Parameters<typeof experiencesController.getCount>[0],
        res,
        () => {},
      );
      await res.waitForResponse();

      expect(res.statusCode).toBe(400);
      expect(res.body).toEqual({
        message: 'Missing or invalid `userTo` request param',
      });
    });

    it('passes unexpected errors to next', async () => {
      const [user] = await utils.saveUsersWithCachedPasswords(
        utils.generateUsersWithSharedPassword(1, { public: true }),
      );
      stubMethod(Experience, 'aggregate').mockReturnValue({
        exec: () => {
          throw new Error('count failed');
        },
      } as unknown as ReturnType<typeof Experience.aggregate>);

      const nextArg = await new Promise<Error>((resolve, reject) => {
        experiencesController.getCount(
          {
            user,
            body: {},
            query: { userTo: user._id.toString() },
            params: {},
          },
          deferredResponse(),
          (err: unknown) => {
            if (err instanceof Error) resolve(err);
            else reject(new Error('Expected an Error from next'));
          },
        );
      });

      expect(nextArg).toBeInstanceOf(Error);
      expect(nextArg.message).toBe('count failed');
    });
  });

  describe('getSuggestion', () => {
    it('treats a missing blocked list as empty', async () => {
      const selfId = new mongoose.Types.ObjectId();
      stubMethod(Experience, 'distinct').mockReturnValue({
        exec: () => Promise.resolve([]),
      } as unknown as ReturnType<typeof Experience.distinct>);
      const aggregate = stubMethod(Contact, 'aggregate').mockReturnValue({
        exec: () => Promise.resolve([]),
      } as unknown as ReturnType<typeof Contact.aggregate>);
      const res = deferredResponse();

      await experiencesController.getSuggestion(
        { user: { _id: selfId }, body: {}, query: {}, params: {} },
        res,
        () => {},
      );

      expect(res.body === null).toBe(true);
      expect(
        (
          aggregate.mock.calls[0][0][2] as {
            $match: { userId: { $nin: Types.ObjectId[] } };
          }
        ).$match.userId.$nin,
      ).toEqual([selfId]);
    });

    it('passes database errors to next', async () => {
      const [user] = await utils.saveUsersWithCachedPasswords(
        utils.generateUsersWithSharedPassword(1, { public: true }),
      );
      const error = new Error('suggestion failed');
      stubMethod(Experience, 'distinct').mockReturnValue({
        exec: () => Promise.reject(error),
      } as unknown as ReturnType<typeof Experience.distinct>);

      const nextArg = await new Promise<Error>((resolve, reject) => {
        experiencesController.getSuggestion(
          { user, body: {}, query: {}, params: {} },
          deferredResponse(),
          (err: unknown) => {
            if (err instanceof Error) resolve(err);
            else reject(new Error('Expected an Error from next'));
          },
        );
      });

      expect(nextArg).toBe(error);
    });
  });
});
