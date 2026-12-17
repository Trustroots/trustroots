import { expect, vi } from 'vitest';
import { stubMethod } from '../../../../testutils/server/mocks.mts';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import request from 'supertest';
import winston from 'winston';
import type { Request, Response } from 'express';
import express from '../../../../config/lib/express.mts';
import * as utils from '../../../../testutils/server/data.server.testutil.mts';
import type {
  Credentials,
  UserModel,
  UserRecord,
} from '../../../../testutils/server/model-contracts.mts';
import type { AccountActivityEventType } from '../../shared/account-activity.ts';

const User = mongoose.model<UserRecord, UserModel>('User');
const AccountActivity = mongoose.model<{
  _id: string;
  user: mongoose.Types.ObjectId;
  eventType: AccountActivityEventType;
  createdAt: Date;
}>('AccountActivity');

describe('Member account activity', function () {
  let app: Awaited<ReturnType<typeof express.init>>;
  let recordActivity: typeof import('../../server/services/account-activity.server.service.mts').recordActivity;
  let listActivity: typeof import('../../server/controllers/users.activity.server.controller.mts').list;

  before(async function () {
    app = await express.init(mongoose.connection);
    ({ recordActivity } =
      await import('../../server/services/account-activity.server.service.mts'));
    ({ list: listActivity } =
      await import('../../server/controllers/users.activity.server.controller.mts'));
  });

  afterEach(utils.clearDatabase);
  afterEach(() => vi.restoreAllMocks());

  async function createMember(username: string) {
    const credentials = {
      username,
      password: 'ExamplePassword123!',
    };
    const user = await new User({
      ...credentials,
      firstName: 'Example',
      lastName: 'Member',
      email: `${username}@example.test`,
      provider: 'local',
      roles: ['user'],
      public: true,
    }).save();
    return { credentials, user };
  }

  async function signedInAgent(credentials: Credentials) {
    const agent = request.agent(app);
    await agent.post('/api/auth/signin').send(credentials).expect(200);
    await agent.get('/api/auth/sessions').expect(200);
    return agent;
  }

  function responseStub() {
    const res = {} as Pick<
      Response,
      'set' | 'vary' | 'sendStatus' | 'status' | 'json'
    >;
    res.set = vi.fn().mockReturnValue(res);
    res.vary = vi.fn().mockReturnValue(res);
    const sendStatus = vi.fn().mockReturnValue(res);
    const status = vi.fn().mockReturnValue(res);
    res.sendStatus = sendStatus;
    res.status = status;
    res.json = vi.fn().mockReturnValue(res);
    return { res, sendStatus, status };
  }

  it('rejects anonymous and oversized direct controller requests', async function () {
    const anonymousResponse = responseStub();
    await listActivity(
      { query: {} as Request['query'] },
      anonymousResponse.res as Response,
      vi.fn(),
    );
    expect(
      anonymousResponse.sendStatus.mock.calls.map(args => args.slice(0, 1)),
    ).toContainEqual([403]);

    const oversizedResponse = responseStub();
    await listActivity(
      {
        user: { _id: new mongoose.Types.ObjectId() },
        query: { limit: '51' } as Request['query'],
      },
      oversizedResponse.res as Response,
      vi.fn(),
    );
    expect(
      oversizedResponse.status.mock.calls.map(args => args.slice(0, 1)),
    ).toContainEqual([400]);

    const arrayCursorResponse = responseStub();
    await listActivity(
      {
        user: { _id: new mongoose.Types.ObjectId() },
        query: { cursor: ['not-a-cursor'] } as Request['query'],
      },
      arrayCursorResponse.res as Response,
      vi.fn(),
    );
    expect(
      arrayCursorResponse.status.mock.calls.map(args => args.slice(0, 1)),
    ).toContainEqual([400]);

    const numericCursorByteStrings = [
      ...Buffer.from(
        JSON.stringify({
          createdAt: new Date().toISOString(),
          id: 'cursor-id',
        }),
      ),
    ].map(String);
    const numericCursorResponse = responseStub();
    await listActivity(
      {
        user: { _id: new mongoose.Types.ObjectId() },
        query: { cursor: numericCursorByteStrings },
      },
      numericCursorResponse.res as Response,
      vi.fn(),
    );
    expect(
      numericCursorResponse.status.mock.calls.map(args => args.slice(0, 1)),
    ).toContainEqual([400]);
  });

  it('returns only the signed-in member’s redacted activity with no-store headers', async function () {
    const memberA = await createMember('activitymembera');
    const memberB = await createMember('activitymemberb');
    const agentA = await signedInAgent(memberA.credentials);
    const agentB = await signedInAgent(memberB.credentials);
    assert.equal(
      await AccountActivity.countDocuments({
        user: memberA.user._id,
        eventType: 'session_created',
      }),
      1,
    );
    await AccountActivity.deleteMany({});
    await AccountActivity.create([
      {
        _id: 'activity-a',
        user: memberA.user._id,
        eventType: 'password_changed',
        createdAt: new Date(),
      },
      {
        _id: 'activity-expired',
        user: memberA.user._id,
        eventType: 'password_reset',
        createdAt: new Date(Date.now() - 91 * 24 * 60 * 60 * 1000),
      },
      {
        _id: 'activity-retained',
        user: memberA.user._id,
        eventType: 'password_reset',
        createdAt: new Date(Date.now() - 89 * 24 * 60 * 60 * 1000),
      },
      {
        _id: 'activity-b',
        user: memberB.user._id,
        eventType: 'email_changed',
        createdAt: new Date(),
      },
    ]);

    const activityFind = vi.spyOn(AccountActivity, 'find');
    const response = await agentA.get('/api/users/activity').expect(200);
    assert.equal(response.headers['cache-control'], 'no-store');
    assert.match(response.headers.vary, /Cookie/);
    assert.deepEqual(
      response.body.events.map(
        (event: { eventType: AccountActivityEventType }) => event.eventType,
      ),
      ['password_changed', 'password_reset'],
    );
    assert.deepEqual(Object.keys(response.body.events[0]).sort(), [
      'createdAt',
      'eventType',
    ]);
    assert.equal(JSON.stringify(response.body).includes('activity-a'), false);
    assert.deepEqual(activityFind.mock.results[0].value.projection(), {
      _id: 1,
      eventType: 1,
      createdAt: 1,
    });
    assert.deepEqual(activityFind.mock.results[0].value.getOptions().sort, {
      createdAt: -1,
      _id: -1,
    });
    assert.equal(activityFind.mock.results[0].value.getOptions().limit, 21);
    assert.equal(
      response.body.events.some(
        (event: { createdAt: string }) =>
          new Date(event.createdAt).getTime() <
          Date.now() - 90 * 24 * 60 * 60 * 1000,
      ),
      false,
    );
    assert.equal(
      JSON.stringify(response.body).includes(memberB.user.id),
      false,
    );

    const otherResponse = await agentB.get('/api/users/activity').expect(200);
    assert.deepEqual(
      otherResponse.body.events.map(
        (event: { eventType: AccountActivityEventType }) => event.eventType,
      ),
      ['email_changed'],
    );
    const anonymous = await request(app).get('/api/users/activity').expect(403);
    assert.equal(anonymous.headers['cache-control'], 'no-store');
    const invalidLimit = await agentA
      .get('/api/users/activity?limit=0')
      .expect(400);
    assert.deepEqual(invalidLimit.body, {
      message: 'Invalid activity page size.',
    });
  });

  it('records a completed sign-out for the signed-in member', async function () {
    const member = await createMember('activitysignout');
    const agent = await signedInAgent(member.credentials);

    await agent
      .post('/api/auth/signout')
      .set('X-Trustroots-Request', '1')
      .expect(302);
    assert.equal(
      await AccountActivity.countDocuments({
        user: member.user._id,
        eventType: 'session_revoked',
      }),
      1,
    );
  });

  it('uses opaque stable cursors and bounds each page at 50 entries', async function () {
    const member = await createMember('activitypages');
    const agent = await signedInAgent(member.credentials);
    await AccountActivity.deleteMany({});
    const createdAt = Date.now() - 10000;
    await AccountActivity.create(
      [1, 2, 3].map(index => ({
        _id: `page-${index}`,
        user: member.user._id,
        eventType: 'password_changed' as const,
        createdAt: new Date(createdAt + index * 1000),
      })),
    );

    const firstPage = await agent
      .get('/api/users/activity?limit=2')
      .expect(200);
    assert.equal(firstPage.body.events.length, 2);
    assert.equal(typeof firstPage.body.nextCursor, 'string');
    assert.equal(firstPage.body.nextCursor.includes('page-'), false);
    assert.deepEqual(
      firstPage.body.events.map((event: { createdAt: string }) =>
        new Date(event.createdAt).getTime(),
      ),
      [createdAt + 3000, createdAt + 2000],
    );
    const secondPage = await agent
      .get('/api/users/activity')
      .query({ limit: 2, cursor: firstPage.body.nextCursor })
      .expect(200);
    assert.equal(secondPage.body.events.length, 1);
    assert.equal(secondPage.body.nextCursor, null);
    assert.equal(
      new Set(
        [...firstPage.body.events, ...secondPage.body.events].map(
          (event: { createdAt: string }) => new Date(event.createdAt).getTime(),
        ),
      ).size,
      3,
    );
    const exactlyFullPage = await agent
      .get('/api/users/activity?limit=3')
      .expect(200);
    assert.equal(exactlyFullPage.body.events.length, 3);
    assert.equal(exactlyFullPage.body.nextCursor, null);
    const oneItemPage = await agent
      .get('/api/users/activity?limit=1')
      .expect(200);
    assert.equal(oneItemPage.body.events.length, 1);
    assert.equal(typeof oneItemPage.body.nextCursor, 'string');
    const boundedPage = await agent
      .get('/api/users/activity?limit=50')
      .expect(200);
    assert.ok(boundedPage.body.events.length <= 50);
    const clamped = await agent.get('/api/users/activity?limit=51').expect(200);
    assert.ok(clamped.body.events.length <= 50);
    const malformedCursor = await agent
      .get('/api/users/activity?cursor=invalid')
      .expect(400);
    assert.deepEqual(malformedCursor.body, {
      message: 'Invalid activity cursor.',
    });
    const invalidCursor = Buffer.from(
      JSON.stringify({ createdAt: 'not-a-date', id: 'page-id' }),
    ).toString('base64url');
    await agent
      .get('/api/users/activity')
      .query({ cursor: invalidCursor })
      .expect(400);
    const oversizedIdentifier = Buffer.from(
      JSON.stringify({
        createdAt: new Date().toISOString(),
        id: 'x'.repeat(129),
      }),
    ).toString('base64url');
    await agent
      .get('/api/users/activity')
      .query({ cursor: oversizedIdentifier })
      .expect(400);
    const boundaryIdentifier = Buffer.from(
      JSON.stringify({
        createdAt: new Date().toISOString(),
        id: 'x'.repeat(128),
      }),
    ).toString('base64url');
    await agent
      .get('/api/users/activity')
      .query({ cursor: boundaryIdentifier })
      .expect(200);
    for (const id of ['', 42]) {
      const invalidIdentifierType = Buffer.from(
        JSON.stringify({ createdAt: new Date().toISOString(), id }),
      ).toString('base64url');
      await agent
        .get('/api/users/activity')
        .query({ cursor: invalidIdentifierType })
        .expect(400);
    }
    await agent
      .get(`/api/users/activity?cursor=${'x'.repeat(513)}`)
      .expect(400);
    const exactLimitCursor = Buffer.from(
      JSON.stringify({
        createdAt: new Date().toISOString(),
        id: 'boundary',
      }).padEnd(384, ' '),
    ).toString('base64url');
    assert.equal(exactLimitCursor.length, 512);
    await agent
      .get('/api/users/activity')
      .query({ cursor: exactLimitCursor })
      .expect(200);
    const paddedOversizedCursor = Buffer.from(
      JSON.stringify({
        createdAt: new Date().toISOString(),
        id: 'boundary',
      }).padEnd(387, ' '),
    ).toString('base64url');
    assert.equal(paddedOversizedCursor.length, 516);
    await agent
      .get('/api/users/activity')
      .query({ cursor: paddedOversizedCursor })
      .expect(400);
    const numericCursorBytes = [
      ...Buffer.from(
        JSON.stringify({
          createdAt: new Date().toISOString(),
          id: 'page-id',
        }),
      ),
    ];
    await agent
      .get('/api/users/activity')
      .query({ cursor: numericCursorBytes })
      .expect(400);
    await agent.get('/api/users/activity?limit=abc').expect(400);
  });

  it('forwards storage errors to the application error handler', async function () {
    const member = await createMember('activitystorageerror');
    const agent = await signedInAgent(member.credentials);
    const query = {
      sort: () => query,
      limit: () => query,
      select: () => query,
      lean: () => query,
      exec: async () => {
        throw new Error('temporary storage failure');
      },
    };
    stubMethod(AccountActivity, 'find').mockReturnValue(query as never);

    await agent.get('/api/users/activity').expect(500);

    const controllerError = new Error('controller storage failure');
    const failingQuery = {
      sort: () => failingQuery,
      limit: () => failingQuery,
      select: () => failingQuery,
      lean: () => failingQuery,
      exec: async () => {
        throw controllerError;
      },
    };
    vi.restoreAllMocks();
    stubMethod(AccountActivity, 'find').mockReturnValue(failingQuery as never);
    const response = responseStub();
    const next = vi.fn();
    await listActivity(
      {
        user: { _id: new mongoose.Types.ObjectId() },
        query: {} as Request['query'],
      },
      response.res as Response,
      next,
    );
    expect(next).toHaveBeenCalledExactlyOnceWith(controllerError);
  });

  it('retries storage once immediately with the same event identifier and creates retention indexes', async function () {
    const log = stubMethod(winston, 'log');
    let attempts = 0;
    const identifiers: unknown[] = [];
    stubMethod(AccountActivity, 'updateOne').mockImplementation(filter => {
      attempts += 1;
      identifiers.push((filter as unknown as { _id: string })._id);
      if (attempts < 2) throw new Error('temporary storage failure');
      return Promise.resolve({ upsertedCount: 1 }) as never;
    });
    const recorded = await recordActivity({
      userId: new mongoose.Types.ObjectId(),
      eventType: 'password_changed',
      eventId: 'stable-retry-event',
    });
    assert.equal(recorded, true);
    assert.equal(attempts, 2);
    assert.deepEqual(identifiers, ['stable-retry-event', 'stable-retry-event']);
    expect(log).not.toHaveBeenCalled();

    const indexes = AccountActivity.schema.indexes();
    assert.ok(
      indexes.some(
        ([fields, options]) =>
          fields.createdAt === 1 && options.expireAfterSeconds === 7776000,
      ),
    );
    assert.ok(
      indexes.some(
        ([fields]) =>
          fields.user === 1 && fields.createdAt === -1 && fields._id === -1,
      ),
    );
  });

  for (const [failure, errorCategory] of [
    [
      Object.assign(new Error('temporary storage failure'), { code: 1234 }),
      'database-1234',
    ],
    [null, 'storage-error'],
  ]) {
    it(`logs a redacted ${errorCategory} once after exhausting both writes`, async function () {
      const log = stubMethod(winston, 'log');
      const write = stubMethod(AccountActivity, 'updateOne').mockImplementation(
        () => {
          throw failure;
        },
      );
      const recorded = await recordActivity({
        userId: new mongoose.Types.ObjectId(),
        eventType: 'password_changed',
        eventId: 'failed-retry-event',
      });

      assert.equal(recorded, false);
      expect(write).toHaveBeenCalledTimes(2);
      assert.deepEqual(log.mock.calls[0], [
        'error',
        'Account activity recording failed.',
        { eventType: 'password_changed', errorCategory },
      ]);
      assert.ok(
        write.mock.invocationCallOrder[1] < log.mock.invocationCallOrder[0],
      );
    });
  }
});
