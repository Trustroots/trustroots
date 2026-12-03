/**
 * Module dependencies.
 */
import errorService from './../../../core/server/services/error.server.service.mts';
import mongoose, { type Types } from 'mongoose';

interface ThreadRecord {
  _id: Types.ObjectId;
  userFrom: Types.ObjectId;
  userTo: Types.ObjectId;
  updated?: Date;
  read?: boolean;
}

interface ThreadResult {
  _id: Types.ObjectId;
  read?: boolean;
  updated?: Date;
  userToProfile: Array<{
    _id: Types.ObjectId;
    username: string;
    displayName?: string;
    email?: string;
  }>;
  userFromProfile: Array<{
    _id: Types.ObjectId;
    username: string;
    displayName?: string;
  }>;
}

interface ThreadRequest {
  user?: { roles?: string[] };
  userIdFromUsername?: unknown;
  body?: Record<string, unknown>;
}

interface HttpResponse {
  status(code: number): HttpResponse;
  send(body: unknown): unknown;
  json(body: unknown): unknown;
}

const Thread = mongoose.model<ThreadRecord>('Thread');

/*
 * This middleware sends response with an array of found users
 */
/** @esmNamed */
export const getThreads = async (
  req: ThreadRequest,
  res: HttpResponse,
): Promise<unknown> => {
  // See `usernameToUserId` middleware from admin.users.server.controller.js
  // req.userId can get placed in request when `req.body.username` is set.
  const userId = req.userIdFromUsername || req.body?.userId;

  // Check that provided ID is valid
  if (
    (typeof userId !== 'string' &&
      !(userId instanceof mongoose.Types.ObjectId)) ||
    !mongoose.Types.ObjectId.isValid(userId)
  )
    return errorService.sendInvalidId(res);

  try {
    const threads = await Thread.aggregate<ThreadResult>([
      {
        // Latest message in thread is either from, or to user
        $match: {
          $or: [
            {
              userFrom: new mongoose.Types.ObjectId(userId),
            },

            {
              userTo: new mongoose.Types.ObjectId(userId),
            },
          ],
        },
      },
      {
        $lookup: {
          from: 'users',
          localField: 'userTo',
          foreignField: '_id',
          as: 'userToProfile',
        },
      },
      {
        $lookup: {
          from: 'users',
          localField: 'userFrom',
          foreignField: '_id',
          as: 'userFromProfile',
        },
      },
      {
        $lookup: {
          from: 'messages',
          let: { from: '$userFrom', to: '$userTo' },
          pipeline: [
            {
              $match: {
                $expr: {
                  $or: [
                    {
                      $and: [
                        { $eq: ['$userFrom', '$$from'] },
                        { $eq: ['$userTo', '$$to'] },
                      ],
                    },
                    {
                      $and: [
                        { $eq: ['$userFrom', '$$to'] },
                        { $eq: ['$userTo', '$$from'] },
                      ],
                    },
                  ],
                },
              },
            },
            {
              $group: {
                _id: null,
                firstMessage: { $min: '$created' },
                lastMessage: { $max: '$created' },
              },
            },
          ],
          as: 'messageDates',
        },
      },
      {
        $lookup: {
          from: 'referencethreads',
          localField: '_id',
          foreignField: 'thread',
          as: 'votes',
        },
      },
      {
        $project: {
          _id: 1,
          userFrom: 1,
          userTo: 1,
          read: 1,
          updated: 1,
          firstMessage: {
            $ifNull: [
              { $arrayElemAt: ['$messageDates.firstMessage', 0] },
              null,
            ],
          },
          lastMessage: {
            $ifNull: [{ $arrayElemAt: ['$messageDates.lastMessage', 0] }, null],
          },
          'votes._id': 1,
          'votes.userFrom': 1,
          'votes.userTo': 1,
          'votes.reference': 1,
          'votes.created': 1,
          'userToProfile._id': 1,
          'userToProfile.username': 1,
          'userToProfile.displayName': 1,
          ...(req.user?.roles?.includes('admin')
            ? { 'userToProfile.email': 1 }
            : {}),
          'userFromProfile._id': 1,
          'userFromProfile.username': 1,
          'userFromProfile.displayName': 1,
        },
      },
      {
        $sort: {
          updated: -1,
        },
      },
    ]).exec();
    return res.json(threads);
  } catch (err) {
    return errorService.sendBadRequest(res, err);
  }
};
export default {
  getThreads,
};
