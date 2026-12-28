import {
  isValidObjectId,
  type ObjectIdInput,
} from '../../../core/server/services/object-id.server.service.mts';
import { sub } from 'date-fns';
import mongoose, { type HydratedDocument, type Types } from 'mongoose';
import config from '../../../../config/config.mts';
import log from '@trustroots/logger';
import messageToStatsService from '../services/message-to-stats.server.service.mts';
import messageStatService from '../services/message-stat.server.service.mts';
import { queueMessagePush } from '../jobs/message-push.server.job.mts';
import messageThrottleAlertService from '../services/message-throttle-alert.server.service.mts';
import errorService from '../../../core/server/services/error.server.service.mts';
import textService from '../../../core/server/services/text.server.service.mts';
import {
  formatMessage,
  messageExcerpt,
  messagePlainText,
  sanitiseMessageHtml,
} from '../../../core/server/services/message-format.server.service.mts';
import userRolesService from '../../../core/server/services/user-roles.server.service.mts';
import statService from '../../../stats/server/services/stats.server.service.mts';
import paginationService from '../../../core/server/services/pagination.server.service.mts';
import userMiniService, {
  visibleMeetingMemberIds,
  hasMessagingBlock,
  membersBlockingViewer,
} from '../../../users/server/services/user-mini.server.service.mts';
import {
  setMetInRealLife,
  effectiveMetInRealLife,
} from '../services/met-in-real-life.server.service.mts';
import type {
  MessageMember,
  MessagePayload,
  MessageThreadSummary,
  HostingDetails,
  MessageHostingContext,
  MessageConversationPage,
} from '../../shared/messages.js';
import { hostingDeclinePattern } from '../../shared/messages.ts';
import { parseHostingDetails } from '../services/hosting-details.server.service.mts';
import type { MessageRecord } from '../models/message.server.model.mts';
import type { ThreadRecord } from '../models/thread.server.model.mts';
import type { OfferServerRecord } from '../../../offers/server/models/offer.server.types.mts';
import {
  prepareMarkReadSelector,
  prepareMarkReadResponse,
  prepareMessageForClient,
  prepareNewMessageFields,
  preparePreviewMessageResponse,
  prepareThreadSummary,
  prepareUnreadMessageCount,
} from '../services/messages-payload.server.service.mts';

interface MessageUser extends MessageMember<Types.ObjectId> {
  id: string;
  roles: string[];
  blocked?: Types.ObjectId[];
  public?: boolean;
  email?: string;
  displayName?: string;
  username?: string;
  description?: string;
}

interface PopulatedMessageUser extends MessageMember<Types.ObjectId> {
  email?: string;
  roles?: string[];
}

type MessageEndpointRecord = Omit<MessageRecord, 'userFrom' | 'userTo'> & {
  _id: Types.ObjectId;
  content: string;
  created: Date;
  read: boolean;
  userFrom: Types.ObjectId;
  userTo: Types.ObjectId;
  shadowHidden?: boolean;
};

type ThreadEndpointRecord = Omit<
  ThreadRecord,
  'userFrom' | 'userTo' | 'message' | 'updated' | 'read'
> & {
  _id: Types.ObjectId;
  updated: Date;
  read: boolean;
  userFrom: Types.ObjectId | PopulatedMessageUser | null;
  userTo: Types.ObjectId | PopulatedMessageUser | null;
  message?: Types.ObjectId | Pick<MessageEndpointRecord, 'content'> | null;
};
type MessageEndpointDocument = HydratedDocument<MessageEndpointRecord> & {
  toObject(): MessageEndpointRecord;
};
type PopulatedMessageEndpointDocument = HydratedDocument<
  Omit<MessageEndpointRecord, 'userFrom' | 'userTo'> & {
    userFrom: PopulatedMessageUser;
    userTo: PopulatedMessageUser;
  }
>;
type ThreadEndpointDocument = HydratedDocument<ThreadEndpointRecord> & {
  toObject(): ThreadEndpointRecord;
};
interface QueryResult<Result> extends PromiseLike<Result> {
  sort(sort: Record<string, 1 | -1>): this;
  select(fields: string): this;
  exec(): Promise<Result>;
}
interface PageResult<Document> {
  docs: Document[] | null;
  pages: number;
}
interface MessageEndpointModel {
  new (
    record?: Omit<Partial<MessageEndpointRecord>, 'userTo'> & {
      userTo?: ObjectIdInput;
    },
  ): MessageEndpointDocument;
  findOne(query: object): QueryResult<MessageEndpointDocument | null>;
  distinct(field: string, query: object): Promise<Types.ObjectId[]>;
  exists(query: object): Promise<{ _id: Types.ObjectId } | null>;
  find(query: object): QueryResult<MessageEndpointDocument[]>;
  paginate(
    query: object,
    options: Record<string, unknown>,
    callback: (
      error: Error | null,
      result: PageResult<PopulatedMessageEndpointDocument>,
    ) => void,
  ): void;
  updateMany(query: object, update: object): Promise<unknown>;
  exists(query: object): Promise<unknown>;
}
interface ThreadEndpointModel {
  new (record?: Partial<ThreadEndpointRecord>): ThreadEndpointDocument;
  paginate(
    query: object,
    options: Record<string, unknown>,
    callback: (
      error: Error | null,
      result: PageResult<ThreadEndpointDocument>,
    ) => void,
  ): void;
  findById(
    id: ObjectIdInput,
    projection: string,
  ): QueryResult<ThreadEndpointDocument | null>;
  findOne(query: object): QueryResult<ThreadEndpointDocument | null>;
  updateOne(query: object, update: object, options: object): Promise<unknown>;
  updateMany(query: object, update: object): Promise<unknown>;
  countDocuments(query: object): Promise<number>;
}
interface UserEndpointModel {
  findOne(query: object): QueryResult<HydratedDocument<MessageUser> | null>;
  findById(
    id: Types.ObjectId,
    projection: string,
  ): QueryResult<HydratedDocument<MessageUser> | null>;
  find(query: object): QueryResult<HydratedDocument<PopulatedMessageUser>[]>;
}

interface ControllerRequest {
  // The authentication middleware adds this untyped field in Express; handlers
  // narrow it after their existing unauthenticated-request guard.
  user?: object;
  body?: Record<string, unknown>;
  query?: Record<string, unknown>;
  headers?: Record<string, string | string[] | undefined>;
  ip?: string;
  messages?: object[];
  hostingStatus?: Pick<
    MessageConversationPage,
    | 'hasUnansweredHostingMessage'
    | 'hostingRequest'
    | 'readOnly'
    | 'profileMinimumLength'
  >;
  method?: string;
  params?: Record<string, string | string[] | undefined>;
}

function authenticatedUser(req: ControllerRequest): MessageUser | undefined {
  return req.user as MessageUser | undefined;
}

interface ErrorResponse {
  message: string | boolean;
  error?: unknown;
  limit?: number;
}

type MessageResponseBody =
  | ErrorResponse
  | MessagePayload<
      Types.ObjectId | string,
      Date | string,
      PopulatedMessageUser | null
    >
  | MessageThreadSummary<Types.ObjectId | string, Date | string>
  | MessageThreadSummary<Types.ObjectId | string, Date | string>[]
  | ClientThreadSummary[]
  | MessagePayload<
      Types.ObjectId | string,
      Date | string,
      MessageMember<Types.ObjectId | string> | null
    >
  | MessagePayload<
      Types.ObjectId | string,
      Date | string,
      PopulatedMessageUser | null
    >[]
  | {
      messages:
        | Partial<Record<string, Array<Pick<MessageEndpointRecord, 'content'>>>>
        | Array<Pick<MessageEndpointRecord, 'content'>>;
      users: PopulatedMessageUser[];
    }
  | { unread: number }
  | { content: string }
  | { metInRealLife: boolean }
  | MessageHostingContext
  | MessageConversationPage<ReturnType<typeof prepareMessageResponse>>
  | ReturnType<typeof prepareMarkReadResponse>;
type ClientThreadSummary = MessageThreadSummary<
  Types.ObjectId | string,
  Date | string
>;
type PaginatedResponse = ControllerResponse & {
  locals: { paginate: { href(params: Record<string, unknown>): string } };
  links(links: Record<string, string>): unknown;
};

interface ControllerResponse {
  status(code: number): this;
  send(body: MessageResponseBody): this | void;
  json(body: MessageResponseBody): this | void;
  links?(links?: { next?: string }): this | void;
}

type ControllerNext = (error?: unknown) => void;

interface MessagesController {
  inbox(req: ControllerRequest, res: ControllerResponse): unknown;
  send(req: ControllerRequest, res: ControllerResponse): Promise<unknown>;
  thread(req: ControllerRequest, res: ControllerResponse): unknown;
  threadByUser(
    req: ControllerRequest,
    res: ControllerResponse,
    next: ControllerNext,
    userId?: string,
    markThreadRead?: boolean,
  ): unknown;
  markRead(req: ControllerRequest, res: ControllerResponse): unknown;
  messagesCount(req: ControllerRequest, res: ControllerResponse): unknown;
  sync(req: ControllerRequest, res: ControllerResponse): unknown;
  preview(req: ControllerRequest, res: ControllerResponse): unknown;
  metInRealLife(
    req: ControllerRequest,
    res: ControllerResponse,
  ): Promise<unknown>;
  hostingContext(
    req: ControllerRequest,
    res: ControllerResponse,
  ): Promise<unknown>;
  sanitizeMessages<Message extends { content: string }>(
    messages?: Message[] | null,
  ): Message[];
}

const service = {} as MessagesController;

/**
 * Module dependencies.
 */
// Mongoose 6 callback APIs are retained at these local model boundaries.
const Message = mongoose.model<MessageEndpointRecord>(
  'Message',
) as unknown as MessageEndpointModel;
const Thread = mongoose.model<ThreadEndpointRecord>(
  'Thread',
) as unknown as ThreadEndpointModel;
const User = mongoose.model<MessageUser>(
  'User',
) as unknown as UserEndpointModel;
const Offer = mongoose.model<OfferServerRecord>('Offer');
function historyIdentity<Id>(member: MessageMember<Id>) {
  const { _id, username, displayName } = member;
  return { _id, username, displayName };
}

function blockedUserIds(user: MessageUser): string[] {
  return (user.blocked || []).map(blockedUser => blockedUser.toString());
}
function excludeBlockedUsers(
  query: Record<string, unknown>,
  user: MessageUser,
): Record<string, unknown> {
  const blocked = blockedUserIds(user);
  // Stryker disable next-line ConditionalExpression,BlockStatement: wrapping the query with an empty $nin list matches exactly the same documents, so skipping this shortcut changes only the shape of the query
  if (blocked.length === 0) {
    return query;
  }
  return {
    $and: [
      query,
      {
        userFrom: {
          $nin: blocked,
        },
        userTo: {
          $nin: blocked,
        },
      },
    ],
  };
}

// Allowed fields of message object to be set over API
const messageFields = [
  '_id',
  'content',
  'created',
  'read',
  'userFrom',
  'userTo',
  'hostingDetails',
  'hostingDescriptionAcknowledged',
].join(' ');

// Allowed fields of thread object to be set over API
const threadFields = [
  '_id',
  'message',
  'read',
  'updated',
  'userFrom',
  'userTo',
].join(' ');

/**
 * Sanitize message content field
 * @param {Array} messages - list of messages to go trough
 * @returns {Array}
 */
function sanitizeMessages<Message extends { content: string }>(
  messages?: Message[] | null,
): Message[] {
  if (!messages || !messages.length) {
    return [];
  }
  const messagesCleaned: Message[] = [];

  // Sanitize each outgoing message's contents
  messages.forEach(function (message) {
    message.content = sanitiseMessageHtml(message.content);
    messagesCleaned.push(message);
  });
  return messagesCleaned;
}
service.sanitizeMessages = sanitizeMessages;

// Backfill deleted IDs lost during population, then restrict each hidden
// peer to the identity required for history and reporting.
function prepareInboxParticipants(
  threads: ClientThreadSummary[],
  viewerId: Types.ObjectId,
  callback: (error?: Error | null, result?: ClientThreadSummary[]) => void,
): void {
  async function fill(): Promise<ClientThreadSummary[]> {
    for (const thread of threads) {
      if (thread.userTo && thread.userFrom) continue;
      const field = !thread.userTo ? 'userTo' : 'userFrom';
      try {
        const stored = await Thread.findById(thread._id, field);
        // Stryker disable next-line ConditionalExpression: when no thread is stored, reading the field below throws and the catch leaves the summary unchanged, exactly like skipping the assignment
        if (stored) thread[field] = { _id: stored[field] as Types.ObjectId };
      } catch {
        // A failed lookup leaves this summary unchanged, as before.
      }
    }
    const participants = threads.map(thread => {
      const field =
        String(thread.userFrom?._id) === String(viewerId)
          ? ('userTo' as const)
          : ('userFrom' as const);
      return { thread, field, peer: thread[field] };
    });
    const blocked = await membersBlockingViewer(
      viewerId,
      participants.flatMap(({ peer }) => (peer ? [String(peer._id)] : [])),
    );
    for (const { thread, field, peer } of participants) {
      if (peer && blocked.has(String(peer._id))) {
        thread[field] = historyIdentity(peer);
        thread.readOnly = true;
      }
    }
    return threads;
  }
  fill().then(result => callback(null, result), callback);
}

/**
 * Sanitize threads
 *
 * @param {Array} threads - list of threads to go trough
 * @param {ObjectId} authenticatedUserId - ID of currently authenticated user
 * @returns {Array}
 */
function sanitizeThreads(
  threads: ThreadEndpointDocument[] | null | undefined,
  authenticatedUserId: Types.ObjectId,
  callback: (error?: Error | null, result?: ClientThreadSummary[]) => void,
): void {
  if (!threads || !threads.length) {
    return callback(null, []);
  }
  const summaries = threads.map(thread => {
    // Threads need just excerpt
    const plainThread = thread.toObject();

    // Clean message content from html + clean all whitespace + shorten
    let excerpt;
    if (plainThread.message) {
      const messageContent = (
        plainThread.message as Pick<MessageEndpointRecord, 'content'>
      ).content;
      excerpt = messageContent ? messageExcerpt(messageContent) : '…';
    } else {
      // Ensure this works even if messages couldn't be found for some reason
      excerpt = '…';
    }
    // If latest message in the thread was from current user, show
    // it as read - sender obviously read his/her own message
    if (
      plainThread.userFrom &&
      plainThread.userFrom._id &&
      plainThread.userFrom._id.toString() === authenticatedUserId.toString()
    ) {
      plainThread.read = true;
    }
    return prepareThreadSummary(plainThread, excerpt);
  });
  callback(null, summaries);
}

/**
 * List of threads aka inbox
 */
service.inbox = function (req, res) {
  // No user
  const user = authenticatedUser(req);
  if (!user) {
    return errorService.sendForbidden(res);
  }
  const query = req.query!;
  Thread.paginate(
    excludeBlockedUsers(
      query.filter === 'unread'
        ? {
            read: false,
            userTo: user._id,
          }
        : {
            // Returns only threads where currently authenticated user is participating member
            $or: [
              {
                userFrom: user,
              },
              {
                userTo: user,
              },
            ],
          },
      user,
    ),
    {
      page: query.page || 1,
      limit: query.limit || 20,
      sort: '-updated',
      select: threadFields,
      populate: [
        {
          path: 'message',
          // Stryker disable next-line StringLiteral: an empty selection populates the whole message, and only its content is read for the excerpt
          select: 'content',
        },
        userMiniService.miniUserPopulate('userFrom userTo'),
      ],
    },
    function (err, data) {
      if (err) {
        return errorService.sendBadRequest(res, err);
      } else {
        // Pass pagination data to construct link header
        paginationService.setLinkHeader(
          { query },
          res as PaginatedResponse,
          data.pages,
        );

        // Sanitize and return threads
        sanitizeThreads(data.docs, user._id, function (err, threads) {
          // If user is deleted, the object from `User` collection is gone.
          // `Thread.paginate()` attempts to populate it but failing to do so,
          // leaves `userFrom` or `userTo` as `null` instead of just keeping
          // the original document `_id` which would still be useful at the frontend.
          // Until we refactor our code not to use `mongoose-paginate`, this helper
          // will backfill the IDs. Cumbersome and not optimal, but there are not that
          // many deleted profiles that this would be a significant issue.
          prepareInboxParticipants(threads!, user._id, function (err, threads) {
            if (err) return errorService.sendBadRequest(res, err);
            res.json(threads!);
          });
        });
      }
    },
  );
};

/**
 * Count the sender's distinct recipients in the throttle window.
 *
 * @param  {String} userId Message sender user ID
 * @return The window and its distinct recipient count.
 */
async function recentRecipients(userId: Types.ObjectId) {
  const { duration } = config.limits.messagesToIndividualsThrottle;
  const windowEnd = new Date();
  const windowStart = sub(windowEnd, duration);

  // Count how many persons this user has already written within the limit
  const writtenTo = await Message.distinct('userTo', {
    created: {
      $gte: windowStart,
      $lte: windowEnd,
    },
    userFrom: userId,
  });
  return {
    recipientCount: writtenTo.length,
    window: { windowStart, windowEnd },
  };
}

async function hostingContextFor(
  user: MessageUser,
  userTo: string,
): Promise<MessageHostingContext> {
  // Ordinary replies do not change who requested the stay.
  const latestRequest = await Message.findOne(
    excludeBlockedUsers(
      {
        hostingDetails: { $exists: true },
        $or: [
          { userFrom: user._id, userTo },
          { userFrom: userTo, userTo: user._id, shadowHidden: { $ne: true } },
        ],
      },
      user,
    ),
  )
    .sort({ created: -1, _id: -1 })
    .select('userFrom')
    .exec();
  if (latestRequest && !latestRequest.userFrom.equals(user._id)) {
    return { description: '', acknowledgementRequired: false };
  }

  const offer = await Offer.findOne({
    user: new mongoose.Types.ObjectId(userTo),
    type: 'host',
    status: { $ne: 'no' },
    $or: [
      { validUntil: { $gte: new Date() } },
      { validUntil: { $exists: false } },
    ],
  })
    .sort({ requireHostingDescriptionAcknowledgement: -1 })
    .select('description requireHostingDescriptionAcknowledgement')
    .exec();
  const description = textService.displayDescription(
    offer?.description || '',
    user.roles.includes('shadowban') && !user.roles.includes('admin'),
  );
  const acknowledgementRequired = Boolean(
    offer?.requireHostingDescriptionAcknowledgement && !latestRequest,
  );
  return { description, acknowledgementRequired };
}

/** Read hosting guidance independently of the paginated message history. */
service.hostingContext = async function (req, res) {
  const user = authenticatedUser(req);
  if (!user) return errorService.sendForbidden(res);
  const userTo = req.query?.userTo;
  if (typeof userTo !== 'string' || !isValidObjectId(userTo)) {
    return errorService.sendInvalidId(res);
  }
  try {
    const receiver = await User.findOne({
      _id: new mongoose.Types.ObjectId(userTo),
      ...(user.roles.includes('admin')
        ? {}
        : {
            public: true,
            roles: { $nin: ['suspended', 'shadowban'] },
          }),
    }).exec();
    if (!receiver || (await hasMessagingBlock(user._id, userTo)))
      return errorService.sendNotFound(res);
    return res.json(await hostingContextFor(user, userTo));
  } catch (error) {
    return errorService.sendBadRequest(res, error);
  }
};

/**
 * Send a message
 */
service.send = async function (req, res) {
  // No user
  const user = authenticatedUser(req);
  if (!user) {
    return errorService.sendForbidden(res);
  }
  const body = req.body!;
  const senderIsRestricted = userRolesService.hasRestrictedMessagingRole(user);

  // No receiver
  if (!body.userTo) {
    return res.status(400).send({
      message: 'Missing `userTo` field.',
    });
  }

  // Not a valid ObjectId
  if (!isValidObjectId(body.userTo)) {
    return errorService.sendInvalidId(res);
  }

  // Don't allow sending messages to myself
  if (user._id.equals(body.userTo as Parameters<typeof user._id.equals>[0])) {
    return res.status(403).send({
      message: 'Recepient cannot be currently authenticated user.',
    });
  }

  // No content or test if content is actually empty (when html is stripped out)
  const content =
    typeof body.content === 'string' ? formatMessage(body.content) : '';
  if (!content) {
    return res.status(400).send({
      message: 'Please write a message.',
    });
  }

  let hostingDetails: HostingDetails | undefined;
  try {
    hostingDetails = parseHostingDetails(body.hostingDetails);
  } catch (error) {
    return res.status(400).send({
      error: 'invalid-hosting-details',
      message: (error as Error).message,
    });
  }

  // Throttle
  const isExemptFromThrottle = user.roles.some(role =>
    ['welcome-team', 'admin'].includes(role),
  );
  const recent = isExemptFromThrottle ? null : await recentRecipients(user._id);
  if (
    recent &&
    recent.recipientCount > config.limits.messagesToIndividualsThrottle.count
  ) {
    // Record thottle hit in stats
    statService.stat(
      {
        namespace: 'message-throttle',
        counts: {
          count: 1,
        },
        tags: {},
      },
      () => {},
    );
    try {
      await messageThrottleAlertService.notify(
        user,
        recent.recipientCount,
        recent.window,
      );
    } catch (error) {
      log('error', 'Failed queuing message throttle notification.', { error });
    }
    return res.status(429).send({
      message: 'You are writing too many messages.',
    });
  }
  try {
    const publicityLimit = user.roles.includes('admin')
      ? {}
      : {
          public: true,
          roles: { $nin: ['suspended', 'shadowban'] },
        };
    let receiver;
    try {
      receiver = await User.findOne({
        _id: String(body.userTo),
        ...publicityLimit,
      }).exec();
    } catch {
      // A failed lookup is treated like a missing member: the check below
      // answers with the same 404.
    }
    if (!receiver)
      return res
        .status(404)
        .send({ message: 'Member you are writing to does not exist.' });
    if (await hasMessagingBlock(user._id, String(body.userTo))) {
      return res.status(409).send({
        error: 'conversation-read-only',
        message:
          'This conversation is read-only. You can still view past messages and report a concern.',
      });
    }
    const existingThread = await findThread(user, String(body.userTo));
    const hostingDescriptionAcknowledged =
      body.hostingDescriptionAcknowledged === true;
    if (hostingDetails && !hostingDescriptionAcknowledged) {
      const context = await hostingContextFor(user, String(body.userTo));
      if (context.acknowledgementRequired) {
        return res.status(400).send({
          error: 'hosting-description-acknowledgement-required',
          message:
            'Please acknowledge this host’s hosting description and requirements before sending your first hosting message.',
        });
      }
    }
    if (!existingThread) {
      // Stryker disable next-line StringLiteral: an empty projection returns the whole user, which still includes the description
      const sender = await User.findById(user._id, 'description').exec();
      const descriptionLength = profileLength(sender?.description);
      if (descriptionLength < config.profileMinimumLength)
        return res.status(400).send({
          error: 'empty-profile',
          limit: config.profileMinimumLength,
          message:
            descriptionLength === 0
              ? 'Please fill out your profile description before you send messages.'
              : 'Please write longer profile description before you send messages.',
        });
    }
    let message = new Message(
      prepareNewMessageFields(
        {
          userTo: body.userTo as string,
          content,
          hostingDetails,
          hostingDescriptionAcknowledged,
        },
        user._id,
      ),
    );
    // Mongoose casts a supplied User document to its ObjectId reference.
    message.userFrom = user as unknown as Types.ObjectId;
    // "Ghost-send" behavior: restricted senders can still see own messages,
    // but they are hidden from recipients.
    message.read = senderIsRestricted;
    message.shadowHidden = senderIsRestricted;

    message = await message.save();
    if (!message.shadowHidden) {
      const thread = new Thread();
      thread.updated = Date.now() as unknown as Date;
      thread.userFrom = message.userFrom;
      thread.userTo = message.userTo;
      thread.message = message as unknown as Types.ObjectId;
      thread.read = false;

      // Convert the Model instance to a simple object using Model's 'toObject' function
      // to prevent weirdness like infinite looping...
      const upsertData = thread.toObject() as Omit<
        ThreadEndpointRecord,
        '_id'
      > & { _id?: Types.ObjectId };

      // Delete the _id property, otherwise Mongo will return a "Mod on _id not allowed" error
      delete upsertData._id;

      // Do the upsert, which works like this: If no Thread document exists with
      // _id = thread.id, then create a new doc using upsertData.
      // Otherwise, update the existing doc with upsertData
      // @link http://stackoverflow.com/a/7855281
      await Thread.updateOne(
        {
          // User id's can be either way around in old thread handle, so we gotta test for both situations
          $or: [
            {
              userTo: String(body.userTo),
              userFrom: String(user._id),
            },
            {
              userTo: String(user._id),
              userFrom: String(body.userTo),
            },
          ],
        },
        upsertData,
        {
          upsert: true,
        },
      );
    }
    if (
      !message.shadowHidden &&
      !userRolesService.hasRestrictedMessagingRole(receiver)
    ) {
      try {
        await queueMessagePush(message._id, receiver._id);
      } catch (error) {
        log('error', 'Could not queue Android message notification.', {
          error,
        });
      }
    }
    messageToStatsService.save(message, () => {});
    if (!message.shadowHidden) {
      messageStatService.updateMessageStat(
        message as MessageRecord & {
          content: string;
          created: Date;
          userFrom: Types.ObjectId;
          userTo: Types.ObjectId;
        },
        () => {},
      );
    }
    const populated = await message.populate([
      userMiniService.miniUserPopulate('userFrom userTo'),
    ]);
    return res.json(prepareMessageResponse(populated.toObject()));
  } catch (err) {
    log(
      'error',
      'Message failed to send. #sa239',
      err as Record<string, unknown>,
    );
    return errorService.sendBadRequest(res, err);
  }
};

function profileLength(description?: string) {
  return description ? textService.plainText(description).length : 0;
}

function findThread(user: MessageUser, peerId: string) {
  return Thread.findOne({
    $or: [
      { userTo: user._id, userFrom: peerId },
      { userTo: peerId, userFrom: user._id },
    ],
  });
}

function prepareMessageResponse<Id, Timestamp, Member>(
  message: MessagePayload<Id, Timestamp, Member>,
) {
  return {
    ...prepareMessageForClient(message),
    plainText: messagePlainText(message.content),
  };
}

/**
 * Thread of messages
 */
service.thread = function (req, res) {
  // Sanitize messages
  const messages = sanitizeMessages(
    req.messages as MessageEndpointRecord[] | undefined,
  );
  const payload = messages.map(prepareMessageResponse);
  return res.json(
    req.hostingStatus ? { messages: payload, ...req.hostingStatus } : payload,
  );
};

// History remains available to both participants. Other relationship actions
// keep the existing exclusion, including hosting and meeting controls.
function historyQuery(user: MessageUser, otherUserId: string | Types.ObjectId) {
  return {
    $or: [
      { userFrom: user._id, userTo: otherUserId },
      { userFrom: otherUserId, userTo: user._id, shadowHidden: { $ne: true } },
    ],
  };
}

function conversationQuery(
  user: MessageUser,
  otherUserId: string | Types.ObjectId,
) {
  return excludeBlockedUsers(historyQuery(user, otherUserId), user);
}

// A decline clears the request. Acceptance and ordinary messages preserve its dates.
async function latestHostingRequest(user: MessageUser, otherUserId: string) {
  const latest = await Message.findOne({
    $and: [
      conversationQuery(user, otherUserId),
      {
        $or: [
          { hostingDetails: { $exists: true } },
          { content: hostingDeclinePattern },
        ],
      },
    ],
  })
    .sort({ created: -1, _id: -1 })
    .select('hostingDetails')
    .exec();
  return latest?.hostingDetails
    ? { departure: latest.hostingDetails.departure }
    : null;
}

async function hasUnansweredHostingMessage(
  user: MessageUser,
  otherUserId: string,
) {
  // Ordinary incoming messages neither answer nor supersede a hosting request.
  const latest = await Message.findOne(
    excludeBlockedUsers(
      {
        $or: [
          { userFrom: user._id, userTo: otherUserId },
          {
            userFrom: otherUserId,
            userTo: user._id,
            shadowHidden: { $ne: true },
            hostingDetails: { $exists: true },
          },
        ],
      },
      user,
    ),
  )
    .sort({ created: -1, _id: -1 })
    .select('userFrom')
    .exec();
  return latest?.userFrom.equals(user._id) === false;
}

/** Read or update the authenticated member's private conversation marker. */
service.metInRealLife = async function (req, res) {
  const user = authenticatedUser(req);
  const otherUserId = req.params?.conversationUserId;
  if (!user) {
    return errorService.sendForbidden(res);
  }
  if (
    typeof otherUserId !== 'string' ||
    !mongoose.Types.ObjectId.isValid(otherUserId)
  ) {
    return errorService.sendInvalidId(res);
  }
  const otherUserObjectId = new mongoose.Types.ObjectId(otherUserId);

  const hasConversation = await Message.exists(
    conversationQuery(user, otherUserObjectId),
  );
  if (
    !hasConversation ||
    !(await visibleMeetingMemberIds(user, [otherUserObjectId])).has(
      String(otherUserObjectId),
    )
  ) {
    return res.status(404).send({ message: 'Conversation not found.' });
  }

  if (req.method === 'PUT') {
    const value = req.body?.metInRealLife;
    if (typeof value !== 'boolean') {
      return res
        .status(400)
        .send({ message: 'metInRealLife must be a boolean.' });
    }
    await setMetInRealLife(user._id, otherUserObjectId, value);
  }

  return res.json(await effectiveMetInRealLife(user._id, otherUserObjectId));
};

/**
 * Thread middleware
 */
service.threadByUser = async function (
  req,
  res,
  next,
  userId,
  markThreadRead = false,
) {
  const user = authenticatedUser(req);
  if (!user) {
    return errorService.sendForbidden(res);
  }

  // Some web inbox links contain only a username. Resolve it solely for
  // this participant's blocked history, never as a public profile lookup.
  if (!userId) return errorService.sendInvalidId(res);
  const byUsername = userId.startsWith('@');
  let readOnly: boolean;
  try {
    if (byUsername) {
      const peer = await User.findOne({
        username: userId.slice(1),
      })
        .select('_id')
        .exec();
      if (!peer) return errorService.sendNotFound(res);
      userId = String(peer._id);
    }
    if (!mongoose.Types.ObjectId.isValid(userId)) {
      return errorService.sendInvalidId(res);
    }
    readOnly = await hasMessagingBlock(user._id, userId);
    if (byUsername && !readOnly) return errorService.sendNotFound(res);
  } catch (error) {
    return errorService.sendBadRequest(res, error);
  }
  const peerId = userId;
  const query = req.query!;
  Message.paginate(
    historyQuery(user, peerId),
    {
      page: query.page || 1,
      limit: query.limit || 20,
      sort: { created: -1, _id: -1 },
      select: messageFields,
      populate: readOnly
        ? {
            path: 'userFrom userTo',
            select: 'username displayName',
          }
        : userMiniService.miniUserPopulate('userFrom userTo'),
    },
    async function (err, data) {
      if (err) {
        return errorService.sendBadRequest(res, err);
      }
      if (!data || !data.docs) {
        return errorService.sendBadRequest(
          res,
          // Stryker disable next-line StringLiteral: sendBadRequest only reads the error's validation details, so the text of this error never reaches the response
          new Error('Failed to load messages.'),
        );
      }

      if (byUsername && !data.docs.length)
        return errorService.sendNotFound(res);
      // Check the sender on empty pages only. Use the same rule for an empty
      // blocked history so this hint cannot disclose a block.
      const profileHint: { profileMinimumLength?: number } = {};
      if (
        query.includeHostingReplyStatus === 'true' &&
        !data.docs.length &&
        profileLength(user.description) < config.profileMinimumLength
      ) {
        try {
          if (!(await findThread(user, peerId))) {
            profileHint.profileMinimumLength = config.profileMinimumLength;
          }
        } catch (error) {
          return errorService.sendBadRequest(res, error);
        }
      }
      if (readOnly) {
        // Only the recipient sees their unread state. Never expose a read
        // receipt to the other participant as a side effect of this view.
        for (const message of data.docs) {
          if (message.userFrom?._id.equals(user._id)) message.read = true;
        }
      }
      const continueWithMessages = () => {
        if (data.docs!.length > 0) {
          paginationService.setLinkHeader(
            { query },
            res as PaginatedResponse,
            data.pages,
          );
        }
        req.messages = data.docs!;
        if (query.includeHostingReplyStatus !== 'true') return next();
        if (readOnly) {
          req.hostingStatus = {
            ...profileHint,
            ...(data.docs!.length ? { readOnly: true } : {}),
            hasUnansweredHostingMessage: false,
            hostingRequest: null,
          };
          return next();
        }
        return Promise.all([
          hasUnansweredHostingMessage(user, peerId),
          latestHostingRequest(user, peerId),
        ]).then(
          ([unanswered, hostingRequest]) => {
            req.hostingStatus = {
              ...profileHint,
              ...(data.docs!.length ? { readOnly: false } : {}),
              hasUnansweredHostingMessage: unanswered,
              hostingRequest,
            };
            next();
          },
          error => errorService.sendBadRequest(res, error),
        );
      };
      if (!markThreadRead) {
        return continueWithMessages();
      }
      const receivedIds = data.docs
        .filter(message => message.userTo?._id.equals(user._id))
        .map(message => message._id);
      if (receivedIds.length === 0) {
        return continueWithMessages();
      }
      try {
        await Promise.all([
          Message.updateMany(
            { _id: { $in: receivedIds }, userTo: user._id },
            { $set: readOnly ? { privatelyRead: true } : { read: true } },
          ),
          Thread.updateMany(
            { userTo: user._id, message: { $in: receivedIds } },
            { $set: { read: true } },
          ),
        ]);
      } catch (error) {
        return errorService.sendBadRequest(res, error);
      }
      continueWithMessages();
    },
  );
};

/**
 * Mark set of messages as read
 * Works only for currently logged in user's messages
 */
service.markRead = async function (req, res) {
  const user = authenticatedUser(req);
  if (!user) {
    return errorService.sendForbidden(res);
  }
  const messageIds = req.body?.messageIds;
  if (
    !Array.isArray(messageIds) ||
    !messageIds.every(
      (id): id is string => typeof id === 'string' && /^[a-f\d]{24}$/i.test(id),
    )
  ) {
    return res.status(400).send({ message: 'Invalid message identifiers.' });
  }
  if (messageIds.length === 0) {
    return res.status(200).send(prepareMarkReadResponse());
  }
  const validatedMessageIds: string[] = [];
  for (const id of messageIds) validatedMessageIds.push(String(id));
  // Mark messages read
  try {
    const addressed = prepareMarkReadSelector(validatedMessageIds, user.id);
    // Older clients can acknowledge several conversations at once. Keep
    // blocked receipts private while still clearing the viewer's own badge.
    const senders = await Message.distinct('userFrom', addressed);
    const hidden = await membersBlockingViewer(user._id, senders.map(String));
    const blocked = [...blockedUserIds(user), ...hidden];
    if (blocked.length) {
      await Message.updateMany(
        { ...addressed, userFrom: { $in: blocked } },
        { $set: { privatelyRead: true } },
      );
    }
    await Message.updateMany(
      { ...addressed, userFrom: { $nin: blocked } },
      { $set: { read: true } },
    );
    await Thread.updateMany(
      { userTo: user._id, message: { $in: validatedMessageIds } },
      { $set: { read: true } },
    );
  } catch (err) {
    return errorService.sendBadRequest(res, err);
  }
  return res.status(200).send(prepareMarkReadResponse());
};

/**
 * Get unread message count for currently logged in user
 */
service.messagesCount = async function (req, res) {
  const user = authenticatedUser(req);
  if (!user) {
    return errorService.sendForbidden(res);
  }
  try {
    const unreadCount = await Thread.countDocuments(
      excludeBlockedUsers({ read: false, userTo: user._id }, user),
    );
    return res.json(prepareUnreadMessageCount(unreadCount));
  } catch (err) {
    return errorService.sendBadRequest(res, err);
  }
};

/**
 * Sync endpoint used by mobile messenger
 */
service.sync = async function (req, res) {
  const user = authenticatedUser(req);
  if (!user) {
    return errorService.sendForbidden(res);
  }

  const queryParams = req.query!;
  // Validate and construct date filters
  const created: { $gt?: Date; $lt?: Date } = {};
  for (const [field, operator] of [
    ['dateFrom', '$gt'],
    ['dateTo', '$lt'],
  ] as const) {
    if (!Object.hasOwn(queryParams, field)) continue;
    const input = queryParams[field];
    const date = typeof input === 'string' ? new Date(String(input)) : null;
    if (!date || Number.isNaN(date.getTime())) {
      return res.status(400).send({ message: `Invalid \`${field}\`.` });
    }
    created[operator] = date;
  }

  // A missing bound leaves that end of the range open.
  const earliest = created.$gt?.getTime() ?? -Infinity;
  const latest = created.$lt?.getTime() ?? Infinity;
  if (earliest > latest) {
    return res.status(400).send({
      message: 'Invalid dates: `dateFrom` cannot be later than `dateTo`',
    });
  }

  // Construct final Mongo query
  let messageQuery: Record<string, unknown>;

  // This is always part of the query
  const queryUsers = excludeBlockedUsers(
    {
      $or: [
        {
          userFrom: user._id,
        },
        {
          userTo: user._id,
          shadowHidden: {
            $ne: true,
          },
        },
      ],
    },
    user,
  );

  // Filter only by user or also by date?
  // Stryker disable next-line ConditionalExpression: an empty date filter inside $and matches every document, so always taking this branch gives the same results
  if (Object.keys(created).length > 0) {
    // Construct query with date limits
    messageQuery = {
      $and: [queryUsers, { created }],
    };
  } else {
    // Construct query without date limit
    messageQuery = queryUsers;
  }

  // Root object to be sent out from this API endpoint
  async function collect(): Promise<{
    messages: Partial<Record<string, MessageEndpointDocument[]>>;
    users: PopulatedMessageUser[];
  }> {
    let messages = await Message.find(messageQuery)
      .sort({ created: -1 })
      .select(messageFields)
      .exec();
    // Sanitize messages
    messages = sanitizeMessages(messages);

    // Collect user ids
    let userIds: string[] = [];

    // Re-group messages by users
    const groupedMessages = new Map<string, typeof messages>();
    for (const row of messages) {
      // Collect user id
      userIds.push(row.userTo.toString());
      userIds.push(row.userFrom.toString());

      // Determines key of the group
      const key = String(row.userTo === user!._id ? row.userFrom : row.userTo);
      groupedMessages.set(key, [...(groupedMessages.get(key) ?? []), row]);
    }

    // Ensure we have only one of each user ids
    userIds = [...new Set(userIds)];
    const users = await User.find({ _id: { $in: userIds } })
      .select(userMiniService.userMiniProfileFields)
      .exec();
    const hidden = await membersBlockingViewer(user!._id, userIds);
    for (const row of messages) {
      if (hidden.has(String(row.userTo))) row.read = true;
    }
    return {
      messages: Object.fromEntries(groupedMessages),
      users: users.map(peer =>
        hidden.has(String(peer._id)) ? historyIdentity(peer) : peer,
      ),
    };
  }
  try {
    return res.json(await collect());
  } catch (err) {
    return errorService.sendBadRequest(res, err);
  }
};

/** Format a draft without saving it or touching conversation state. */
service.preview = function (req, res) {
  if (!req.user) {
    return errorService.sendForbidden(res);
  }
  const draft = req.body?.content;
  const content = typeof draft === 'string' ? formatMessage(draft) : '';
  if (!content) {
    return res.status(400).json({ message: 'Please write a message.' });
  }
  return res.json(preparePreviewMessageResponse(content));
};
const preview = service.preview;
const hostingContext = service.hostingContext;
const inbox = service.inbox;
const markRead = service.markRead;
const messagesCount = service.messagesCount;
const sanitizeMessagesExport = service.sanitizeMessages;
const send = service.send;
const sync = service.sync;
const thread = service.thread;
const threadByUser = service.threadByUser;
const metInRealLife = service.metInRealLife;
/** @esmNamed */
export {
  preview,
  hostingContext,
  inbox,
  markRead,
  messagesCount,
  sanitizeMessagesExport as sanitizeMessages,
  send,
  sync,
  thread,
  threadByUser,
  metInRealLife,
};
export default service;
