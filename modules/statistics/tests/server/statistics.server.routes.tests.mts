import { expect } from 'vitest';
import request from 'supertest';
import mongoose from 'mongoose';
import express from './../../../../config/lib/express.mts';
import * as utils from '../../../../testutils/server/data.server.testutil.mts';
import statistics from './../../server/controllers/statistics.server.controller.mts';
const Offer = mongoose.model('Offer');
const Experience = mongoose.model('Experience');
const MessageStat = mongoose.model('MessageStat');
const ReferenceThread = mongoose.model('ReferenceThread');
const validNpub =
  'npub1qqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqzqujme';
const differentNpub =
  'npub1zyg3zyg3zyg3zyg3zyg3zyg3zyg3zyg3zyg3zyg3zyg3zyg3zygse4sl3h';
type PublicStatistics = {
  total: number;
  connections: Array<{ count: number; percentage: number }>;
  hosting: {
    total: number;
    percentage: number;
    maybe: number;
    maybePercentage: number;
    yes: number;
    yesPercentage: number;
  };
  newsletter: { count: number; percentage: number };
  experiences: Record<string, unknown>;
  messageInteractions: Record<string, unknown>;
  recentActivity: {
    signups: { past24Hours: number; past7Days: number };
    threads: { past24Hours: number; past7Days: number };
    messages: { past24Hours: number; past7Days: number };
  };
};
function assertStats(stats: PublicStatistics) {
  expect(stats.total).toBe(4);
  expect(stats.connections).toHaveLength(7);
  stats.connections.map(connection => {
    expect(connection.count).toBe(2);
    expect(connection.percentage).toBe(50);
  });
  expect(stats.hosting.total).toBe(2);
  expect(stats.hosting.percentage).toBe(50);
  expect(stats.hosting.maybe).toBe(1);
  expect(stats.hosting.maybePercentage).toBe(50);
  expect(stats.hosting.yes).toBe(1);
  expect(stats.hosting.yesPercentage).toBe(50);
  expect(stats.newsletter.count).toBe(2);
  expect(stats.newsletter.percentage).toBe(50);
  expect(stats.experiences).toEqual({
    total: 5,
    recommended: 2,
    notRecommended: 2,
    recent: {
      total: 4,
      recommended: 2,
      notRecommended: 1,
    },
    realLifeConnections: {
      total: 2,
      recent: 2,
    },
  });
  expect(stats.messageInteractions).toEqual({
    total: 2,
    positive: 2,
    negative: 1,
    recent: {
      total: 1,
      positive: 1,
      negative: 1,
    },
  });
  expect(stats.recentActivity).toEqual({
    signups: { past24Hours: 5, past7Days: 5 },
    threads: { past24Hours: 2, past7Days: 2 },
    messages: { past24Hours: 0, past7Days: 0 },
  });
}

/**
 * Statistics routes tests
 */
describe('Statistics CRUD tests', () => {
  let app: import('../../../../testutils/server/model-contracts.mts').TestExpressApp;
  let agent: import('../../../../testutils/server/model-contracts.mts').TestAgent;
  before(async function () {
    app = await express.init(mongoose.connection);
    agent = request.agent(app);
  });
  describe('Reading statistics', async () => {
    let users;

    // Not belonging to any network
    const _usersPublic1 = utils.generateUsers(2, {
      public: true,
    });

    // Belonging to networks
    const _usersPublic2 = utils.generateUsers(2, {
      public: true,
      newsletter: true,
      extSitesCouchers: 'username',
      extSitesCS: 'username',
      extSitesBW: 'username',
      extSitesWS: '12312312',
      additionalProvidersData: {
        facebook: {
          username: 'username',
        },
        twitter: {
          username: 'username',
        },
        github: {
          username: 'username',
        },
      },
    } as never);
    Object.assign(_usersPublic2[0], { nostrNpub: validNpub });
    Object.assign(_usersPublic2[1], { nostrNpub: differentNpub });
    const _usersPrivate = utils.generateUsers(1, {
      public: false,
      newsletter: true,
      extSitesCS: 'nonpublic',
      extSitesBW: 'nonpublic',
      extSitesWS: '12312312',
      additionalProvidersData: {
        facebook: {
          username: 'username',
        },
        twitter: {
          username: 'username',
        },
        github: {
          username: 'username',
        },
      },
    } as never);
    const _users = [..._usersPublic1, ..._usersPublic2, ..._usersPrivate];
    _users.forEach(user => {
      Object.assign(user, { created: new Date() });
    });

    // Save database contents just once because we're not modifying anything between tests
    before(async () => {
      statistics.clearPublicStatisticsCache();
      users = await utils.saveUsers(_users);

      // @TODO: add via test utils
      const offer = {
        description: '',
        location: [52.498981209298776, 13.418329954147339],
        locationFuzzy: [52.50155039101136, 13.42255019882177],
        maxGuests: 1,
        noOfferDescription: '',
        type: 'host',
        updated: new Date(),
      };
      await new Offer({
        ...offer,
        status: 'yes',
        user: users[0]._id,
      }).save();
      await new Offer({
        ...offer,
        status: 'maybe',
        user: users[1]._id,
      }).save();
      await new Offer({
        ...offer,
        status: 'no',
        user: users[2]._id,
      }).save();
      await Experience.create([
        {
          userFrom: users[0]._id,
          userTo: users[1]._id,
          public: true,
          recommend: 'yes',
          interactions: {
            met: true,
            guest: false,
            host: false,
          },
        },
        {
          userFrom: users[1]._id,
          userTo: users[0]._id,
          public: true,
          recommend: 'no',
          interactions: {
            met: true,
            guest: false,
            host: false,
          },
        },
        {
          userFrom: users[1]._id,
          userTo: users[2]._id,
          public: true,
          recommend: 'unknown',
          interactions: {
            met: false,
            guest: false,
            host: true,
          },
        },
        {
          userFrom: users[2]._id,
          userTo: users[3]._id,
          public: true,
          created: new Date(Date.now() - 91 * 24 * 60 * 60 * 1000),
          recommend: 'no',
          interactions: {
            met: true,
            guest: false,
            host: false,
          },
        },
        {
          userFrom: users[3]._id,
          userTo: users[0]._id,
          public: false,
          recommend: 'yes',
          interactions: {
            met: true,
            guest: false,
            host: false,
          },
        },
      ]);
      const oldDate = new Date(Date.now() - 91 * 24 * 60 * 60 * 1000);
      const recentDate = new Date();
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
    });
    after(() => {
      statistics.clearPublicStatisticsCache();
      return utils.clearDatabase();
    });
    it('should be able to read statistics when not logged in', async () => {
      const { body } = await agent.get('/api/statistics').expect(200);
      assertStats(body);
    });
  });
  describe('Writing statistics', () => {
    after(utils.clearDatabase);
    it('should be able to write to statistics endpoint', async () => {
      const { body, headers } = await agent
        .post('/api/statistics')
        .send({
          collection: 'mobileAppInit',
          stats: {
            version: '1.0.0',
            deviceYearClass: '2015',
            expoVersion: '21.0.0',
            os: 'android',
          },
        })
        .expect(200);
      expect(body.message).toBe('OK');
      expect(headers).not.toHaveProperty('x-tr-update-needed');
    });
    it('should return update header with invalid collection value', async () => {
      const { body, headers } = await agent
        .post('/api/statistics')
        .send({
          collection: 'WRONG',
          stats: {
            version: '1.0.0',
            deviceYearClass: '2015',
            expoVersion: '21.0.0',
            os: 'android',
          },
        })
        .expect(400);
      expect(body.message).toBe('Missing or invalid `collection`.');
      expect(headers).toHaveProperty('x-tr-update-needed');
      expect(headers['x-tr-update-needed']).toBe(
        'You should update Trustroots app or otherwise it will not continue functioning.',
      );
    });
    it('should return update header with old app version', async () => {
      const { body, headers } = await agent
        .post('/api/statistics')
        .send({
          collection: 'mobileAppInit',
          stats: {
            version: '0.1.0',
            deviceYearClass: '2015',
            expoVersion: '21.0.0',
            os: 'android',
          },
        })
        .expect(200);
      expect(body.message).toBe(
        'You should update Trustroots app or otherwise it will not continue functioning.',
      );
      expect(headers).toHaveProperty('x-tr-update-needed');
      expect(headers['x-tr-update-needed']).toBe(
        'You should update Trustroots app or otherwise it will not continue functioning.',
      );
    });
  });
});
