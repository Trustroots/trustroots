import crypto from 'crypto';
import { hasMessagingBlock } from '../../../users/server/services/user-mini.server.service.mts';
import mongoose, { type QueryFilter, type Types } from 'mongoose';
import config from '../../../../config/config.mts';
import textService from '../../../core/server/services/text.server.service.mts';
import messageToStatsService from '../../../messages/server/services/message-to-stats.server.service.mts';
import messageStatService from '../../../messages/server/services/message-stat.server.service.mts';
import userRolesService from '../../../core/server/services/user-roles.server.service.mts';
import { isProfileDeletionPending } from '../services/profile-deletion.server.service.mts';

type LocationMatch = 'exact' | 'nearby';

interface LocationRecipient {
  _id: Types.ObjectId | string;
  username: string;
  displayName?: string;
  public?: boolean;
  roles?: string[];
  removeProfileToken?: unknown;
  removeProfileExpires?: Date | number | string | null;
}

interface OfferRecord {
  _id: Types.ObjectId;
  user?: Types.ObjectId | LocationRecipient | null;
  type?: 'host' | 'meet';
  status?: 'yes' | 'maybe' | 'no';
  location: number[];
  validUntil?: Date;
  updated?: Date;
}

interface LocationOffer {
  _id: Types.ObjectId;
  type?: 'host' | 'meet';
  location: number[];
  match: LocationMatch;
  updated?: Date;
}

interface LocationCandidate {
  userId: string;
  username: string;
  displayName?: string;
  offers: LocationOffer[];
  match: LocationMatch;
  key?: string;
}

interface CoveredOffer {
  offer?: Types.ObjectId;
  location: number[];
}

interface MessageRecord {
  _id: Types.ObjectId;
  created: Date;
  content: string;
  userFrom: Types.ObjectId;
  userTo: Types.ObjectId;
  read?: boolean;
  shadowHidden?: boolean;
  locationCorrectionKey?: string;
  locationCorrectionOffers: CoveredOffer[];
}

interface ThreadRecord {
  _id?: Types.ObjectId | string;
  updated?: Date;
  userFrom?: Types.ObjectId | string;
  userTo?: Types.ObjectId | string;
  message?: Types.ObjectId | string;
  read?: boolean;
}

interface Sender extends LocationRecipient {
  _id: Types.ObjectId;
  description?: string;
}

interface LocationRequest {
  body?: unknown;
  user?: Sender;
}

type ObjectIdValidationInput = Parameters<
  typeof mongoose.Types.ObjectId.isValid
>[0];

interface LocationResponse {
  status(code: number): LocationResponse;
  send(body: unknown): unknown;
}

const Offer = mongoose.model<OfferRecord>('Offer');
const Message = mongoose.model<MessageRecord>('Message');
const Thread = mongoose.model<ThreadRecord>('Thread');

// The map's default is stored as latitude, longitude, as are offer locations.
const DEFAULT_LOCATION = [48.6908333333, 9.14055555556];
const HISTORIC_AREA = {
  south: 48.6825742243,
  north: 48.6978156112,
  west: 9.1301107407,
  east: 9.1519975662,
};

function isEligibleRecipient(
  user: LocationRecipient | null | undefined,
  senderId: Types.ObjectId | string,
): boolean | null | undefined {
  return (
    user &&
    user.public === true &&
    String(user._id) !== String(senderId) &&
    !userRolesService.hasRestrictedMessagingRole(user) &&
    !isProfileDeletionPending(user)
  );
}

function classifyLocation(location: unknown): LocationMatch | null {
  if (!Array.isArray(location) || location.length !== 2) return null;
  const coordinates: unknown[] = location;
  const latitude = Number(coordinates[0]);
  const longitude = Number(coordinates[1]);
  if (
    latitude < HISTORIC_AREA.south ||
    latitude > HISTORIC_AREA.north ||
    longitude < HISTORIC_AREA.west ||
    longitude > HISTORIC_AREA.east
  ) {
    return null;
  }
  return latitude === DEFAULT_LOCATION[0] && longitude === DEFAULT_LOCATION[1]
    ? 'exact'
    : 'nearby';
}

function candidateKey(userId: string, offers: LocationOffer[]): string {
  const snapshot = offers
    .map(offer => [String(offer._id), ...offer.location].join(':'))
    .sort();
  return crypto
    .createHash('sha256')
    .update(JSON.stringify([userId, snapshot]))
    .digest('hex');
}

function compareCandidates(
  a: Pick<LocationCandidate, 'match' | 'username'>,
  b: Pick<LocationCandidate, 'match' | 'username'>,
): number {
  return a.match === b.match
    ? a.username.localeCompare(b.username)
    : a.match === 'exact'
      ? -1
      : 1;
}

function isPopulatedRecipient(
  user: OfferRecord['user'],
): user is LocationRecipient {
  return (
    // Stryker disable next-line ConditionalExpression: Mongoose gives an offer's user as an ObjectId or a populated document, both objects
    typeof user === 'object' &&
    user !== null &&
    '_id' in user &&
    'username' in user
  );
}

async function findCandidates(
  senderId: Types.ObjectId | string,
): Promise<LocationCandidate[]> {
  const offers = await Offer.find({
    location: {
      $geoWithin: {
        $box: [
          [HISTORIC_AREA.south, HISTORIC_AREA.west],
          [HISTORIC_AREA.north, HISTORIC_AREA.east],
        ],
      },
    },
    $or: [
      { type: 'host', status: { $in: ['yes', 'maybe'] } },
      { type: 'meet', validUntil: { $gt: new Date() } },
    ],
  })
    .select(
      // Stryker disable next-line StringLiteral: the projection only limits what is loaded; candidates are built from named fields
      '_id user type status location validUntil updated',
    )
    .populate(
      'user',
      // Stryker disable next-line StringLiteral: the projection only limits what is loaded; eligibility and output read named fields
      'username displayName public roles removeProfileToken removeProfileExpires',
    )
    .exec();

  const byUser = new Map<string, Omit<LocationCandidate, 'match' | 'key'>>();
  for (const offer of offers) {
    const match = classifyLocation(offer.location);
    const user = offer.user;
    if (
      !match ||
      !isPopulatedRecipient(user) ||
      !isEligibleRecipient(user, senderId)
    ) {
      continue;
    }
    const userId = String(user._id);
    let candidate = byUser.get(userId);
    if (!candidate) {
      candidate = {
        userId,
        username: user.username,
        displayName: user.displayName,
        offers: [],
      };
      byUser.set(userId, candidate);
    }
    candidate.offers.push({
      _id: offer._id,
      type: offer.type,
      location: Array.from(offer.location),
      match,
      updated: offer.updated,
    });
  }

  const candidates: LocationCandidate[] = Array.from(byUser.values()).map(
    candidate => ({
      ...candidate,
      offers: candidate.offers.sort((a, b) =>
        String(a._id).localeCompare(String(b._id)),
      ),
      match: candidate.offers.some(offer => offer.match === 'exact')
        ? 'exact'
        : 'nearby',
    }),
  );
  const contacted = candidates.length
    ? // Stryker disable next-line ObjectLiteral: the filter only limits what is loaded; coverage is keyed by recipient and read for candidates only, and other messages carry no correction offers
      await Message.find({
        userTo: { $in: candidates.map(candidate => candidate.userId) },
        locationCorrectionOffers: { $exists: true, $ne: [] },
      })
        .select(
          // Stryker disable next-line StringLiteral: the projection only limits what is loaded; coverage reads named fields
          'userTo locationCorrectionOffers',
        )
        .exec()
    : [];
  const covered = new Map<string, Set<string>>();
  for (const message of contacted) {
    const userId = String(message.userTo);
    let userCoverage = covered.get(userId);
    if (!userCoverage) {
      userCoverage = new Set<string>();
      covered.set(userId, userCoverage);
    }
    for (const offer of message.locationCorrectionOffers) {
      userCoverage.add([String(offer.offer), ...offer.location].join(':'));
    }
  }
  return candidates
    .flatMap(candidate => {
      const uncovered = candidate.offers.filter(
        offer =>
          !covered
            .get(candidate.userId)
            ?.has([String(offer._id), ...offer.location].join(':')),
      );
      return uncovered.length
        ? [{ ...candidate, key: candidateKey(candidate.userId, uncovered) }]
        : [];
    })
    .sort(compareCandidates);
}

async function updateThread(message: MessageRecord): Promise<void> {
  const pair: QueryFilter<ThreadRecord> = {
    $or: [
      { userFrom: message.userFrom, userTo: message.userTo },
      { userFrom: message.userTo, userTo: message.userFrom },
    ],
  };
  const latest = {
    updated: message.created,
    userFrom: message.userFrom,
    userTo: message.userTo,
    message: message._id,
    read: message.read,
  };
  const threadId = crypto
    .createHash('sha256')
    .update(
      // Stryker disable next-line MethodExpression: the $or filter already matches either direction, so only a concurrent opposite-direction insert could see an unsorted id
      JSON.stringify([String(message.userFrom), String(message.userTo)].sort()),
    )
    .digest('hex')
    .slice(0, 24);
  try {
    await Thread.updateOne(
      pair,
      { $setOnInsert: { ...latest, _id: threadId } },
      { upsert: true },
    ).exec();
  } catch (error) {
    if (!isDuplicateKeyError(error)) throw error;
    await Thread.updateOne(
      pair,
      { $setOnInsert: { ...latest, _id: threadId } },
      { upsert: true },
    ).exec();
  }
  await Thread.updateOne(
    { ...pair, updated: { $lt: message.created } },
    { $set: latest },
  ).exec();
}

function isDuplicateKeyError(error: unknown): boolean {
  // Object() reads `code` safely from null and primitive throwables too.
  return (Object(error) as { code?: unknown }).code === 11000;
}

function sendBody(req: LocationRequest): {
  userId?: unknown;
  key?: unknown;
  content?: unknown;
} {
  const body = req.body;
  if (typeof body !== 'object' || body === null) return {};
  return {
    userId: 'userId' in body ? body.userId : undefined,
    key: 'key' in body ? body.key : undefined,
    content: 'content' in body ? body.content : undefined,
  };
}

/** @esmNamed */
export async function list(
  req: LocationRequest,
  res: LocationResponse,
): Promise<unknown> {
  try {
    return res.send(await findCandidates(req.user!._id));
  } catch {
    return res
      .status(500)
      .send({ message: 'Could not load location corrections.' });
  }
}

/** @esmNamed */
export async function send(
  req: LocationRequest,
  res: LocationResponse,
): Promise<unknown> {
  const { userId, key, content } = sendBody(req);
  if (
    !mongoose.Types.ObjectId.isValid(userId as ObjectIdValidationInput) ||
    typeof key !== 'string' ||
    !/^[a-f0-9]{64}$/.test(key) ||
    typeof content !== 'string' ||
    content.length > 5000
  ) {
    return res.status(400).send({ message: 'Invalid correction message.' });
  }
  const cleanContent = textService.html(content).replace(/\r?\n/g, '<br>');
  if (!cleanContent || textService.isEmpty(cleanContent)) {
    return res.status(400).send({ message: 'Please write a message.' });
  }
  const sender = req.user!;
  if (!sender.public || userRolesService.hasRestrictedMessagingRole(sender)) {
    return res.status(403).send({ message: 'Messaging is unavailable.' });
  }
  const descriptionLength = textService.plainText(sender.description).length;
  if (descriptionLength < config.profileMinimumLength) {
    return res.status(400).send({
      message: 'Please complete your profile before sending messages.',
    });
  }

  try {
    if (await hasMessagingBlock(sender._id, String(userId))) {
      return res.status(409).send({ message: 'Messaging is unavailable.' });
    }
    const candidates = await findCandidates(sender._id);
    const candidate = candidates.find(
      item => item.userId === userId && item.key === key,
    );
    const messageId = crypto
      .createHash('sha256')
      .update(`location-correction:${key}`)
      .digest('hex')
      .slice(0, 24);
    if (!candidate) {
      const prior = await Message.findById(messageId).exec();
      const changed = candidates.some(item => item.userId === userId);
      if (changed) {
        return res
          .status(409)
          .send({ message: 'The candidate has changed. Refresh the queue.' });
      }
      if (prior) await updateThread(prior);
      return res.status(prior ? 200 : 409).send({
        sent: false,
        message: prior
          ? 'This member has already been contacted.'
          : 'The candidate has changed. Refresh the queue.',
      });
    }
    let message: MessageRecord | null;
    let inserted = false;
    try {
      const result = await Message.findOneAndUpdate(
        { _id: messageId },
        {
          $setOnInsert: {
            content: cleanContent,
            userFrom: sender._id,
            userTo: candidate.userId,
            read: false,
            shadowHidden: false,
            locationCorrectionKey: key,
            locationCorrectionOffers: candidate.offers.map(offer => ({
              offer: offer._id,
              location: offer.location,
            })),
          },
        },
        {
          upsert: true,
          new: true,
          setDefaultsOnInsert: true,
          includeResultMetadata: true,
        },
      ).exec();
      message = result.value;
      inserted = !result.lastErrorObject!.updatedExisting;
    } catch (error) {
      if (!isDuplicateKeyError(error)) throw error;
      message = await Message.findById(messageId).exec();
    }
    await updateThread(message!);
    if (inserted) {
      messageToStatsService.save(message!, () => {});
      await new Promise<void>(resolve =>
        messageStatService.updateMessageStat(message!, () => resolve()),
      );
    }
    return res.send({ sent: inserted, messageId: message!._id });
  } catch {
    return res
      .status(500)
      .send({ message: 'Could not send the correction message.' });
  }
}

const service = {
  list,
  send,
  _test: {
    classifyLocation,
    candidateKey,
    compareCandidates,
    findCandidates,
    isEligibleRecipient,
  },
};

export default service;
