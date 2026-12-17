import { expect, vi, type Mock } from 'vitest';
import { stubMethod } from '../../../../testutils/server/mocks.mts';
import mongoose from 'mongoose';
import adminDashboard from './../../server/controllers/admin.dashboard.server.controller.mts';
import type {
  ExperienceModel,
  ExperienceRecord,
  MessageModel,
  MessageRecord,
  ReferenceThreadModel,
  ReferenceThreadRecord,
  TestQuery,
  UserRecord,
} from '../../../../testutils/server/model-contracts.mts';

const Experience: ExperienceModel =
  mongoose.model<ExperienceRecord>('Experience');
const Message: MessageModel = mongoose.model<MessageRecord>('Message');
const ReferenceThread: ReferenceThreadModel =
  mongoose.model<ReferenceThreadRecord>('ReferenceThread');
const User = mongoose.model<UserRecord>('User');

type DashboardNegativeExperience = {
  _id: import('mongoose').Types.ObjectId;
  recommend: 'no';
};
type DashboardThreadVote = {
  _id: import('mongoose').Types.ObjectId;
  reference: 'no';
};
type Messenger = {
  _id: import('mongoose').Types.ObjectId;
  displayName: string;
  username: string;
};
type MessageCount = {
  _id: import('mongoose').Types.ObjectId | null;
  messageCount: number;
};
type DashboardFilter = {
  recommend: 'no';
  removedAt: { $exists: false };
};
type DashboardQuery<T> = TestQuery<T> & {
  select(...args: unknown[]): DashboardQuery<T>;
};
type QueryStub<TFilter, TResult> = Mock<
  (...args: [filter: TFilter]) => DashboardQuery<TResult>
>;

function dashboardQuery<T>(result: T): DashboardQuery<T> {
  const query: DashboardQuery<T> = {
    sort: () => query,
    limit: () => query,
    populate: () => query,
    select: () => query,
    exec: async () => result,
  };
  return query;
}

function stubAggregate(result: MessageCount[] | null, error?: Error) {
  const query = dashboardQuery(result);
  const exec = stubMethod(query, 'exec');
  if (error) exec.mockRejectedValue(error);
  else exec.mockResolvedValue(result);
  const aggregate = stubMethod(Message, 'aggregate') as unknown as Mock<
    (
      ...args: [pipeline: import('mongoose').PipelineStage[]]
    ) => DashboardQuery<MessageCount[] | null>
  >;
  aggregate.mockReturnValue(query);
  return aggregate;
}

function stubUserFind(result: Messenger[]) {
  const query = dashboardQuery(result);
  const find = stubMethod(User, 'find') as unknown as QueryStub<
    Record<string, unknown>,
    Messenger[]
  >;
  find.mockReturnValue(query);
  return find;
}

function stubThreadFind(result: DashboardThreadVote[] | null) {
  const query = dashboardQuery(result);
  const find = stubMethod(ReferenceThread, 'find') as unknown as QueryStub<
    Record<string, unknown>,
    DashboardThreadVote[] | null
  >;
  find.mockReturnValue(query);
  return find;
}

type DashboardBody = Record<string, object | string | boolean>;
type DashboardResponse = {
  statusCode: number;
  body: DashboardBody | null;
  status(code: number): DashboardResponse;
  send(body: DashboardBody): DashboardResponse;
  waitForResponse(): Promise<DashboardResponse & { body: DashboardBody }>;
};

function mockResponse(): DashboardResponse {
  let resolveResponse!: (
    response: DashboardResponse & { body: DashboardBody },
  ) => void;
  const promise = new Promise<DashboardResponse & { body: DashboardBody }>(
    resolve => {
      resolveResponse = resolve;
    },
  );
  const res: DashboardResponse = {
    statusCode: 200,
    body: null,
    waitForResponse: () => promise,
    status(code) {
      res.statusCode = code;
      return res;
    },
    send(body) {
      res.body = body;
      resolveResponse(res as DashboardResponse & { body: DashboardBody });
      return res;
    },
  };
  return res;
}

describe('Admin dashboard controller unit tests', () => {
  let findNegativeExperiences: QueryStub<
    DashboardFilter,
    DashboardNegativeExperience[] | null
  >;

  beforeEach(() => {
    const query = dashboardQuery<DashboardNegativeExperience[] | null>([]);
    findNegativeExperiences = stubMethod(
      Experience,
      'find',
    ) as unknown as QueryStub<
      DashboardFilter,
      DashboardNegativeExperience[] | null
    >;
    findNegativeExperiences.mockReturnValue(query);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('returns top messengers and recent negative thread votes', async () => {
    const messengerId = new mongoose.Types.ObjectId();
    const messenger: Messenger = {
      _id: messengerId,
      displayName: 'Top Sender',
      username: 'topsender',
    };
    const threadVote: DashboardThreadVote = {
      _id: new mongoose.Types.ObjectId(),
      reference: 'no',
    };
    const negativeExperience: DashboardNegativeExperience = {
      _id: new mongoose.Types.ObjectId(),
      recommend: 'no',
    };
    const negativeExperienceQuery = dashboardQuery([negativeExperience]);
    const negativeExperienceSort = vi.spyOn(negativeExperienceQuery, 'sort');
    const negativeExperienceLimit = vi.spyOn(negativeExperienceQuery, 'limit');
    findNegativeExperiences.mockReturnValue(negativeExperienceQuery);

    stubAggregate([{ _id: messengerId, messageCount: 7 }]);
    stubUserFind([messenger]);
    const findThreadVotes = stubThreadFind([threadVote]);

    const res = mockResponse();
    adminDashboard.getDashboard({}, res);
    const response = await res.waitForResponse();

    expect(response.body).toEqual({
      negativeExperiences: [negativeExperience],
      threadVotes: [threadVote],
      topMessengers: [
        {
          messageCount: 7,
          user: messenger,
        },
      ],
    });
    expect(findNegativeExperiences).toHaveBeenCalledExactlyOnceWith({
      recommend: 'no',
      removedAt: { $exists: false },
    });
    expect(negativeExperienceSort).toHaveBeenCalledExactlyOnceWith('-created');
    expect(negativeExperienceLimit).toHaveBeenCalledExactlyOnceWith(10);
    expect(findThreadVotes).toHaveBeenCalledExactlyOnceWith({
      reference: 'no',
    });
  });

  it('uses empty dashboard lists when dashboard queries return null', async () => {
    findNegativeExperiences.mockReturnValue(dashboardQuery(null));
    stubAggregate(null);
    stubThreadFind(null);

    const res = mockResponse();
    adminDashboard.getDashboard({}, res);
    const response = await res.waitForResponse();

    expect(response.body).toEqual({
      negativeExperiences: [],
      threadVotes: [],
      topMessengers: [],
    });
  });

  it('keeps fallback messenger identities when their profiles are unavailable', async () => {
    const missingMessengerId = new mongoose.Types.ObjectId();
    stubAggregate([
      { _id: null, messageCount: 1 },
      { _id: missingMessengerId, messageCount: 2 },
    ]);
    stubUserFind([]);
    stubThreadFind([]);

    const res = mockResponse();
    adminDashboard.getDashboard({}, res);
    const response = await res.waitForResponse();

    expect(response.body.topMessengers).toEqual([
      { messageCount: 1, user: null },
      { messageCount: 2, user: { _id: missingMessengerId } },
    ]);
  });

  it('skips the profile lookup when no top messenger has an id', async () => {
    stubAggregate([{ _id: null, messageCount: 3 }]);
    const findUsers = stubUserFind([]);
    stubThreadFind([]);

    const res = mockResponse();
    adminDashboard.getDashboard({}, res);
    const response = await res.waitForResponse();

    expect(findUsers).not.toHaveBeenCalled();
    expect(response.body.topMessengers).toEqual([
      { messageCount: 3, user: null },
    ]);
  });

  it('returns an error response when dashboard queries fail', async () => {
    stubAggregate(null, new Error('db failed'));

    const res = mockResponse();
    adminDashboard.getDashboard({}, res);
    const response = await res.waitForResponse();

    expect(response.statusCode).toBe(400);
    expect(response.body.message).toMatch(/^Snap! Something went wrong\./);
  });
});
