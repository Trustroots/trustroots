import { expect, vi } from 'vitest';
import { services as memberServices } from '../../../../layers/server/member-services.mts';
import type { RemovePendingContacts } from '../../server/controllers/users.block.server.controller.mts';
import importedDependency0 from './../../../core/server/services/error.server.service.mts';
import mongoose from 'mongoose';
import mockModule from './../../../../testutils/server/mock-module.mts';
import * as utils from '../../../../testutils/server/data.server.testutil.mts';
/**
 * Unit tests for the user block controller.
 *
 * The controller is loaded through `mock-module` with a recording logger, so
 * each test checks the response, the stored block list and the log calls.
 */

type Id = import('mongoose').Types.ObjectId | string;
interface BlockRequest {
  user: { _id: Id };
  profile?: { _id: Id; username?: string };
  params?: { username?: string };
}
type Handler = (req: BlockRequest, res: MockResponse) => Promise<unknown>;
interface BlockController {
  getBlockedUsers: (
    lookup: typeof memberServices.findConversationPeers,
    ...args: Parameters<Handler>
  ) => Promise<unknown>;
  blockUser: (
    removePending: RemovePendingContacts,
    ...args: Parameters<Handler>
  ) => Promise<unknown>;
  unblockUser: Handler;
}

const Contact =
  mongoose.model<
    import('../../../contacts/server/models/contacts.server.model.mts').ContactRecord
  >('Contact');

interface MockResponse {
  statusCode: number;
  body: unknown;
  status(code: number): this;
  send(body: unknown): this;
}

const User = mongoose.model<{ blocked: Id[] }>('User');
const message = (text: string) => ({ message: text });
const invalidId = message('Cannot interpret id.');
const notFound = message('Not found.');
const failed = message(
  (
    importedDependency0 as typeof import('../../../core/server/services/error.server.service.mts').default
  ).getErrorMessageByKey('default'),
);

async function call(
  handler: keyof BlockController,
  req: BlockRequest,
  removePending = memberServices.removePendingContacts,
) {
  const logged: unknown[][] = [];
  const controller = (
    await mockModule<{ default: BlockController }>(
      new URL(
        './../../server/controllers/users.block.server.controller.mts',
        import.meta.url,
      ),
      {
        '@trustroots/logger': (...args: unknown[]) => logged.push(args),
      },
    )
  ).default;
  const res: MockResponse = {
    statusCode: 200,
    body: null,
    status(code: number) {
      res.statusCode = code;
      return res;
    },
    send(body: unknown) {
      res.body = body;
      return res;
    },
  };
  if (handler === 'blockUser')
    await controller.blockUser(removePending, req, res);
  else if (handler === 'getBlockedUsers')
    await controller.getBlockedUsers(
      memberServices.findConversationPeers,
      req,
      res,
    );
  else await controller[handler](req, res);
  return { response: [res.statusCode, res.body], logged };
}

const errorLog = (logged: unknown[][]) => {
  expect(logged.at(-1)![0]!).toBe('error');
  expect(logged.at(-1)![1]!).toBeInstanceOf(Error);
  return logged.slice(0, -1);
};

describe('User block controller unit tests', () => {
  afterEach(utils.clearDatabase);
  afterEach(() => {
    vi.restoreAllMocks();
  });

  const missingId = new mongoose.Types.ObjectId();
  const other = { _id: new mongoose.Types.ObjectId(), username: 'someone' };

  it('returns an empty list without querying messages for a legacy null block list', async () => {
    const [viewer] = await utils.saveUsers(utils.generateUsers(1));
    await User.updateOne({ _id: viewer._id }, { blocked: null });
    const distinct = vi.spyOn(mongoose.model('Message'), 'distinct');
    const { response, logged } = await call('getBlockedUsers', {
      user: { _id: viewer._id },
    });
    expect(response).toEqual([200, []]);
    expect(logged).toEqual([]);
    expect(distinct).not.toHaveBeenCalled();
  });

  it('sends the blocked list with only public name fields', async () => {
    const [user, blocked] = await utils.saveUsers(utils.generateUsers(2));
    await User.updateOne({ _id: user._id }, { blocked: [blocked._id] });

    const lookup = vi.spyOn(User, 'findById');
    const { response, logged } = await call('getBlockedUsers', {
      user: { _id: user._id },
    });

    const query = lookup.mock.results[0].value;
    expect(query.projection()).toEqual({ blocked: 1 });
    expect(query.mongooseOptions().populate.blocked.select).toBe(
      'username displayName',
    );
    expect(response[0]!).toBe(200);
    expect(JSON.parse(JSON.stringify(response[1]))).toEqual([
      {
        _id: blocked._id.toString(),
        username: blocked.username,
        displayName: blocked.displayName,
        hasConversation: false,
      },
    ]);
    expect(logged).toEqual([]);
  });

  it('responds with 400 and logs when the blocked list lookup fails', async () => {
    const { response, logged } = await call('getBlockedUsers', {
      user: { _id: missingId },
    });
    expect(response).toEqual([400, failed]);
    expect(errorLog(logged)).toEqual([]);
  });

  it('rejects a missing profile or blocking yourself', async () => {
    for (const [handler, req] of [
      ['blockUser', { user: { _id: missingId } }],
      ['blockUser', { user: { _id: missingId }, profile: { _id: missingId } }],
      ['unblockUser', { user: { _id: missingId }, params: {} }],
    ] as Array<[keyof BlockController, BlockRequest]>) {
      expect(await call(handler, req)).toEqual({
        response: [400, invalidId],
        logged: [],
      });
    }
  });

  it('blocks and unblocks a member', async () => {
    const [user, target] = await utils.saveUsers(utils.generateUsers(2));
    const profile = { _id: target._id, username: target.username };
    const params = { username: 'requested-name' };
    const stored = async () =>
      (await User.findById(user._id))!.blocked.map(String);

    expect(await call('blockUser', { user, profile })).toEqual({
      response: [200, `${target.username} added to block list.`],
      logged: [['info', `${user._id} blocking ${target._id}`]],
    });
    expect(await stored()).toEqual([target._id.toString()]);

    expect(await call('unblockUser', { user, profile, params })).toEqual({
      response: [200, message(`${target.username} removed from block list.`)],
      logged: [['info', `${user._id} unblocking requested-name:${target._id}`]],
    });
    expect(await stored()).toEqual([]);

    // Nothing left to unblock: matched but not modified.
    expect(
      (await call('unblockUser', { user, profile, params })).response,
    ).toEqual([404, notFound]);
  });

  it('cancels pending contacts in both directions', async () => {
    const [user, target] = await utils.saveUsers(utils.generateUsers(2));
    const pending = await Contact.create([
      { userFrom: user._id, userTo: target._id, confirmed: false },
      { userFrom: target._id, userTo: user._id, confirmed: false },
    ]);

    const { response } = await call('blockUser', { user, profile: target });

    expect(response[0]!).toBe(200);
    const remaining = await Contact.find({
      _id: { $in: pending.map(contact => contact._id) },
    });
    expect(remaining.length).toBe(0);
  });

  it('preserves confirmed contacts and unrelated pending requests', async () => {
    const [user, target, other] = await utils.saveUsers(utils.generateUsers(3));
    const confirmed = await Contact.create({
      userFrom: user._id,
      userTo: target._id,
      confirmed: true,
    });
    const unrelated = await Contact.create({
      userFrom: user._id,
      userTo: other._id,
      confirmed: false,
    });

    const { response } = await call('blockUser', { user, profile: target });

    expect(response[0]!).toBe(200);
    expect((await Contact.findById(confirmed._id))!.confirmed).toBe(true);
    expect((await Contact.findById(unrelated._id))!.confirmed).toBe(false);
  });

  it('reports a pending contact cleanup failure after recording the block', async () => {
    const [user, target] = await utils.saveUsers(utils.generateUsers(2));
    const failure = new Error('Pending contact cleanup failed');
    const { response, logged } = await call(
      'blockUser',
      { user, profile: target },
      async () => {
        throw failure;
      },
    );

    expect(response).toEqual([400, failed]);
    expect(logged.at(-1)![1]!).toBe(failure);
    expect((await User.findById(user._id))!.blocked.map(String)).toEqual([
      String(target._id),
    ]);
  });

  it('responds with 404 when the logged in user no longer exists', async () => {
    const params = { username: 'someone' };
    expect(
      (await call('blockUser', { user: { _id: missingId }, profile: other }))
        .response,
    ).toEqual([404, notFound]);
    expect(
      (
        await call('unblockUser', {
          user: { _id: missingId },
          profile: other,
          params,
        })
      ).response,
    ).toEqual([404, notFound]);
  });

  it('responds with 400 and logs when the update throws', async () => {
    const user = { _id: 'not-a-valid-object-id' };
    const params = { username: 'someone' };
    for (const handler of ['blockUser', 'unblockUser'] as const) {
      const { response, logged } = await call(handler, {
        user,
        profile: other,
        params,
      });
      expect(response).toEqual([400, failed]);
      expect(errorLog(logged).length).toBe(1);
    }
  });
});
