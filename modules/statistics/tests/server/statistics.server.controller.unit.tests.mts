import { expect, vi, type Mock } from 'vitest';
import { stubMethod } from '../../../../testutils/server/mocks.mts';
import type {
  ExperienceModel,
  MessageStatModel,
  OfferModel,
  ReferenceThreadModel,
  UserRecord,
} from '../../../../testutils/server/model-contracts.mts';

/**
 * Unit tests for statistics controller helpers and write endpoints.
 */
import mongoose from 'mongoose';

import './../../../offers/server/models/offer.server.model.mts';
import './../../../users/server/models/user.server.model.mts';
import './../../../experiences/server/models/experiences.server.model.mts';
import './../../../messages/server/models/message-stat.server.model.mts';
import './../../../messages/server/models/message.server.model.mts';
import './../../../references-thread/server/models/reference-thread.server.model.mts';
import statisticsController from './../../server/controllers/statistics.server.controller.mts';
import parseStatisticsCount from '../../server/controllers/parse-statistics-count.mts';
import statServiceModule from './../../../stats/server/services/stats.server.service.mts';
import * as utils from '../../../../testutils/server/data.server.testutil.mts';

type Callback<T> = (error: Error | null, result?: T) => void;
type CountResult = {
  total: number;
  recommended: number;
  notRecommended: number;
  recent: { total: number; recommended: number; notRecommended: number };
  realLifeConnections: { total: number; recent: number };
};
type InteractionResult = {
  total: number;
  positive: number;
  negative: number;
  recent: { total: number; positive: number; negative: number };
};
type RecentActivityResult = {
  signups: { past24Hours: number; past7Days: number };
  threads: { past24Hours: number; past7Days: number };
  messages: { past24Hours: number; past7Days: number };
};
type HostingResult = { yes: number; maybe: number; no: number };
type LanguageResult = Array<{ _id: string; count: number }>;
type MobileStats = {
  namespace: 'mobileAppInit';
  counts: { count: number };
  tags: { version: string; deviceYearClass: string };
  meta: { os: string; expoVersion: string };
};
interface StatsService {
  stat(stats: MobileStats, callback: (error?: Error) => void): void;
}
interface StatisticsBody {
  message: string;
  total: number;
  connections: Array<{ network: string; count: number; percentage: number }>;
  hosting: { total: number; yes: number; maybe: number };
  newsletter: { count: number; percentage: number };
  experiences: CountResult;
  messageInteractions: InteractionResult;
  recentActivity: RecentActivityResult;
}
interface DeferredResponse {
  body: StatisticsBody;
  headers: Record<string, string>;
  sendCount: number;
  statusCode: number;
  status(code: number): DeferredResponse;
  send(body: object): DeferredResponse;
  json(body: object): DeferredResponse;
  header(name: string, value: string): DeferredResponse;
  waitForResponse(): Promise<DeferredResponse>;
}
interface StatisticsController {
  clearPublicStatisticsCache(): void;
  getUsersCount(callback: Callback<number>): void;
  getNewsletterSubscriptionsCount(callback: Callback<number>): void;
  getLastSeenStatistic(
    input: { days: number },
    callback: Callback<number>,
  ): void;
  getExternalSiteCount(site: string, callback: Callback<number>): void;
  getMeetOffersCount(callback: Callback<number>): void;
  getHostOffersCount(callback: Callback<HostingResult>): void;
  getUserLanguagesCount(
    limit: number,
    callback: Callback<LanguageResult>,
  ): void;
  getExperienceStatistics(since: Date, callback: Callback<CountResult>): void;
  getMessageInteractionStatistics(
    since: Date,
    callback: Callback<InteractionResult>,
  ): void;
  getRecentActivityStatistics(
    now: Date,
    callback: Callback<RecentActivityResult>,
  ): void;
  getPublicStatistics(request: object, response: DeferredResponse): void;
  collectStatistics(
    request: { body?: object },
    response: DeferredResponse,
  ): void;
}

function required<T>(value: T | null | undefined): NonNullable<T> {
  if (value === null || value === undefined)
    throw new Error('Expected saved fixture');
  return value as NonNullable<T>;
}

function typedStub<TArgs extends readonly unknown[]>(
  target: object,
  method: string,
): Mock<(...args: TArgs) => unknown> {
  const methods = target as Record<string, (...args: TArgs) => unknown>;
  return stubMethod(methods, method) as unknown as Mock<
    (...args: TArgs) => unknown
  >;
}

const statistics = statisticsController as unknown as StatisticsController;
const statService = statServiceModule as unknown as StatsService;

type StatisticsUser = Omit<UserRecord, 'additionalProvidersData'> & {
  additionalProvidersData?: Record<
    string,
    { id?: string; login?: string; screen_name?: string }
  >;
};
type StatisticsUserModel = import('mongoose').Model<StatisticsUser>;
const User = mongoose.model('User') as unknown as StatisticsUserModel;
const Offer = mongoose.model('Offer') as unknown as OfferModel;
const Experience = mongoose.model('Experience') as unknown as ExperienceModel;
const MessageStat = mongoose.model(
  'MessageStat',
) as unknown as MessageStatModel;
const Message = mongoose.model(
  'Message',
) as import('../../../../testutils/server/model-contracts.mts').MessageModel;
const ReferenceThread = mongoose.model(
  'ReferenceThread',
) as unknown as ReferenceThreadModel;

function deferredResponse(): DeferredResponse {
  let resolveResponse!: (response: DeferredResponse) => void;
  const promise = new Promise<DeferredResponse>(resolve => {
    resolveResponse = resolve;
  });
  const res: DeferredResponse = {
    body: {
      message: '',
      total: 0,
      connections: [],
      hosting: { total: 0, yes: 0, maybe: 0 },
      newsletter: { count: 0, percentage: 0 },
      experiences: {
        total: 0,
        recommended: 0,
        notRecommended: 0,
        recent: { total: 0, recommended: 0, notRecommended: 0 },
        realLifeConnections: { total: 0, recent: 0 },
      },
      messageInteractions: {
        total: 0,
        positive: 0,
        negative: 0,
        recent: { total: 0, positive: 0, negative: 0 },
      },
      recentActivity: {
        signups: { past24Hours: 0, past7Days: 0 },
        threads: { past24Hours: 0, past7Days: 0 },
        messages: { past24Hours: 0, past7Days: 0 },
      },
    },
    headers: {},
    sendCount: 0,
    statusCode: 200,
    status(code) {
      this.statusCode = code;
      return this;
    },
    send(body) {
      this.sendCount += 1;
      this.body = body as StatisticsBody;
      resolveResponse(this);
      return this;
    },
    json(body) {
      this.sendCount += 1;
      this.body = body as StatisticsBody;
      resolveResponse(this);
      return this;
    },
    header(name, value) {
      this.headers[name.toLowerCase()] = value;
      return this;
    },
    waitForResponse() {
      return promise;
    },
  };
  return res;
}

describe('Statistics controller unit tests', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    statistics.clearPublicStatisticsCache();
    if (mongoose.connection.readyState !== 1) {
      return undefined;
    }
    return utils.clearDatabase();
  });

  describe('parseStatisticsCount', () => {
    it('preserves decimal-prefix parsing, truncation, negatives, and zero fallback', () => {
      expect(parseStatisticsCount('12.8tail')).toBe(12);
      expect(parseStatisticsCount(-4.8)).toBe(-4);
      expect(parseStatisticsCount('invalid')).toBe(0);
      expect(parseStatisticsCount(null)).toBe(0);
      expect(parseStatisticsCount(undefined)).toBe(0);
    });
  });

  describe('count helper error callbacks', () => {
    const dbError = new Error('db unavailable');

    it('getUsersCount propagates database errors', done => {
      typedStub<[unknown, (error: Error | null, count: number) => void]>(
        User,
        'countDocuments',
      ).mockRejectedValue(dbError);
      statistics.getUsersCount(err => {
        expect(err!).toBeInstanceOf(Error);
        done();
      });
    });

    it('getNewsletterSubscriptionsCount propagates database errors', done => {
      typedStub<[unknown, (error: Error | null, count: number) => void]>(
        User,
        'countDocuments',
      ).mockRejectedValue(dbError);
      statistics.getNewsletterSubscriptionsCount(err => {
        expect(err!).toBeInstanceOf(Error);
        done();
      });
    });

    it('getLastSeenStatistic propagates database errors', done => {
      typedStub<[unknown, (error: Error | null, count: number) => void]>(
        User,
        'countDocuments',
      ).mockRejectedValue(dbError);
      statistics.getLastSeenStatistic({ days: 7 }, err => {
        expect(err!).toBeInstanceOf(Error);
        done();
      });
    });

    it('getExternalSiteCount propagates database errors', done => {
      typedStub<[unknown, (error: Error | null, count: number) => void]>(
        User,
        'countDocuments',
      ).mockRejectedValue(dbError);
      statistics.getExternalSiteCount('github', err => {
        expect(err!).toBeInstanceOf(Error);
        done();
      });
    });

    it('getMeetOffersCount propagates database errors', done => {
      typedStub<[unknown, (error: Error | null, count: number) => void]>(
        Offer,
        'countDocuments',
      ).mockRejectedValue(dbError);
      statistics.getMeetOffersCount(err => {
        expect(err!).toBeInstanceOf(Error);
        done();
      });
    });

    it('getHostOffersCount propagates database errors', done => {
      typedStub<[unknown, (error: Error | null, rows: unknown[]) => void]>(
        Offer,
        'aggregate',
      ).mockRejectedValue(dbError);
      statistics.getHostOffersCount(err => {
        expect(err!).toBeInstanceOf(Error);
        done();
      });
    });

    it('getUserLanguagesCount propagates database errors', done => {
      typedStub<[unknown, (error: Error | null, rows: unknown[]) => void]>(
        User,
        'aggregate',
      ).mockRejectedValue(dbError);
      statistics.getUserLanguagesCount(5, err => {
        expect(err!).toBeInstanceOf(Error);
        done();
      });
    });

    it('getExperienceStatistics propagates database errors', done => {
      typedStub<[unknown, (error: Error | null, rows: unknown[]) => void]>(
        Experience,
        'aggregate',
      ).mockRejectedValue(dbError);
      statistics.getExperienceStatistics(new Date(), err => {
        expect(err!).toBeInstanceOf(Error);
        done();
      });
    });

    it('getMessageInteractionStatistics propagates database errors', done => {
      typedStub<[unknown, (error: Error | null, rows: unknown[]) => void]>(
        MessageStat,
        'aggregate',
      ).mockRejectedValue(dbError);
      statistics.getMessageInteractionStatistics(new Date(), err => {
        expect(err!).toBeInstanceOf(Error);
        done();
      });
    });

    it('getRecentActivityStatistics propagates database errors', done => {
      typedStub<[unknown, (error: Error | null, rows: unknown[]) => void]>(
        Message,
        'aggregate',
      ).mockRejectedValue(dbError);
      statistics.getRecentActivityStatistics(new Date(), err => {
        expect(err!).toBeInstanceOf(Error);
        done();
      });
    });

    const recentActivityModels: Array<[string, object]> = [
      ['User', User],
      ['MessageStat', MessageStat],
    ];
    recentActivityModels.forEach(([modelName, model]) => {
      it(`getRecentActivityStatistics propagates ${modelName} errors`, done => {
        typedStub<[unknown, (error: Error | null, rows: unknown[]) => void]>(
          model,
          'aggregate',
        ).mockRejectedValue(dbError);
        statistics.getRecentActivityStatistics(new Date(), err => {
          expect(err!).toBeInstanceOf(Error);
          done();
        });
      });
    });
  });

  describe('getRecentActivityStatistics', () => {
    it('counts inclusive rolling windows and filters hidden, spam, old, and future records', async () => {
      const now = new Date('2026-10-21T12:00:00.000Z');
      const dayStart = new Date(now.getTime() - 24 * 60 * 60 * 1000);
      const weekStart = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
      const users = await utils.saveUsersWithCachedPasswords(
        utils.generateUsersWithSharedPassword(5),
      );
      const userDates = [
        now,
        dayStart,
        weekStart,
        new Date('2026-10-13T00:00:00Z'),
        new Date(now.getTime() + 1),
      ];
      await Promise.all(
        userDates.map((created, index) =>
          User.updateOne({ _id: users[index]._id }, { $set: { created } }),
        ),
      );
      await MessageStat.create(
        [
          now,
          dayStart,
          weekStart,
          new Date('2026-10-13T00:00:00Z'),
          new Date(now.getTime() + 1),
        ].map((firstMessageCreated, index) => ({
          firstMessageUserFrom: users[index]._id,
          firstMessageUserTo: users[(index + 1) % users.length]._id,
          firstMessageCreated,
        })),
      );
      await Message.create(
        [
          { created: now },
          { created: dayStart },
          { created: weekStart },
          { created: new Date('2026-10-13T00:00:00Z') },
          { created: new Date(now.getTime() + 1) },
          { created: now, shadowHidden: true },
          { created: now, spam: true },
        ].map(message => ({
          ...message,
          content: 'Test message',
          userFrom: users[0]._id,
          userTo: users[1]._id,
        })),
      );

      await new Promise<void>((resolve, reject) => {
        statistics.getRecentActivityStatistics(now, (err, result) => {
          if (err) return reject(err);
          expect(result!).toEqual({
            signups: { past24Hours: 2, past7Days: 3 },
            threads: { past24Hours: 2, past7Days: 3 },
            messages: { past24Hours: 2, past7Days: 3 },
          });
          resolve();
        });
      });
    });

    it('returns zeroes when all collections are empty', done => {
      statistics.getRecentActivityStatistics(new Date(), (err, result) => {
        if (err) return done(err);
        expect(result!).toEqual({
          signups: { past24Hours: 0, past7Days: 0 },
          threads: { past24Hours: 0, past7Days: 0 },
          messages: { past24Hours: 0, past7Days: 0 },
        });
        done();
      });
    });
  });

  describe('getMessageInteractionStatistics', () => {
    it('counts only replied threads and the latest eligible feedback', async () => {
      const users = await utils.saveUsersWithCachedPasswords(
        utils.generateUsersWithSharedPassword(4),
      );
      const oldDate = new Date(Date.now() - 91 * 24 * 60 * 60 * 1000);
      const recentDate = new Date();
      const since = new Date(Date.now() - 90 * 24 * 60 * 60 * 1000);

      await MessageStat.create([
        {
          firstMessageUserFrom: users[0]._id,
          firstMessageUserTo: users[1]._id,
          firstMessageCreated: recentDate,
          firstReplyCreated: recentDate,
        },
        {
          firstMessageUserFrom: users[1]._id,
          firstMessageUserTo: users[2]._id,
          firstMessageCreated: oldDate,
          firstReplyCreated: oldDate,
        },
        {
          firstMessageUserFrom: users[2]._id,
          firstMessageUserTo: users[3]._id,
          firstMessageCreated: recentDate,
          firstReplyCreated: null,
        },
      ]);

      await ReferenceThread.create([
        {
          thread: new mongoose.Types.ObjectId(),
          userFrom: users[0]._id,
          userTo: users[1]._id,
          reference: 'yes',
          created: oldDate,
        },
        {
          thread: new mongoose.Types.ObjectId(),
          userFrom: users[0]._id,
          userTo: users[1]._id,
          reference: 'no',
          created: recentDate,
        },
        {
          thread: new mongoose.Types.ObjectId(),
          userFrom: users[1]._id,
          userTo: users[0]._id,
          reference: 'yes',
          created: recentDate,
        },
        {
          thread: new mongoose.Types.ObjectId(),
          userFrom: users[1]._id,
          userTo: users[2]._id,
          reference: 'yes',
          created: oldDate,
        },
        {
          thread: new mongoose.Types.ObjectId(),
          userFrom: users[2]._id,
          userTo: users[3]._id,
          reference: 'yes',
          created: recentDate,
        },
      ]);

      const result = await new Promise<InteractionResult>((resolve, reject) => {
        statistics.getMessageInteractionStatistics(since, (err, counts) => {
          if (err) return reject(err);
          resolve(counts!);
        });
      });

      expect(result).toEqual({
        total: 2,
        positive: 2,
        negative: 1,
        recent: { total: 1, positive: 1, negative: 1 },
      });
    });

    it('returns zeroed counts when there are no message interactions', done => {
      statistics.getMessageInteractionStatistics(new Date(), (err, counts) => {
        if (err) return done(err);
        expect(counts!).toEqual({
          total: 0,
          positive: 0,
          negative: 0,
          recent: { total: 0, positive: 0, negative: 0 },
        });
        done();
      });
    });
  });

  describe('getExternalSiteCount', () => {
    it('errors for an invalid site id', done => {
      statistics.getExternalSiteCount('invalid', err => {
        expect(err!).toBeInstanceOf(Error);
        expect(err!.message).toBe('Missing external site id.');
        done();
      });
    });

    it('counts users connected to github', async () => {
      const [saved] = await utils.saveUsersWithCachedPasswords(
        utils.generateUsersWithSharedPassword(1),
      );
      const userDoc = required(
        (await User.findById(saved._id)) as
          | import('mongoose').HydratedDocument<StatisticsUser>
          | null,
      );
      userDoc.public = true;
      userDoc.additionalProvidersData = { github: { id: '123' } };
      await userDoc.save();

      await new Promise<void>((resolve, reject) => {
        statistics.getExternalSiteCount('github', (err, count) => {
          if (err) return reject(err);
          expect(count!).toBe(1);
          resolve();
        });
      });
    });

    [
      'couchers',
      'bewelcome',
      'couchsurfing',
      'warmshowers',
      'facebook',
      'twitter',
      'nostr',
    ].forEach(site => {
      it(`counts users connected to ${site}`, async () => {
        const [saved] = await utils.saveUsersWithCachedPasswords(
          utils.generateUsersWithSharedPassword(1),
        );
        const userDoc = required(
          (await User.findById(saved._id)) as
            | import('mongoose').HydratedDocument<StatisticsUser>
            | null,
        );
        userDoc.public = true;

        switch (site) {
          case 'couchers':
            userDoc.extSitesCouchers = 'https://couchers.org/user/1';
            break;
          case 'bewelcome':
            userDoc.extSitesBW = 'https://bewelcome.org/member/1';
            break;
          case 'couchsurfing':
            userDoc.extSitesCS = 'https://couchsurfing.com/1';
            break;
          case 'warmshowers':
            userDoc.extSitesWS = 'https://warmshowers.org/1';
            break;
          case 'facebook':
            userDoc.additionalProvidersData = { facebook: { id: '1' } };
            break;
          case 'twitter':
            userDoc.additionalProvidersData = { twitter: { id: '1' } };
            break;
          case 'nostr':
            userDoc.nostrNpub =
              'npub1qqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqzqujme';
            break;
          default:
            break;
        }

        await userDoc.save();

        await new Promise<void>((resolve, reject) => {
          statistics.getExternalSiteCount(site, (err, count) => {
            if (err) return reject(err);
            expect(count!).toBe(1);
            resolve();
          });
        });
      });
    });
  });

  describe('count helpers', () => {
    it('counts public users', async () => {
      await utils.saveUsers(utils.generateUsers(2, { public: true }));
      await new Promise<void>((resolve, reject) => {
        statistics.getUsersCount((err, count) => {
          if (err) return reject(err);
          expect(count!).toBeGreaterThanOrEqual(2);
          resolve();
        });
      });
    });

    it('counts meet offers', async () => {
      const [saved] = await utils.saveUsersWithCachedPasswords(
        utils.generateUsersWithSharedPassword(1),
      );
      await new Offer({
        type: 'meet',
        location: [1, 2],
        user: saved._id,
      }).save();

      await new Promise<void>((resolve, reject) => {
        statistics.getMeetOffersCount((err, count) => {
          if (err) return reject(err);
          expect(count!).toBe(1);
          resolve();
        });
      });
    });

    it('counts users seen recently', async () => {
      const [saved] = await utils.saveUsersWithCachedPasswords(
        utils.generateUsersWithSharedPassword(1),
      );
      const userDoc = required(
        (await User.findById(saved._id)) as
          | import('mongoose').HydratedDocument<StatisticsUser>
          | null,
      );
      userDoc.seen = new Date();
      await userDoc.save();

      await new Promise<void>((resolve, reject) => {
        statistics.getLastSeenStatistic({ days: 7 }, (err, count) => {
          if (err) return reject(err);
          expect(count!).toBeGreaterThanOrEqual(1);
          resolve();
        });
      });
    });

    it('counts newsletter subscribers', async () => {
      await utils.saveUsers(
        utils.generateUsers(2, { public: true, newsletter: true }),
      );

      await new Promise<void>((resolve, reject) => {
        statistics.getNewsletterSubscriptionsCount((err, count) => {
          if (err) return reject(err);
          expect(count!).toBeGreaterThanOrEqual(2);
          resolve();
        });
      });
    });

    it('returns top spoken languages', async () => {
      const [saved] = await utils.saveUsersWithCachedPasswords(
        utils.generateUsersWithSharedPassword(1),
      );
      const userDoc = required(
        (await User.findById(saved._id)) as
          | import('mongoose').HydratedDocument<StatisticsUser>
          | null,
      );
      userDoc.languages = ['eng', 'fin'];
      await userDoc.save();

      await new Promise<void>((resolve, reject) => {
        statistics.getUserLanguagesCount(5, (err, counts) => {
          if (err) return reject(err);
          expect(counts!.length).toBeGreaterThanOrEqual(1);
          resolve();
        });
      });
    });

    it('counts only positive experiences as real-life connections', async () => {
      const users = await utils.saveUsersWithCachedPasswords(
        utils.generateUsersWithSharedPassword(4),
      );
      const oldDate = new Date(Date.now() - 91 * 24 * 60 * 60 * 1000);
      const since = new Date(Date.now() - 90 * 24 * 60 * 60 * 1000);

      await Experience.create([
        {
          userFrom: users[0]._id,
          userTo: users[1]._id,
          public: true,
          recommend: 'yes',
          interactions: { met: true, guest: false, host: false },
        },
        {
          userFrom: users[1]._id,
          userTo: users[0]._id,
          public: true,
          recommend: 'no',
          interactions: { met: true, guest: false, host: false },
        },
        {
          userFrom: users[1]._id,
          userTo: users[2]._id,
          public: true,
          recommend: 'unknown',
          interactions: { met: false, guest: false, host: true },
        },
        {
          userFrom: users[2]._id,
          userTo: users[3]._id,
          public: true,
          created: oldDate,
          recommend: 'no',
          interactions: { met: true, guest: false, host: false },
        },
        {
          userFrom: users[3]._id,
          userTo: users[0]._id,
          public: false,
          recommend: 'yes',
          interactions: { met: true, guest: false, host: false },
        },
      ]);

      const experienceStatistics = await new Promise<CountResult>(
        (resolve, reject) => {
          statistics.getExperienceStatistics(since, (err, result) => {
            if (err) return reject(err);
            resolve(result!);
          });
        },
      );

      expect(experienceStatistics).toEqual({
        total: 5,
        recommended: 2,
        notRecommended: 2,
        recent: { total: 4, recommended: 2, notRecommended: 1 },
        realLifeConnections: { total: 2, recent: 2 },
      });
    });
  });

  describe('getHostOffersCount', () => {
    it('returns zeroed counters when there are no host offers', done => {
      statistics.getHostOffersCount((err, counters) => {
        if (err) return done(err);
        expect(counters!).toEqual({ yes: 0, maybe: 0, no: 0 });
        done();
      });
    });

    it('groups host offers by status', async () => {
      const [saved] = await utils.saveUsersWithCachedPasswords(
        utils.generateUsersWithSharedPassword(1),
      );
      await new Offer({
        type: 'host',
        status: 'yes',
        location: [1, 2],
        user: saved._id,
      }).save();
      await new Offer({
        type: 'host',
        status: 'maybe',
        location: [1, 2],
        user: saved._id,
      }).save();

      await new Promise<void>((resolve, reject) => {
        statistics.getHostOffersCount((err, counters) => {
          if (err) return reject(err);
          expect(counters!.yes).toBe(1);
          expect(counters!.maybe).toBe(1);
          resolve();
        });
      });
    });

    it('ignores unknown statuses and defaults invalid counts to zero', done => {
      typedStub<
        [
          unknown,
          (
            error: Error | null,
            rows: Array<{ _id: string; count: string }>,
          ) => void,
        ]
      >(Offer, 'aggregate').mockResolvedValue([
        { _id: 'yes', count: '2' },
        { _id: 'maybe', count: 'not-a-number' },
        { _id: 'other', count: '9' },
      ]);

      statistics.getHostOffersCount((err, counters) => {
        if (err) return done(err);
        expect(counters!).toEqual({ yes: 2, maybe: 0, no: 0 });
        done();
      });
    });
  });

  describe('query filters and ordering', () => {
    const DAY = 24 * 60 * 60 * 1000;

    function result<T>(run: (callback: Callback<T>) => void): Promise<T> {
      return new Promise<T>((resolve, reject) => {
        run((err, value) => (err ? reject(err) : resolve(value as T)));
      });
    }

    async function saveUsers(count: number) {
      return (await utils.saveUsersWithCachedPasswords(
        utils.generateUsersWithSharedPassword(count),
      )) as Array<{ _id: import('mongoose').Types.ObjectId }>;
    }

    const externalSites: Array<{
      site: string;
      matching: Record<string, unknown>;
      empty?: Record<string, unknown>;
    }> = [
      {
        site: 'couchers',
        matching: { extSitesCouchers: 'https://couchers.org/user/1' },
        empty: { extSitesCouchers: '' },
      },
      {
        site: 'bewelcome',
        matching: { extSitesBW: 'https://bewelcome.org/member/1' },
        empty: { extSitesBW: '' },
      },
      {
        site: 'couchsurfing',
        matching: { extSitesCS: 'https://couchsurfing.com/1' },
        empty: { extSitesCS: '' },
      },
      {
        site: 'warmshowers',
        matching: { extSitesWS: 'https://warmshowers.org/1' },
        empty: { extSitesWS: '' },
      },
      {
        site: 'facebook',
        matching: { 'additionalProvidersData.facebook': { id: '1' } },
      },
      {
        site: 'twitter',
        matching: { 'additionalProvidersData.twitter': { id: '1' } },
      },
      {
        site: 'github',
        matching: { 'additionalProvidersData.github': { id: '1' } },
      },
      {
        site: 'nostr',
        matching: { nostrNpub: 'npub1qqqqqqqq' },
        empty: { nostrNpub: '' },
      },
    ];

    externalSites.forEach(({ site, matching, empty }) => {
      it(`counts only public users with ${site} filled in`, async () => {
        const users = await saveUsers(5);
        await User.updateMany(
          { _id: { $in: users.map(user => user._id) } },
          { $set: { public: true } },
        );
        await User.updateOne({ _id: users[0]._id }, {
          $set: matching,
        } as import('mongoose').UpdateQuery<StatisticsUser>);
        await User.updateOne({ _id: users[1]._id }, {
          // Distinct values keep unique indexes (nostrNpub) happy
          $set: {
            ...Object.fromEntries(
              Object.entries(matching).map(([key, value]) => [
                key,
                typeof value === 'string' ? `${value}-2` : value,
              ]),
            ),
            public: false,
          },
        } as import('mongoose').UpdateQuery<StatisticsUser>);
        if (empty) {
          await User.updateOne({ _id: users[2]._id }, {
            $set: empty,
          } as import('mongoose').UpdateQuery<StatisticsUser>);
        }

        const count = await result<number>(callback =>
          statistics.getExternalSiteCount(site, callback),
        );

        expect(count).toBe(1);
      });
    });

    it('counts only public users, and only public subscribers', async () => {
      const users = await saveUsers(4);
      await User.updateOne(
        { _id: users[0]._id },
        { $set: { public: true, newsletter: true } },
      );
      await User.updateOne(
        { _id: users[1]._id },
        { $set: { public: true, newsletter: false } },
      );
      await User.updateOne(
        { _id: users[2]._id },
        { $set: { public: false, newsletter: true } },
      );
      await User.updateOne(
        { _id: users[3]._id },
        { $set: { public: false, newsletter: false } },
      );

      expect(
        await result<number>(callback => statistics.getUsersCount(callback)),
      ).toBe(2);
      expect(
        await result<number>(callback =>
          statistics.getNewsletterSubscriptionsCount(callback),
        ),
      ).toBe(1);
    });

    it('counts unexpired meet offers and ignores host offers', async () => {
      const [saved] = await saveUsers(1);
      const offer = (extra: Record<string, unknown>) =>
        new Offer({
          location: [1, 2],
          user: saved._id,
          ...extra,
        }).save();
      await offer({ type: 'meet' });
      await offer({ type: 'meet', validUntil: new Date(Date.now() + DAY) });
      await offer({ type: 'meet', validUntil: new Date(Date.now() - DAY) });
      await offer({ type: 'host', status: 'yes' });

      expect(
        await result<number>(callback =>
          statistics.getMeetOffersCount(callback),
        ),
      ).toBe(2);
    });

    it('counts host offers per status and ignores meet offers', async () => {
      const [saved] = await saveUsers(1);
      const offer = (extra: Record<string, unknown>) =>
        new Offer({
          location: [1, 2],
          user: saved._id,
          ...extra,
        }).save();
      await offer({ type: 'host', status: 'yes' });
      await offer({ type: 'host', status: 'yes' });
      await offer({ type: 'host', status: 'maybe' });
      await offer({ type: 'host', status: 'no' });
      await offer({ type: 'host', status: 'no' });
      await offer({ type: 'host', status: 'no' });
      await offer({ type: 'meet' });

      expect(
        await result<HostingResult>(callback =>
          statistics.getHostOffersCount(callback),
        ),
      ).toEqual({ yes: 2, maybe: 1, no: 3 });
    });

    it('returns zeroed host counters when the aggregation yields nothing', async () => {
      typedStub<[unknown]>(Offer, 'aggregate').mockResolvedValue(undefined);

      expect(
        await result<HostingResult>(callback =>
          statistics.getHostOffersCount(callback),
        ),
      ).toEqual({ yes: 0, maybe: 0, no: 0 });
    });

    it('counts only users seen within the period', async () => {
      const users = await saveUsers(4);
      await User.updateOne(
        { _id: users[0]._id },
        { $set: { seen: new Date() } },
      );
      await User.updateOne(
        { _id: users[1]._id },
        { $set: { seen: new Date(Date.now() - 3 * DAY) } },
      );
      await User.updateOne(
        { _id: users[2]._id },
        { $set: { seen: new Date(Date.now() - 20 * DAY) } },
      );
      await User.updateOne({ _id: users[3]._id }, { $unset: { seen: 1 } });

      expect(
        await result<number>(callback =>
          statistics.getLastSeenStatistic({ days: 7 }, callback),
        ),
      ).toBe(2);
      expect(
        await result<number>(callback =>
          statistics.getLastSeenStatistic({ days: 30 }, callback),
        ),
      ).toBe(3);
    });

    it('returns the most spoken languages first, up to the limit', async () => {
      const users = await saveUsers(3);
      await User.updateOne(
        { _id: users[0]._id },
        { $set: { languages: ['eng', 'fin', 'deu'] } },
      );
      await User.updateOne(
        { _id: users[1]._id },
        { $set: { languages: ['eng', 'fin'] } },
      );
      await User.updateOne(
        { _id: users[2]._id },
        { $set: { languages: ['eng'] } },
      );

      expect(
        await result<LanguageResult>(callback =>
          statistics.getUserLanguagesCount(2, callback),
        ),
      ).toEqual([
        { _id: 'eng', count: 3 },
        { _id: 'fin', count: 2 },
      ]);
      expect(
        await result<LanguageResult>(callback =>
          statistics.getUserLanguagesCount(10, callback),
        ),
      ).toEqual([
        { _id: 'eng', count: 3 },
        { _id: 'fin', count: 2 },
        { _id: 'deu', count: 1 },
      ]);
    });

    it('splits recent experiences by recommendation and ignores removed ones', async () => {
      const users = await saveUsers(4);
      const old = new Date(Date.now() - 91 * DAY);
      const since = new Date(Date.now() - 90 * DAY);
      const met = { met: true, guest: false, host: false };
      await Experience.create([
        {
          userFrom: users[0]._id,
          userTo: users[1]._id,
          public: true,
          recommend: 'yes',
          created: old,
          interactions: met,
        },
        {
          userFrom: users[0]._id,
          userTo: users[2]._id,
          public: true,
          recommend: 'yes',
          interactions: met,
        },
        {
          userFrom: users[0]._id,
          userTo: users[3]._id,
          public: true,
          recommend: 'no',
          created: old,
          interactions: met,
        },
        {
          userFrom: users[1]._id,
          userTo: users[2]._id,
          public: true,
          recommend: 'no',
          interactions: met,
        },
        {
          userFrom: users[1]._id,
          userTo: users[3]._id,
          public: true,
          recommend: 'yes',
          removedAt: new Date(),
          interactions: met,
        },
      ]);

      expect(
        await result<CountResult>(callback =>
          statistics.getExperienceStatistics(since, callback),
        ),
      ).toEqual({
        total: 4,
        recommended: 2,
        notRecommended: 2,
        recent: { total: 2, recommended: 1, notRecommended: 1 },
        realLifeConnections: { total: 2, recent: 1 },
      });
    });

    it('counts each pair of members once as a real-life connection', async () => {
      const users = await saveUsers(4);
      const old = new Date(Date.now() - 91 * DAY);
      const since = new Date(Date.now() - 90 * DAY);
      const experiences = [];
      for (let from = 0; from < 4; from += 1) {
        for (let to = 0; to < 4; to += 1) {
          if (from === to) continue;
          // The pair (0, 1) only has old experiences, the others a recent one
          const isOldPair = from + to === 1;
          experiences.push({
            userFrom: users[from]._id,
            userTo: users[to]._id,
            public: true,
            recommend: 'yes' as const,
            created: isOldPair || (from === 2 && to === 3) ? old : new Date(),
            interactions: { met: true, guest: false, host: false },
          });
        }
      }
      await Experience.create(experiences);

      expect(
        (
          await result<CountResult>(callback =>
            statistics.getExperienceStatistics(since, callback),
          )
        ).realLifeConnections,
      ).toEqual({ total: 6, recent: 5 });
    });

    it('uses the latest feedback per pair, breaking ties by insertion order', async () => {
      const users = await saveUsers(2);
      const created = new Date();
      await MessageStat.create({
        firstMessageUserFrom: users[0]._id,
        firstMessageUserTo: users[1]._id,
        firstMessageCreated: created,
        firstReplyCreated: created,
      });
      for (const reference of ['yes', 'no'] as const) {
        await ReferenceThread.create({
          thread: new mongoose.Types.ObjectId(),
          userFrom: users[0]._id,
          userTo: users[1]._id,
          reference,
          created,
        });
      }

      const counts = await result<InteractionResult>(callback =>
        statistics.getMessageInteractionStatistics(
          new Date(Date.now() - DAY),
          callback,
        ),
      );

      expect(counts).toEqual({
        total: 1,
        positive: 0,
        negative: 1,
        recent: { total: 1, positive: 0, negative: 1 },
      });
    });

    it('splits recent feedback and matches it only to threads between the same members', async () => {
      const users = await saveUsers(4);
      const old = new Date(Date.now() - 91 * DAY);
      const since = new Date(Date.now() - 90 * DAY);
      const stat = (from: number, to: number) => ({
        firstMessageUserFrom: users[from]._id,
        firstMessageUserTo: users[to]._id,
        firstMessageCreated: old,
        firstReplyCreated: old,
      });
      const feedback = (
        from: number,
        to: number,
        reference: 'yes' | 'no',
        created: Date,
      ) => ({
        thread: new mongoose.Types.ObjectId(),
        userFrom: users[from]._id,
        userTo: users[to]._id,
        reference,
        created,
      });
      // Replied threads: 0 -> 1 and 3 -> 2. Threads 0 -> 2 and 3 -> 1 only
      // share one member with the feedback below
      await MessageStat.create([stat(0, 1), stat(3, 2)]);
      await ReferenceThread.create([
        feedback(0, 1, 'yes', new Date()),
        feedback(1, 0, 'no', old),
        feedback(2, 3, 'no', new Date()),
        feedback(3, 2, 'yes', old),
        feedback(0, 2, 'yes', new Date()),
        feedback(2, 1, 'no', new Date()),
        feedback(1, 3, 'yes', new Date()),
        feedback(3, 0, 'no', new Date()),
      ]);

      const counts = await result<InteractionResult>(callback =>
        statistics.getMessageInteractionStatistics(since, callback),
      );

      expect(counts).toEqual({
        total: 2,
        positive: 2,
        negative: 2,
        recent: { total: 0, positive: 1, negative: 1 },
      });
    });
  });

  describe('getPublicStatistics', () => {
    it('returns aggregated public statistics', async () => {
      const res = deferredResponse();
      statistics.getPublicStatistics({}, res);
      await res.waitForResponse();
      expect(res.statusCode).toBe(200);
      expect(res.body).toHaveProperty('total');
      expect(res.body).toHaveProperty('connections');
      expect(res.body).toHaveProperty('hosting');
      expect(res.body.connections.length).toBe(7);
      expect(
        res.body.connections.map(connection => connection.network),
      ).toContain('couchers');
      expect(
        res.body.connections.map(connection => connection.network),
      ).toContain('nostr');
      expect(res.body).toHaveProperty('newsletter');
      expect(res.body).toHaveProperty('experiences');
      expect(res.body).toHaveProperty('messageInteractions');
      expect(res.body).toHaveProperty('recentActivity');
      expect(res.headers['cache-control']).toBe('public, max-age=3600');
    });

    it('returns 400 when collecting public statistics fails', async () => {
      stubMethod(statistics, 'getUsersCount').mockImplementation(cb => {
        cb(new Error('statistics unavailable'));
      });

      const res = deferredResponse();
      statistics.getPublicStatistics({}, res);
      await res.waitForResponse();
      expect(res.statusCode).toBe(400);
    });

    it('returns 400 when an external site count fails', async () => {
      const original = statistics.getExternalSiteCount;
      statistics.getExternalSiteCount = function (site, cb) {
        if (site === 'bewelcome') {
          return cb(new Error('bewelcome count failed'));
        }
        return original.call(statistics, site, cb);
      };

      const res = deferredResponse();
      statistics.getPublicStatistics({}, res);
      await res.waitForResponse();
      statistics.getExternalSiteCount = original;
      expect(res.statusCode).toBe(400);
    });

    [
      'couchers',
      'couchsurfing',
      'warmshowers',
      'facebook',
      'github',
      'nostr',
    ].forEach(site => {
      it(`returns 400 when ${site} count fails`, async () => {
        const original = statistics.getExternalSiteCount;
        statistics.getExternalSiteCount = function (requestedSite, cb) {
          if (requestedSite === site) {
            return cb(new Error(`${site} count failed`));
          }
          return original.call(statistics, requestedSite, cb);
        };

        const res = deferredResponse();
        statistics.getPublicStatistics({}, res);
        await res.waitForResponse();
        statistics.getExternalSiteCount = original;
        expect(res.statusCode).toBe(400);
      });
    });

    it('returns 400 when newsletter count fails', async () => {
      stubMethod(
        statistics,
        'getNewsletterSubscriptionsCount',
      ).mockImplementation(cb => {
        cb(new Error('newsletter count failed'));
      });

      const res = deferredResponse();
      statistics.getPublicStatistics({}, res);
      await res.waitForResponse();
      expect(res.statusCode).toBe(400);
    });

    it('returns 400 when hosting count fails', async () => {
      stubMethod(statistics, 'getHostOffersCount').mockImplementation(cb => {
        cb(new Error('hosting count failed'));
      });

      const res = deferredResponse();
      statistics.getPublicStatistics({}, res);
      await res.waitForResponse();
      expect(res.statusCode).toBe(400);
    });

    it('returns 400 when experience statistics fail', async () => {
      stubMethod(statistics, 'getExperienceStatistics').mockImplementation(
        (since, cb) => {
          cb(new Error('experience statistics failed'));
        },
      );

      const res = deferredResponse();
      statistics.getPublicStatistics({}, res);
      await res.waitForResponse();
      expect(res.statusCode).toBe(400);
    });

    it('returns 400 when message interaction statistics fail', async () => {
      stubMethod(
        statistics,
        'getMessageInteractionStatistics',
      ).mockImplementation((since, cb) => {
        cb(new Error('message interaction statistics failed'));
      });

      const res = deferredResponse();
      statistics.getPublicStatistics({}, res);
      await res.waitForResponse();
      expect(res.statusCode).toBe(400);
      expect(res.headers['cache-control']).toBe('no-store');
    });

    it('returns 400 when recent activity statistics fail', async () => {
      stubMethod(statistics, 'getRecentActivityStatistics').mockImplementation(
        (now, cb) => {
          cb(new Error('recent activity statistics failed'));
        },
      );

      const res = deferredResponse();
      statistics.getPublicStatistics({}, res);
      await res.waitForResponse();
      expect(res.statusCode).toBe(400);
      expect(res.headers['cache-control']).toBe('no-store');
    });

    it('reuses a successful response for one hour', async () => {
      const firstResponse = deferredResponse();
      statistics.getPublicStatistics({}, firstResponse);
      await firstResponse.waitForResponse();

      const getUsersCount = vi.spyOn(statistics, 'getUsersCount');
      const cachedResponse = deferredResponse();
      statistics.getPublicStatistics({}, cachedResponse);
      await cachedResponse.waitForResponse();

      expect(getUsersCount).not.toHaveBeenCalled();
      expect(cachedResponse.body).toEqual(firstResponse.body);
      expect(cachedResponse.headers['cache-control']).toBe(
        'public, max-age=3600',
      );
    });

    it('refreshes an expired cached response', async () => {
      const firstResponse = deferredResponse();
      statistics.getPublicStatistics({}, firstResponse);
      await firstResponse.waitForResponse();

      const afterCacheExpiry = Date.now() + 60 * 60 * 1000 + 1;
      stubMethod(Date, 'now').mockReturnValue(afterCacheExpiry);
      const getUsersCount = vi.spyOn(statistics, 'getUsersCount');
      const refreshedResponse = deferredResponse();
      statistics.getPublicStatistics({}, refreshedResponse);
      await refreshedResponse.waitForResponse();

      expect(getUsersCount).toHaveBeenCalledTimes(1);
      expect(refreshedResponse.statusCode).toBe(200);
    });

    it('serves the cache until exactly one hour after it was filled', async () => {
      const start = Date.now();
      const now = stubMethod(Date, 'now').mockReturnValue(start);
      const first = deferredResponse();
      statistics.getPublicStatistics({}, first);
      await first.waitForResponse();

      const getUsersCount = vi.spyOn(statistics, 'getUsersCount');
      now.mockReturnValue(start + 60 * 60 * 1000 - 1);
      const cached = deferredResponse();
      statistics.getPublicStatistics({}, cached);
      await cached.waitForResponse();
      expect(getUsersCount).not.toHaveBeenCalled();

      now.mockReturnValue(start + 60 * 60 * 1000);
      const refreshed = deferredResponse();
      statistics.getPublicStatistics({}, refreshed);
      await refreshed.waitForResponse();
      expect(getUsersCount).toHaveBeenCalledTimes(1);
      expect(refreshed.headers['cache-control']).toBe('public, max-age=3600');
    });

    it('computes percentages from the member total', async () => {
      stubMethod(statistics, 'getUsersCount').mockImplementation(cb =>
        cb(null, 8),
      );
      stubMethod(
        statistics,
        'getNewsletterSubscriptionsCount',
      ).mockImplementation(cb => cb(null, 2));
      stubMethod(statistics, 'getExternalSiteCount').mockImplementation(
        (site, cb) => cb(null, 1),
      );
      stubMethod(statistics, 'getHostOffersCount').mockImplementation(cb =>
        cb(null, { yes: 1, maybe: 2, no: 4 }),
      );

      const res = deferredResponse();
      statistics.getPublicStatistics({}, res);
      await res.waitForResponse();

      expect(res.body.newsletter).toEqual({ count: 2, percentage: 25 });
      expect(res.body.connections[0]).toEqual({
        network: 'bewelcome',
        count: 1,
        percentage: 12.5,
      });
      expect(res.body.hosting).toEqual({
        total: 3,
        percentage: 38,
        yes: 1,
        yesPercentage: 33,
        maybe: 2,
        maybePercentage: 67,
      });
    });

    it('responds with the validation message when collecting fails', async () => {
      stubMethod(
        statistics,
        'getNewsletterSubscriptionsCount',
      ).mockImplementation(cb => {
        cb(
          Object.assign(new Error('boom'), {
            errors: { field: { message: 'Field is invalid.' } },
          }),
        );
      });
      const failing = deferredResponse();
      statistics.getPublicStatistics({}, failing);
      await failing.waitForResponse();
      expect(failing.statusCode).toBe(400);
      expect(failing.body.message).toBe('Field is invalid.');
      expect(failing.headers['cache-control']).toBe('no-store');
    });

    it('responds with the default message for errors without details', async () => {
      stubMethod(statistics, 'getUsersCount').mockImplementation(cb => {
        cb(new Error('statistics unavailable'));
      });
      const failing = deferredResponse();
      statistics.getPublicStatistics({}, failing);
      await failing.waitForResponse();
      expect(failing.body.message).toBe(
        'Snap! Something went wrong. If this keeps happening, please contact us.',
      );
    });

    it('returns zeroed hosting stats when there are no host offers', async () => {
      const res = deferredResponse();
      statistics.getPublicStatistics({}, res);
      await res.waitForResponse();
      expect(res.statusCode).toBe(200);
      expect(res.body.hosting.total).toBe(0);
      expect(res.body.hosting.yes).toBe(0);
      expect(res.body.hosting.maybe).toBe(0);
    });
  });

  describe('collectStatistics', () => {
    it('rejects missing stats payload', async () => {
      const stat = stubMethod(statService, 'stat');
      const res = deferredResponse();
      statistics.collectStatistics(
        { body: { collection: 'mobileAppInit' } },
        res,
      );
      await res.waitForResponse();
      expect(res.statusCode).toBe(400);
      expect(res.sendCount).toBe(1);
      expect(res.headers['x-tr-update-needed']).toContain('update');
      expect(stat).not.toHaveBeenCalled();
    });

    it('rejects an invalid collection', async () => {
      const stat = stubMethod(statService, 'stat');
      const res = deferredResponse();
      statistics.collectStatistics(
        { body: { stats: { version: '1.0.0' }, collection: 'invalid' } },
        res,
      );
      await res.waitForResponse();
      expect(res.statusCode).toBe(400);
      expect(res.sendCount).toBe(1);
      expect(res.headers['x-tr-update-needed']).toContain('update');
      expect(stat).not.toHaveBeenCalled();
    });

    it('rejects a missing collection', async () => {
      const stat = stubMethod(statService, 'stat');
      const res = deferredResponse();
      statistics.collectStatistics(
        { body: { stats: { version: '1.0.0' } } },
        res,
      );
      await res.waitForResponse();
      expect(res.statusCode).toBe(400);
      expect(res.body.message).toBe('Missing or invalid `collection`.');
      expect(res.sendCount).toBe(1);
      expect(res.headers['x-tr-update-needed']).toContain('update');
      expect(stat).not.toHaveBeenCalled();
    });

    it('accepts a current mobile app version', async () => {
      const stat = stubMethod(statService, 'stat').mockImplementation(
        (stats, cb) => {
          cb();
        },
      );
      const res = deferredResponse();
      statistics.collectStatistics(
        {
          body: {
            collection: 'mobileAppInit',
            stats: { version: '1.0.0', os: 'android' },
          },
        },
        res,
      );
      await res.waitForResponse();
      expect(res.statusCode).toBe(200);
      expect(res.body.message).toBe('OK');
      expect(res.sendCount).toBe(1);
      expect(stat).toHaveBeenCalledTimes(1);
      expect(stat.mock.calls[0][0].namespace).toBe('mobileAppInit');
      expect(stat.mock.calls[0][0].counts.count).toBe(1);
      expect(stat.mock.calls[0][0].tags.version).toBe('1.0.0');
      expect(stat.mock.calls[0][0].tags.deviceYearClass).toBe('unknown');
      expect(stat.mock.calls[0][0].meta.os).toBe('android');
      expect(stat.mock.calls[0][0].meta.expoVersion).toBe('unknown');
    });

    it('rejects a missing or non-object stats payload with an explanation', async () => {
      const stat = stubMethod(statService, 'stat');
      const inherited = Object.assign(
        Object.create({ stats: { version: '1.0.0' } }),
        { collection: 'mobileAppInit' },
      );
      const bodies: Array<object | undefined> = [
        undefined,
        { collection: 'mobileAppInit' },
        { collection: 'mobileAppInit', stats: undefined },
        { collection: 'mobileAppInit', stats: null },
        { collection: 'mobileAppInit', stats: '1.0.0' },
        inherited,
      ];
      for (const body of bodies) {
        const res = deferredResponse();
        statistics.collectStatistics({ body }, res);
        await res.waitForResponse();
        expect(res.statusCode).toBe(400);
        expect(res.body.message).toBe('Missing or invalid `stats`.');
        expect(res.headers['x-tr-update-needed']).toBe(
          'You should update Trustroots app or otherwise it will not continue functioning.',
        );
      }
      expect(stat).not.toHaveBeenCalled();
    });

    it('rejects an invalid collection with an explanation', async () => {
      stubMethod(statService, 'stat');
      for (const collection of ['invalid', '', undefined, null]) {
        const res = deferredResponse();
        statistics.collectStatistics(
          { body: { collection, stats: { version: '1.0.0' } } },
          res,
        );
        await res.waitForResponse();
        expect(res.statusCode).toBe(400);
        expect(res.body.message).toBe('Missing or invalid `collection`.');
      }
    });

    it('records every submitted stat and defaults the missing ones to unknown', async () => {
      const stat = stubMethod(statService, 'stat').mockImplementation(
        (stats, cb) => {
          cb();
        },
      );
      const full = deferredResponse();
      statistics.collectStatistics(
        {
          body: {
            collection: 'mobileAppInit',
            stats: {
              version: '2.3.4',
              deviceYearClass: 2012,
              os: 'android',
              expoVersion: '49.0.0',
            },
          },
        },
        full,
      );
      await full.waitForResponse();
      const empty = deferredResponse();
      statistics.collectStatistics(
        { body: { collection: 'mobileAppInit', stats: {} } },
        empty,
      );
      await empty.waitForResponse();

      expect(stat.mock.calls[0][0]).toEqual({
        namespace: 'mobileAppInit',
        counts: { count: 1 },
        tags: { version: '2.3.4', deviceYearClass: '2012' },
        meta: { os: 'android', expoVersion: '49.0.0' },
      });
      expect(stat.mock.calls[1][0]).toEqual({
        namespace: 'mobileAppInit',
        counts: { count: 1 },
        tags: { version: 'unknown', deviceYearClass: 'unknown' },
        meta: { os: 'unknown', expoVersion: 'unknown' },
      });
      expect(empty.statusCode).toBe(200);
      expect(empty.body.message).toBe('OK');
      expect(empty.headers['x-tr-update-needed']).toBeUndefined();
    });

    it('asks outdated mobile apps to update', async () => {
      stubMethod(statService, 'stat').mockImplementation((stats, cb) => {
        cb();
      });
      const res = deferredResponse();
      statistics.collectStatistics(
        {
          body: {
            collection: 'mobileAppInit',
            stats: { version: '0.5.0', os: 'ios' },
          },
        },
        res,
      );
      await res.waitForResponse();
      expect(res.statusCode).toBe(200);
      expect(res.body.message).toContain('update');
      expect(res.sendCount).toBe(1);
      expect(res.headers['x-tr-update-needed']).toContain('update');
    });
  });
});
