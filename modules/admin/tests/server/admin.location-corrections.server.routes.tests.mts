import { expect } from 'vitest';
import { stubMethod } from '../../../../testutils/server/mocks.mts';
import express from '../../../../config/lib/express.mts';
import controller from '../../server/controllers/admin.location-corrections.server.controller.mts';
import mongoose, { type Types } from 'mongoose';
import request from 'supertest';
import * as utils from '../../../../testutils/server/data.server.testutil.mts';
import type {
  TestAgent,
  TestExpressApp,
  UserDocument,
  UserModel,
  UserRecord,
  OfferRecord,
  MessageRecord,
  MessageStatRecord,
  ThreadRecord,
} from '../../../../testutils/server/model-contracts.mts';

interface UserWithId {
  _id: Types.ObjectId | string;
}
interface Candidate {
  userId: string;
  key: string;
  match: 'exact' | 'nearby';
  username: string;
  offers: Array<{ match: 'exact' | 'nearby' }>;
}

const Offer = mongoose.model<OfferRecord>('Offer');
const Message = mongoose.model<MessageRecord>('Message');
const MessageStat = mongoose.model<MessageStatRecord>('MessageStat');
const Thread = mongoose.model<ThreadRecord>('Thread');
const User = mongoose.model<UserRecord, UserModel>('User');

const exact = [48.6908333333, 9.14055555556];
const nearby = [48.691, 9.141];

describe('Welcome team location corrections', () => {
  let team: UserDocument;
  let secondTeam: UserDocument;
  let member: UserDocument;
  let teamAgent: TestAgent;
  let secondAgent: TestAgent;
  let app: TestExpressApp;

  before(async () => {
    app = await express.init(mongoose.connection);
  });

  beforeEach(async () => {
    const users = utils.generateUsersWithSharedPassword(5).map(user =>
      Object.assign(user, {
        description: '',
        removeProfileToken: undefined as string | undefined,
        removeProfileExpires: undefined as Date | number | undefined,
      }),
    );
    users.forEach(user => {
      user.public = true;
      user.description =
        'I help members find each other and keep their offers accurate. I enjoy welcoming travellers, sharing local knowledge, and building thoughtful conversations across the community.';
    });
    users[0]!.roles = ['user', 'welcome-team'];
    users[1]!.roles = ['user', 'welcome-team'];
    [team, secondTeam, member] =
      await utils.saveUsersWithCachedPasswords(users);
    teamAgent = request.agent(app);
    secondAgent = request.agent(app);
    await utils.signIn(
      { username: team.username, password: users[0]!.password },
      teamAgent,
    );
    await utils.signIn(
      { username: secondTeam.username, password: users[1]!.password },
      secondAgent,
    );
  });

  afterEach(utils.clearDatabase);

  it('classifies only coordinates inside the historic area', () => {
    const {
      classifyLocation,
      candidateKey,
      compareCandidates,
      isEligibleRecipient,
    } = controller._test;
    expect(
      compareCandidates(
        { match: 'exact', username: 'a' },
        { match: 'nearby', username: 'b' },
      ),
    ).toBe(-1);
    expect(
      compareCandidates(
        { match: 'nearby', username: 'b' },
        { match: 'exact', username: 'a' },
      ),
    ).toBe(1);
    expect(classifyLocation(exact)!).toBe('exact');
    expect(classifyLocation(nearby)!).toBe('nearby');
    for (const location of [
      null,
      [48],
      [48.68, 9.14],
      [48.7, 9.14],
      [48.69, 9.12],
      [48.69, 9.16],
    ]) {
      expect(classifyLocation(location)).toBeNull();
    }
    const first = [
      { _id: 'a', location: exact },
      { _id: 'b', location: nearby },
    ] as never[];
    const candidateUserId = new mongoose.Types.ObjectId().toHexString();
    expect(candidateKey(candidateUserId, first)).toBe(
      candidateKey(candidateUserId, first.slice().reverse()),
    );
    expect(isEligibleRecipient(null, team._id)).not.toBe(true);
    expect(
      isEligibleRecipient({ ...member.toObject(), public: false }, team._id)!,
    ).not.toBe(true);
    expect(isEligibleRecipient(member, member._id)!).not.toBe(true);
    expect(
      isEligibleRecipient(
        { ...member.toObject(), roles: ['shadowban'] },
        team._id,
      )!,
    ).not.toBe(true);
    expect(
      isEligibleRecipient(
        { ...member.toObject(), removeProfileToken: 'pending' },
        team._id,
      )!,
    ).not.toBe(true);
    expect(
      isEligibleRecipient(
        {
          ...member.toObject(),
          removeProfileToken: 'pending',
          removeProfileExpires: 'invalid',
        },
        team._id,
      )!,
    ).not.toBe(true);
    expect(
      isEligibleRecipient(
        {
          ...member.toObject(),
          removeProfileToken: 'pending',
          removeProfileExpires: new Date(Date.now() + 86400000),
        },
        team._id,
      )!,
    ).not.toBe(true);
    expect(
      isEligibleRecipient(
        {
          ...member.toObject(),
          removeProfileToken: 'expired',
          removeProfileExpires: new Date(Date.now() - 86400000),
        },
        team._id,
      )!,
    ).toBe(true);
  });

  async function addOffer(
    user: UserWithId,
    location: number[],
    overrides: Partial<OfferRecord> = {},
  ) {
    return new Offer({
      user: user._id,
      type: 'host',
      status: 'yes',
      description: 'A place to stay.',
      location,
      ...overrides,
    }).save();
  }

  it('lists exact and nearby active offers once per member and excludes ineligible members', async () => {
    await addOffer(member, exact);
    await addOffer(member, nearby, {
      type: 'meet',
      validUntil: new Date(Date.now() + 86400000),
    });
    await addOffer(member, exact, {
      type: 'meet',
      validUntil: new Date(Date.now() - 86400000),
    });
    const privateMember = await User.findOne({
      _id: { $nin: [team._id, secondTeam._id, member._id] },
    });
    if (!privateMember) throw new Error('Expected a private member fixture');
    privateMember.public = false;
    await privateMember.save();
    await addOffer(privateMember, exact);
    await addOffer(team, exact);
    await addOffer(member, [52, 13], { status: 'no' });

    const { body } = await teamAgent
      .get('/api/admin/location-corrections')
      .expect(200);
    expect(body).toHaveLength(1);
    expect(body[0].userId).toBe(String(member._id));
    expect(body[0].match).toBe('exact');
    expect(body[0].offers).toHaveLength(2);
    expect(
      body[0].offers.some(
        (offer: Candidate['offers'][number]) => offer.match === 'nearby',
      ),
    ).toBe(true);
  });

  it('orders exact members before nearby members and sorts each group by username', async () => {
    const others = await User.find({
      _id: { $nin: [team._id, secondTeam._id, member._id] },
    });
    await User.updateOne({ _id: member._id }, { username: 'z_exact' });
    await User.updateOne({ _id: others[0]._id }, { username: 'a_exact' });
    await User.updateOne({ _id: others[1]._id }, { username: 'a_nearby' });
    await addOffer(others[1], nearby);
    await addOffer(member, exact);
    await addOffer(others[0], exact);
    const { body } = await teamAgent
      .get('/api/admin/location-corrections')
      .expect(200);
    expect(body.map((candidate: Candidate) => candidate.username)).toEqual([
      'a_exact',
      'z_exact',
      'a_nearby',
    ]);
  });

  it('does not send a location correction after the recipient blocks the greeter', async () => {
    await addOffer(member, exact);
    const {
      body: [candidate],
    } = await teamAgent.get('/api/admin/location-corrections').expect(200);
    await User.updateOne({ _id: member._id }, { blocked: [team._id] });
    await teamAgent
      .post('/api/admin/location-corrections/send')
      .send({
        userId: candidate.userId,
        key: candidate.key,
        content: 'Check the location.',
      })
      .expect(409)
      .expect({ message: 'Messaging is unavailable.' });
    expect(await Message.countDocuments({})).toBe(0);
  });

  it('sends once from the team member and hides unchanged locations', async () => {
    const offer = await addOffer(member, exact);
    const {
      body: [candidate],
    } = await teamAgent.get('/api/admin/location-corrections').expect(200);
    const payload = {
      userId: candidate.userId,
      key: candidate.key,
      content: 'Please check your offer location.',
    };
    const { body: sent } = await teamAgent
      .post('/api/admin/location-corrections/send')
      .send(payload)
      .expect(200);
    expect(sent.sent).toBe(true);
    const message = await Message.findById(sent.messageId);
    if (!message) throw new Error('Expected the correction message');
    expect(String(message.userFrom)).toBe(String(team._id));
    expect(String(message.userTo)).toBe(String(member._id));
    expect(message.locationCorrectionOffers!).toHaveLength(1);
    expect(Array.from(message.locationCorrectionOffers![0]!.location!)).toEqual(
      exact,
    );
    expect(await Thread.countDocuments({ message: message._id })).toBe(1);
    expect(
      await MessageStat.countDocuments({
        firstMessageUserFrom: team._id,
        firstMessageUserTo: member._id,
      }),
    ).toBe(1);
    expect(
      (await teamAgent.get('/api/admin/location-corrections').expect(200)).body,
    ).toHaveLength(0);

    const retry = await secondAgent
      .post('/api/admin/location-corrections/send')
      .send(payload)
      .expect(200);
    expect(retry.body.sent).toBe(false);
    expect(
      await Message.countDocuments({ locationCorrectionKey: candidate.key }),
    ).toBe(1);
    expect(
      await MessageStat.countDocuments({
        firstMessageUserFrom: team._id,
        firstMessageUserTo: member._id,
      }),
    ).toBe(1);

    offer.location = nearby;
    await offer.save();
    const changed = await secondAgent
      .get('/api/admin/location-corrections')
      .expect(200);
    expect(changed.body).toHaveLength(1);
    expect(changed.body[0].match).toBe('nearby');
    expect(changed.body[0].key).not.toBe(candidate.key);
    await secondAgent
      .post('/api/admin/location-corrections/send')
      .send(payload)
      .expect(409);
  });

  it('does not requeue covered offers when another offer expires', async () => {
    const hosting = await addOffer(member, exact);
    const meeting = await addOffer(member, nearby, {
      type: 'meet',
      validUntil: new Date(Date.now() + 86400000),
    });
    const {
      body: [candidate],
    } = await teamAgent.get('/api/admin/location-corrections').expect(200);
    await teamAgent
      .post('/api/admin/location-corrections/send')
      .send({
        userId: candidate.userId,
        key: candidate.key,
        content: 'Please check both locations.\n\nThank you.',
      })
      .expect(200);
    const sent = await Message.findOne({
      locationCorrectionKey: candidate.key,
    });
    expect(sent!.content!).toContain('<br><br>');

    meeting.validUntil = new Date(Date.now() - 86400000);
    await meeting.save();
    expect(
      (await teamAgent.get('/api/admin/location-corrections').expect(200)).body,
    ).toHaveLength(0);

    hosting.location = nearby;
    await hosting.save();
    const { body: changed } = await teamAgent
      .get('/api/admin/location-corrections')
      .expect(200);
    expect(changed).toHaveLength(1);
    expect(changed[0].key).not.toBe(candidate.key);
    await teamAgent
      .post('/api/admin/location-corrections/send')
      .send({
        userId: changed[0].userId,
        key: changed[0].key,
        content: 'Please check the updated location.',
      })
      .expect(200);
    expect(
      (await teamAgent.get('/api/admin/location-corrections').expect(200)).body,
    ).toHaveLength(0);
  });

  it('repairs the thread on a retry after message storage succeeded', async () => {
    await addOffer(member, exact);
    const {
      body: [candidate],
    } = await teamAgent.get('/api/admin/location-corrections').expect(200);
    const payload = {
      userId: candidate.userId,
      key: candidate.key,
      content: 'Please check your location.',
    };
    const stub = stubMethod(Thread, 'updateOne').mockThrow(
      new Error('thread unavailable'),
    );
    try {
      await teamAgent
        .post('/api/admin/location-corrections/send')
        .send(payload)
        .expect(500);
    } finally {
      stub.mockRestore();
    }
    expect(
      await Message.countDocuments({ locationCorrectionKey: candidate.key }),
    ).toBe(1);
    const retry = await teamAgent
      .post('/api/admin/location-corrections/send')
      .send(payload)
      .expect(200);
    expect(retry.body.sent).toBe(false);
    const message = await Message.findOne({
      locationCorrectionKey: candidate.key,
    });
    if (!message) throw new Error('Expected the correction message');
    expect(await Thread.countDocuments({ message: message._id })).toBe(1);
  });

  it('recovers from concurrent message and thread inserts', async () => {
    await addOffer(member, exact);
    const {
      body: [candidate],
    } = await teamAgent.get('/api/admin/location-corrections').expect(200);
    const payload = {
      userId: candidate.userId,
      key: candidate.key,
      content: 'Please check your location.',
    };
    const originalMessageUpdate = Message.findOneAndUpdate;
    const messageStub = stubMethod(
      Message,
      'findOneAndUpdate',
    ).mockImplementation(
      (...args) =>
        ({
          exec: async () => {
            messageStub.mockRestore();
            await originalMessageUpdate
              .apply(Message, args as Parameters<typeof originalMessageUpdate>)
              .exec();
            const error = Object.assign(
              new Error('concurrent message insert'),
              { code: 11000 },
            );
            throw error;
          },
        }) as unknown as ReturnType<typeof Message.findOneAndUpdate>,
    );
    const originalThreadUpdate = Thread.updateOne;
    let firstThreadUpdate = true;
    const threadStub = stubMethod(Thread, 'updateOne').mockImplementation(
      (...args) => {
        if (firstThreadUpdate) {
          firstThreadUpdate = false;
          return {
            exec: async () => {
              const error = Object.assign(
                new Error('concurrent thread insert'),
                {
                  code: 11000,
                },
              );
              throw error;
            },
          } as unknown as ReturnType<typeof Thread.updateOne>;
        }
        return originalThreadUpdate.apply(
          Thread,
          args as Parameters<typeof originalThreadUpdate>,
        );
      },
    );
    try {
      const { body } = await teamAgent
        .post('/api/admin/location-corrections/send')
        .send(payload)
        .expect(200);
      expect(body.sent).toBe(false);
      expect(await Thread.countDocuments({ message: body.messageId })).toBe(1);
    } finally {
      if (messageStub.mockRestore) messageStub.mockRestore();
      threadStub.mockRestore();
    }
  });

  it('reports unexpected message storage failures', async () => {
    await addOffer(member, exact);
    const {
      body: [candidate],
    } = await teamAgent.get('/api/admin/location-corrections').expect(200);
    const stub = stubMethod(Message, 'findOneAndUpdate').mockThrow(
      new Error('message storage unavailable'),
    );
    try {
      await teamAgent
        .post('/api/admin/location-corrections/send')
        .send({
          userId: candidate.userId,
          key: candidate.key,
          content: 'Please check your location.',
        })
        .expect(500);
    } finally {
      stub.mockRestore();
    }
  });

  it('handles candidate loading failures without sending', async () => {
    const stub = stubMethod(Offer, 'find').mockThrow(
      new Error('database unavailable'),
    );
    try {
      await teamAgent.get('/api/admin/location-corrections').expect(500);
      await teamAgent
        .post('/api/admin/location-corrections/send')
        .send({
          userId: String(member._id),
          key: 'a'.repeat(64),
          content: 'Please check.',
        })
        .expect(500);
    } finally {
      stub.mockRestore();
    }
  });

  it('rejects stale, invalid, or empty send requests', async () => {
    const offer = await addOffer(member, exact);
    const {
      body: [candidate],
    } = await teamAgent.get('/api/admin/location-corrections').expect(200);
    await teamAgent
      .post('/api/admin/location-corrections/send')
      .send({ userId: 'bad', key: candidate.key, content: 'Hello' })
      .expect(400);
    await teamAgent
      .post('/api/admin/location-corrections/send')
      .send({ userId: candidate.userId, key: candidate.key, content: ' ' })
      .expect(400);
    offer.location = [52, 13];
    await offer.save();
    await teamAgent
      .post('/api/admin/location-corrections/send')
      .send({
        userId: candidate.userId,
        key: candidate.key,
        content: 'Please check.',
      })
      .expect(409);
    expect(
      await Message.countDocuments({ locationCorrectionKey: candidate.key }),
    ).toBe(0);
  });

  it('checks the sender account again when sending', async () => {
    await addOffer(member, exact);
    const {
      body: [candidate],
    } = await teamAgent.get('/api/admin/location-corrections').expect(200);
    const payload = {
      userId: candidate.userId,
      key: candidate.key,
      content: 'Please check your location.',
    };
    await User.updateOne({ _id: team._id }, { public: false });
    await teamAgent
      .post('/api/admin/location-corrections/send')
      .send(payload)
      .expect(403);
    await User.updateOne(
      { _id: team._id },
      { public: true, roles: ['user', 'welcome-team', 'shadowban'] },
    );
    await teamAgent
      .post('/api/admin/location-corrections/send')
      .send(payload)
      .expect(403);
    await User.updateOne(
      { _id: team._id },
      { roles: ['user', 'welcome-team'], description: '' },
    );
    await teamAgent
      .post('/api/admin/location-corrections/send')
      .send(payload)
      .expect(400);
    expect(await Message.countDocuments()).toBe(0);
  });

  it('validates a missing request body', async () => {
    interface MissingBodyResponse {
      statusCode: number | null;
      status(code: number): this;
      send(body: unknown): this;
    }
    const result: MissingBodyResponse = {
      statusCode: null,
      status(code: number) {
        this.statusCode = code;
        return this;
      },
      send() {
        return this;
      },
    };
    await controller.send({ body: null }, result);
    expect(result.statusCode!).toBe(400);
  });

  it('limits the queue and send endpoint to the welcome team', async () => {
    await addOffer(member, exact);
    const guest = request.agent(app);
    await guest.get('/api/admin/location-corrections').expect(403);
    await guest
      .post('/api/admin/location-corrections/send')
      .send({})
      .expect(403);
    await User.updateOne(
      { _id: team._id },
      { $pull: { roles: 'welcome-team' } },
    );
    await teamAgent.get('/api/admin/location-corrections').expect(403);
    await teamAgent
      .post('/api/admin/location-corrections/send')
      .send({})
      .expect(403);
  });
});
