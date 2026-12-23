import errorService from './../../../core/server/services/error.server.service.mts';
import mongoose, { type Types } from 'mongoose';
import log from '@trustroots/logger';
import type {
  UserServerDocument,
  UserServerModel,
  UserServerRecord,
} from '../models/user.server.types.mts';

export type FindConversationPeers = (
  viewer: Types.ObjectId,
  peers: Types.ObjectId[],
) => Promise<Set<string>>;
type BlockedPeer = Pick<UserServerDocument, '_id' | 'displayName' | 'username'>;

export type RemovePendingContacts = (
  first: Types.ObjectId,
  second: Types.ObjectId,
) => Promise<void>;

interface BlockRequest {
  user: UserServerDocument;
  profile?: Pick<UserServerDocument, '_id' | 'username'>;
  params?: { username: string };
}

interface BlockResponse {
  send(body: unknown): unknown;
  status(code: number): BlockResponse;
}

interface BlockController {
  getBlockedUsers(
    findConversationPeers: FindConversationPeers,
    req: BlockRequest,
    res: BlockResponse,
  ): Promise<unknown>;
  blockUser(
    removePendingContacts: RemovePendingContacts,
    req: BlockRequest,
    res: BlockResponse,
  ): Promise<unknown>;
  unblockUser(req: BlockRequest, res: BlockResponse): Promise<unknown>;
}

const service = {} as BlockController;

/**
 * Module dependencies.
 */

const User = mongoose.model<UserServerRecord, UserServerModel>('User');

function logCaughtError(error: unknown): void {
  Reflect.apply(log, undefined, ['error', error]);
}

/**
 * Get the list of blocked users by the logged in user
 */
service.getBlockedUsers = async function (findConversationPeers, req, res) {
  try {
    const user = await User.findById(req.user._id)
      .select('blocked')
      .populate<{ blocked: BlockedPeer[] }>({
        path: 'blocked',
        select: 'username displayName',
      });
    const peers = user!.blocked ?? [];
    const visible = await findConversationPeers(
      req.user._id,
      peers.map(peer => peer._id),
    );
    res.send(
      peers.map(({ _id, username, displayName }) => ({
        _id,
        username,
        displayName,
        hasConversation: visible.has(String(_id)),
      })),
    );
  } catch (err) {
    logCaughtError(err);
    return errorService.sendBadRequest(res, err);
  }
};

/**
 * Add a new userId to the blocked list
 */
service.blockUser = async function (removePendingContacts, req, res) {
  /*
   * req.profile was instantiated by a prev middleware
   */
  if (!req.profile || req.profile._id.equals(req.user._id)) {
    return errorService.sendInvalidId(res);
  }
  const idToBeBlocked: Types.ObjectId = req.profile._id;
  log('info', `${req.user._id} blocking ${idToBeBlocked}`);
  try {
    // get logged user and update
    const loggedUser = await User.updateOne(
      {
        _id: req.user._id,
      },
      {
        $addToSet: {
          blocked: idToBeBlocked,
        },
      },
    );

    // No documents were updated
    if (!loggedUser.matchedCount) {
      return errorService.sendNotFound(res);
    }
    await removePendingContacts(req.user._id, idToBeBlocked);
    res.send(`${req.profile.username} added to block list.`);
  } catch (err) {
    logCaughtError(err);
    return errorService.sendBadRequest(res, err);
  }
};

/**
 * Remove a user from the blocked list
 */
service.unblockUser = async function (req, res) {
  /*
   * req.profile was instantiated by a prev middleware
   */
  if (!req.profile) {
    return errorService.sendInvalidId(res);
  }
  const idToBeUnBlocked = req.profile._id;
  log(
    'info',
    `${req.user._id} unblocking ${req.params!.username}:${idToBeUnBlocked}`,
  );
  try {
    // get logged user and update
    const result = await User.updateOne(
      {
        _id: req.user._id,
      },
      {
        $pullAll: {
          blocked: [idToBeUnBlocked],
        },
      },
    );

    // No documents were updated
    if (!result.matchedCount || !result.modifiedCount) {
      return errorService.sendNotFound(res);
    }
    res.send({
      message: `${req.profile.username} removed from block list.`,
    });
  } catch (err) {
    logCaughtError(err);
    return errorService.sendBadRequest(res, err);
  }
};
export default service;
/** @esmNamed */
export const blockUser = service.blockUser;
/** @esmNamed */
export const getBlockedUsers = service.getBlockedUsers;
/** @esmNamed */
export const unblockUser = service.unblockUser;
