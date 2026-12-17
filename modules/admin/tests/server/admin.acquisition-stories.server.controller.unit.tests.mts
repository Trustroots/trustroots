import { expect, vi, type Mock } from 'vitest';
import { stubMethod } from '../../../../testutils/server/mocks.mts';
import mongoose from 'mongoose';
import mail from '../../../core/server/services/email.server.service.mts';
import {
  emailConfirmationTokenQuery,
  setEmailConfirmationToken,
} from '../../../users/server/services/email-confirmation.server.service.mts';
import adminAcquisitionStories from './../../server/controllers/admin.acquisition-stories.server.controller.mts';
import * as utils from '../../../../testutils/server/data.server.testutil.mts';
/**
 * Unit tests for the admin acquisition stories controller.
 */

type OfferRecord =
  import('../../../../testutils/server/model-contracts.mts').OfferRecord;
type UserRecord =
  import('../../../../testutils/server/model-contracts.mts').UserRecord;
type MessageRecord =
  import('../../../../testutils/server/model-contracts.mts').MessageRecord;
type StoryFixture =
  import('../../../../testutils/common/data.common.testutil.mts').ServerUserFixture & {
    acquisitionStory?: string;
    emailTemporary?: string;
    emailToken?: string;
    emailTokenIssuedAt?: Date;
    emailTokenExpires?: Date;
    $locals?: { actionTokens?: Record<string, string> };
    locationFrom?: string;
    locationLiving?: string;
    member?: UserRecord['member'];
  };
type RestrictedMatch = {
  _id: import('mongoose').Types.ObjectId;
  displayName?: string;
  matchReasons: string[];
  restrictionStatuses: string[];
  username: string;
};
type Welcomer = {
  _id: import('mongoose').Types.ObjectId;
  username: string;
  displayName?: string;
  created: Date;
};
type AcquisitionStory = {
  _id: import('mongoose').Types.ObjectId | string;
  acquisitionStory: string;
  circleCount: number;
  created?: Date;
  displayName?: string;
  emailConfirmed: boolean;
  hostingLocation: number[] | null;
  languages: string[];
  locationFrom?: string;
  locationLiving?: string;
  welcomer: Welcomer | null;
  public: boolean;
  restrictionStatuses: string[];
  restrictedMatches: RestrictedMatch[];
  username: string;
};
type MockResponse = {
  body: unknown;
  statusCode: number;
  send(body: unknown): MockResponse;
  json(body: unknown): MockResponse;
  status(code: number): MockResponse;
};
const Offer = mongoose.model<OfferRecord>('Offer');
const User = mongoose.model<UserRecord>('User');
const Message = mongoose.model<MessageRecord>('Message');

function generateStoryUsers(count: number): StoryFixture[] {
  return utils.generateUsersWithSharedPassword(count).map(user => {
    if (!user || !('password' in user))
      throw new Error('Expected server user fixtures');
    return {
      ...user,
      acquisitionStory: undefined,
      emailTemporary: undefined,
      locationFrom: undefined,
      locationLiving: undefined,
      member: undefined,
    };
  });
}

function storyList(res: MockResponse): AcquisitionStory[] {
  if (!Array.isArray(res.body) || !res.body.every(isAcquisitionStory)) {
    throw new Error('Expected acquisition story results');
  }
  return res.body;
}

function findStory(
  res: MockResponse,
  predicate: (story: AcquisitionStory) => boolean,
): AcquisitionStory {
  const story = storyList(res).find(predicate);
  if (!story) throw new Error('Expected matching acquisition story');
  return story;
}

function findMatch(
  matches: RestrictedMatch[],
  predicate: (match: RestrictedMatch) => boolean,
): RestrictedMatch {
  const match = matches.find(predicate);
  if (!match) throw new Error('Expected matching restricted user');
  return match;
}

function isAcquisitionStory(value: unknown): value is AcquisitionStory {
  return (
    typeof value === 'object' &&
    value !== null &&
    '_id' in value &&
    (typeof value._id === 'string' ||
      value._id instanceof mongoose.Types.ObjectId) &&
    'acquisitionStory' in value &&
    typeof value.acquisitionStory === 'string' &&
    'circleCount' in value &&
    typeof value.circleCount === 'number' &&
    'created' in value &&
    (value.created === undefined || value.created instanceof Date) &&
    'hostingLocation' in value &&
    (value.hostingLocation === null || Array.isArray(value.hostingLocation)) &&
    'languages' in value &&
    Array.isArray(value.languages) &&
    value.languages.every(language => typeof language === 'string') &&
    'welcomer' in value &&
    (value.welcomer === null || isWelcomer(value.welcomer)) &&
    'public' in value &&
    typeof value.public === 'boolean' &&
    'emailConfirmed' in value &&
    typeof value.emailConfirmed === 'boolean' &&
    'restrictionStatuses' in value &&
    Array.isArray(value.restrictionStatuses) &&
    'restrictedMatches' in value &&
    Array.isArray(value.restrictedMatches) &&
    value.restrictedMatches.every(isRestrictedMatch) &&
    'username' in value &&
    typeof value.username === 'string'
  );
}

function isWelcomer(value: unknown): value is Welcomer {
  return (
    typeof value === 'object' &&
    value !== null &&
    '_id' in value &&
    value._id instanceof mongoose.Types.ObjectId &&
    'username' in value &&
    typeof value.username === 'string' &&
    'created' in value &&
    value.created instanceof Date
  );
}

function isRestrictedMatch(value: unknown): value is RestrictedMatch {
  return (
    typeof value === 'object' &&
    value !== null &&
    '_id' in value &&
    value._id instanceof mongoose.Types.ObjectId &&
    'username' in value &&
    typeof value.username === 'string' &&
    'matchReasons' in value &&
    Array.isArray(value.matchReasons) &&
    value.matchReasons.every(reason => typeof reason === 'string') &&
    'restrictionStatuses' in value &&
    Array.isArray(value.restrictionStatuses) &&
    value.restrictionStatuses.every(status => typeof status === 'string')
  );
}

function mockResponse(): MockResponse {
  const res: MockResponse = {
    body: null,
    statusCode: 200,
    send(body) {
      res.body = body;
      return res;
    },
    json(body) {
      res.body = body;
      return res;
    },
    status(code) {
      res.statusCode = code;
      return res;
    },
  };
  return res;
}

describe('Admin acquisition stories controller unit tests', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    return utils.clearDatabase();
  });

  describe('list', () => {
    it('uses the first visible current-team message and returns only welcome metadata', async () => {
      const users = generateStoryUsers(5);
      users[0].acquisitionStory = 'A fictional recommendation.';
      users[0].languages = ['fre', 'eng'];
      users[0].roles = ['user', 'welcome-team'];
      users[1].roles = ['user', 'welcome-team'];
      users[2].roles = ['user', 'welcome-team'];
      users[3].roles = ['user', 'admin'];
      users[4].roles = ['user', 'welcome-team'];
      const saved = await utils.saveUsersWithCachedPasswords(users);
      const recipient = saved[0];
      const firstDate = new Date('2026-01-02T12:00:00Z');
      await Message.create([
        {
          userFrom: saved[3]._id,
          userTo: recipient._id,
          content: 'Admin message.',
          created: new Date('2026-01-01'),
        },
        {
          userFrom: recipient._id,
          userTo: recipient._id,
          content: 'Self message.',
          created: new Date('2026-01-01'),
        },
        {
          userFrom: saved[2]._id,
          userTo: recipient._id,
          content: 'Hidden message.',
          shadowHidden: true,
          created: new Date('2026-01-01'),
        },
        {
          userFrom: recipient._id,
          userTo: saved[2]._id,
          content: 'Outgoing message.',
          created: new Date('2026-01-01'),
        },
        {
          userFrom: saved[1]._id,
          userTo: recipient._id,
          content: 'First welcome.',
          read: false,
          created: firstDate,
        },
        {
          userFrom: saved[2]._id,
          userTo: recipient._id,
          content: 'Later welcome.',
          created: new Date('2026-01-03'),
        },
        {
          userFrom: saved[4]._id,
          userTo: recipient._id,
          content: 'Former team message.',
          created: new Date('2026-01-01'),
        },
      ]);
      await User.updateOne(
        { _id: saved[4]._id },
        { $pull: { roles: 'welcome-team' } },
      );
      const aggregate = vi.spyOn(Message, 'aggregate') as unknown as Mock;
      const res = mockResponse();
      await adminAcquisitionStories.list({}, res);
      expect(aggregate.mock.calls[0][0][0].$match.userFrom.$in).toEqual([
        recipient._id,
        saved[1]._id,
        saved[2]._id,
      ]);
      expect(storyList(res)[0].languages).toEqual(['fre', 'eng']);
      expect(storyList(res)[0].welcomer).toEqual({
        _id: saved[1]._id,
        username: saved[1].username,
        displayName: saved[1].displayName,
        created: firstDate,
      });
      expect(storyList(res)[0].welcomer).not.toHaveProperty('content');
      // Revoking the first sender's role exposes the next eligible contact.
      await User.updateOne(
        { _id: saved[1]._id },
        { $pull: { roles: 'welcome-team' } },
      );
      await adminAcquisitionStories.list({}, res);
      expect(storyList(res)[0].welcomer?._id).toEqual(saved[2]._id);
      await User.updateOne(
        { _id: saved[2]._id },
        { $pull: { roles: 'welcome-team' } },
      );
      await adminAcquisitionStories.list({}, res);
      expect(storyList(res)[0].welcomer).toBe(null);
    });

    it('breaks equal contact timestamps by message ID and ignores deleted senders', async () => {
      const users = generateStoryUsers(4);
      users[0].acquisitionStory = 'Another fictional recommendation.';
      users[1].roles = users[2].roles = ['user', 'welcome-team'];
      const saved = await utils.saveUsersWithCachedPasswords(users);
      const created = new Date('2026-01-01');
      await Message.create([
        {
          _id: new mongoose.Types.ObjectId('666000000000000000000002'),
          userFrom: saved[2]._id,
          userTo: saved[0]._id,
          content: 'Second tied welcome.',
          created,
        },
        {
          _id: new mongoose.Types.ObjectId('666000000000000000000001'),
          userFrom: saved[1]._id,
          userTo: saved[0]._id,
          content: 'First tied welcome.',
          created,
        },
        {
          userFrom: new mongoose.Types.ObjectId(),
          userTo: saved[0]._id,
          content: 'Deleted sender.',
          created: new Date('2025-01-01'),
        },
      ]);
      const res = mockResponse();
      await adminAcquisitionStories.list({}, res);
      expect(storyList(res)[0].welcomer?._id).toEqual(saved[1]._id);
    });

    it(
      'yields to I/O while comparing the bounded data sources',
      { timeout: 30000 },
      async function () {
        const stories = Array.from({ length: 500 }, (_, index) => ({
          _id: `visitor-${index}`,
          roles: ['user'],
          username: `visitor${index}`,
          email: `visitor${index}@example.test`,
          emailTemporary: '',
          member: [],
          acquisitionStory:
            'An unrelated fictional source with different words.',
        }));
        const restrictedUsers = Array.from({ length: 1000 }, (_, index) => ({
          _id: `restricted-${index}`,
          roles: ['user', 'suspended'],
          username: `restricted${index}`,
          email: `restricted${index}@example.test`,
          emailTemporary: '',
        }));
        const find = stubMethod(User, 'find') as unknown as Mock;
        const storyLimit = vi
          .fn()
          .mockReturnValue({ exec: async () => stories });
        find.mockReturnValueOnce({
          sort: () => ({ limit: storyLimit }),
        });
        find.mockReturnValueOnce({
          select: () => ({ exec: async () => [] }),
        });
        find.mockReturnValueOnce({
          select: () => ({
            sort: () => ({
              limit: () => ({ exec: async () => restrictedUsers }),
            }),
          }),
        });
        (stubMethod(Offer, 'find') as unknown as Mock).mockReturnValue({
          select: () => ({ sort: () => ({ exec: async () => [] }) }),
        });
        (stubMethod(Message, 'aggregate') as unknown as Mock).mockReturnValue({
          exec: async () => [],
        });
        let ioTurns = 0;
        let pending;
        const heartbeat = () => {
          ioTurns += 1;
          pending = setImmediate(heartbeat);
        };
        pending = setImmediate(heartbeat);
        const res = mockResponse();
        try {
          await adminAcquisitionStories.list({}, res);
        } finally {
          clearImmediate(pending);
        }
        expect(storyLimit).toHaveBeenCalledExactlyOnceWith(500);
        expect(ioTurns).toBeGreaterThanOrEqual(5000);
        expect(storyList(res)).toHaveLength(500);
        expect(
          storyList(res).every(story => story.restrictedMatches.length === 0),
        ).toBe(true);
      },
    );

    it('keeps the first ten identifier matches in source order', async () => {
      const users = generateStoryUsers(12);
      users.forEach((user, index) => {
        user.email = `story-member-${index.toString().padStart(2, '0')}@example.test`;
      });
      users[0].username = 'abcdefghijklmn';
      users[0].acquisitionStory = 'An active member story.';
      users.slice(1).forEach((user, index) => {
        user.username = users[0].username.slice(index, index + 4);
        user.roles = ['user', 'shadowban'];
        user.acquisitionStory = `Restricted member story ${index}.`;
      });
      await utils.saveUsersWithCachedPasswords(users);
      const res = mockResponse();
      await adminAcquisitionStories.list({}, res);
      const expected = await User.find({ roles: 'shadowban' }).sort({
        created: -1,
        _id: 1,
      });
      const story = findStory(res, user => user.username === users[0].username);
      expect(story.restrictedMatches.map(user => user._id.toString())).toEqual(
        expected.slice(0, 10).map(user => user._id.toString()),
      );
    });

    it('returns acquisition stories for users who have one', async () => {
      const users = generateStoryUsers(4);
      users[0].acquisitionStory = 'Found via couch surfing';
      users[0].member = [{ tribe: new mongoose.Types.ObjectId() }];
      users[0].locationFrom = 'Fictional origin';
      users[0].locationLiving = 'Fictional home';
      users[0].public = true;
      users[1].acquisitionStory = 'Found through a fictional gathering';
      users[1].public = false;
      users[1].emailTemporary = users[1].email;
      users[2].acquisitionStory = 'A confirmed private account.';
      users[2].public = false;
      users[2].emailTemporary = '';
      users[3].acquisitionStory = '';

      const [visibleUser, hiddenUser, confirmedPrivateUser] =
        await utils.saveUsersWithCachedPasswords(users);

      const res = mockResponse();
      await adminAcquisitionStories.list({}, res);

      expect(storyList(res).length).toBe(3);
      const visibleStory = findStory(
        res,
        story => story.username === visibleUser.username,
      );
      const hiddenStory = findStory(
        res,
        story => story.username === hiddenUser.username,
      );
      const confirmedPrivateStory = findStory(
        res,
        story => story.username === confirmedPrivateUser.username,
      );
      expect(visibleStory.acquisitionStory).toBe('Found via couch surfing');
      expect(visibleStory.circleCount).toBe(1);
      expect(visibleStory.locationFrom).toBe('Fictional origin');
      expect(visibleStory.locationLiving).toBe('Fictional home');
      expect(visibleStory.public).toBe(true);
      expect(hiddenStory.public).toBe(false);
      expect(visibleStory.emailConfirmed).toBe(true);
      expect(hiddenStory.emailConfirmed).toBe(false);
      expect(confirmedPrivateStory.emailConfirmed).toBe(true);
      expect(visibleStory.hostingLocation).toBe(null);
      expect(visibleStory).not.toHaveProperty('member');
      expect(visibleStory.restrictedMatches).toEqual([]);
      expect(visibleStory).not.toHaveProperty('email');
      expect(visibleStory).not.toHaveProperty('emailTemporary');
      expect(hiddenStory).not.toHaveProperty('email');
      expect(hiddenStory).not.toHaveProperty('emailTemporary');
    });

    it('returns identifier matches but ignores exact and similar stories', async () => {
      const users = generateStoryUsers(6);
      users[0].username = 'identifiercluecopy';
      users[0].email = 'email-clue-copy@example.test';
      users[0].emailTemporary = 'temporary-clue-copy@example.test';
      users[0].acquisitionStory =
        'I heard about Trustroots through a travelling friend.';

      users[1].username = 'exactstoryuser';
      users[1].email = 'exact@example.test';
      users[1].roles = ['user', 'shadowban'];
      users[1].acquisitionStory =
        '  I HEARD about Trustroots through a travelling friend.  ';

      users[2].username = 'fuzzystoryuser';
      users[2].email = 'fuzzy@example.test';
      users[2].roles = ['user', 'suspended'];
      users[2].acquisitionStory =
        'I heard about Trustroots through one travelling friend.';

      users[3].username = 'identifierclue';
      users[3].email = 'unrelated@example.test';
      users[3].roles = ['user', 'shadowban'];
      users[3].acquisitionStory = 'A completely different source.';

      users[4].username = 'emailmatchuser';
      users[4].email = 'email-clue@example.test';
      users[4].roles = ['user', 'suspended'];
      users[4].acquisitionStory = 'Another unrelated source.';

      users[5].username = 'temporarymatchuser';
      users[5].email = 'other@example.test';
      users[5].emailTemporary = 'temporary-clue@example.test';
      users[5].roles = ['user', 'shadowban', 'suspended', 'volunteer'];
      users[5].acquisitionStory = 'Yet another unrelated source.';

      await utils.saveUsersWithCachedPasswords(users);

      const res = mockResponse();
      await adminAcquisitionStories.list({}, res);

      const story = findStory(
        res,
        user => user.username === 'identifiercluecopy',
      );
      expect(story.restrictedMatches).toHaveLength(3);
      expect(story.restrictionStatuses).toEqual([]);
      expect(
        findStory(res, user => user.username === 'identifierclue')
          .restrictionStatuses,
      ).toEqual(['shadowban']);
      expect(
        findStory(res, user => user.username === 'emailmatchuser')
          .restrictionStatuses,
      ).toEqual(['suspended']);
      expect(
        findStory(res, user => user.username === 'temporarymatchuser')
          .restrictionStatuses,
      ).toEqual(['suspended', 'shadowban']);
      expect(
        findMatch(
          story.restrictedMatches,
          user => user.username === 'temporarymatchuser',
        ).restrictionStatuses,
      ).toEqual(['suspended', 'shadowban']);
      expect(
        story.restrictedMatches.find(
          user => user.username === 'exactstoryuser',
        ),
      ).toBeUndefined();
      expect(
        story.restrictedMatches.find(
          user => user.username === 'fuzzystoryuser',
        ),
      ).toBeUndefined();
      expect(
        findMatch(
          story.restrictedMatches,
          user => user.username === 'identifierclue',
        ).matchReasons,
      ).toEqual(['Username identifier']);
      expect(
        findMatch(
          story.restrictedMatches,
          user => user.username === 'emailmatchuser',
        ).matchReasons,
      ).toEqual(['Email identifier']);
      expect(
        findMatch(
          story.restrictedMatches,
          user => user.username === 'temporarymatchuser',
        ).matchReasons,
      ).toEqual(['Temporary email identifier']);
      story.restrictedMatches.forEach(match => {
        expect(match).not.toHaveProperty('email');
        expect(match).not.toHaveProperty('roles');
        expect(
          ['shadowban', 'suspended'].some(role =>
            match.restrictionStatuses.includes(role),
          ),
        ).toBe(true);
      });
    });

    it('returns the latest hosting location with acquisition stories', async () => {
      const users = generateStoryUsers(1);
      users[0].acquisitionStory = 'Found through friends';
      const [savedUser] = await utils.saveUsersWithCachedPasswords(users);
      (stubMethod(Offer, 'find') as unknown as Mock).mockReturnValue({
        select: () => ({
          sort: () => ({
            exec: () =>
              Promise.resolve([
                {
                  user: savedUser._id,
                  location: [10, 20],
                  locationFuzzy: [10.1, 20.1],
                },
                {
                  user: savedUser._id,
                  location: [30, 40],
                  locationFuzzy: [],
                },
              ]),
          }),
        }),
      });

      const res = mockResponse();
      await adminAcquisitionStories.list({}, res);

      expect(storyList(res)[0].hostingLocation).toEqual([10.1, 20.1]);
    });

    it('falls back to a precise hosting location when no fuzzy value exists', async () => {
      const users = generateStoryUsers(1);
      users[0].acquisitionStory = 'Found through a gathering';
      const [savedUser] = await utils.saveUsersWithCachedPasswords(users);
      (stubMethod(Offer, 'find') as unknown as Mock).mockReturnValue({
        select: () => ({
          sort: () => ({
            exec: () =>
              Promise.resolve([
                {
                  user: savedUser._id,
                  location: [30, 40],
                  locationFuzzy: [],
                },
              ]),
          }),
        }),
      });

      const res = mockResponse();
      await adminAcquisitionStories.list({}, res);

      expect(storyList(res)[0].hostingLocation).toEqual([30, 40]);
    });

    it('handles a missing hosting-offer result', async () => {
      const users = generateStoryUsers(1);
      users[0].acquisitionStory = 'Found through a cyclist';
      await utils.saveUsersWithCachedPasswords(users);
      (stubMethod(Offer, 'find') as unknown as Mock).mockReturnValue({
        select: () => ({
          sort: () => ({
            exec: () => Promise.resolve(null),
          }),
        }),
      });

      const res = mockResponse();
      await adminAcquisitionStories.list({}, res);

      expect(storyList(res)[0].hostingLocation).toBe(null);
    });

    it('returns an empty array when no stories exist', async () => {
      const res = mockResponse();
      await adminAcquisitionStories.list({}, res);

      expect(storyList(res)).toEqual([]);
    });

    it('returns an empty array when story lookup returns null', async () => {
      (stubMethod(User, 'find') as unknown as Mock).mockReturnValue({
        sort: () => ({
          limit: () => ({
            exec: () => Promise.resolve(null),
          }),
        }),
      });

      const res = mockResponse();
      await adminAcquisitionStories.list({}, res);

      expect(storyList(res)).toEqual([]);
    });
  });

  describe('resendConfirmation', () => {
    it('replaces the pending signup token and sends only the confirmation', async () => {
      const [fixture] = generateStoryUsers(1);
      fixture.email = 'signup-member@example.org';
      fixture.acquisitionStory = 'A fictional introduction.';
      fixture.public = false;
      fixture.emailTemporary = fixture.email;
      const oldToken = 'fictional-old-confirmation-token';
      setEmailConfirmationToken(fixture, oldToken);
      const [user] = await utils.saveUsersWithCachedPasswords([fixture]);
      let sentToken = '';
      const send = stubMethod(
        mail,
        'sendSignupEmailConfirmation',
      ).mockImplementation(
        (
          sentUser: Parameters<typeof mail.sendSignupEmailConfirmation>[0],
          done: Parameters<typeof mail.sendSignupEmailConfirmation>[1],
        ) => {
          sentToken = String(
            (
              sentUser as {
                $locals?: { actionTokens?: Record<string, string> };
              }
            ).$locals?.actionTokens?.emailToken,
          );
          done();
        },
      );
      const res = mockResponse();

      await adminAcquisitionStories.resendConfirmation(
        { params: { memberId: user._id.toString() } },
        res,
      );

      expect(res.statusCode).toBe(200);
      expect((res.body as { message: string }).message).toBe(
        'Sent confirmation email.',
      );
      expect(res.body).not.toHaveProperty('email');
      expect(sentToken).not.toBe(oldToken);
      expect(Buffer.from(sentToken.slice(40), 'hex').toString('utf8')).toBe(
        fixture.email,
      );
      expect(send).toHaveBeenCalledTimes(1);
      const updated = await User.findById(user._id).exec();
      expect(updated?.public).toBe(false);
      expect(updated?.emailTemporary).toBe(fixture.email);
      expect(
        await User.findOne(emailConfirmationTokenQuery(oldToken)).exec(),
      ).toBe(null);
      expect(
        await User.findOne(emailConfirmationTokenQuery(sentToken)).exec(),
      ).not.toBe(null);
    });

    it('rejects invalid and ineligible targets without sending', async () => {
      const [fixture] = generateStoryUsers(1);
      fixture.email = 'signup-member@example.org';
      fixture.acquisitionStory = 'A fictional introduction.';
      fixture.public = true;
      fixture.emailTemporary = 'pending-change@example.test';
      const [user] = await utils.saveUsersWithCachedPasswords([fixture]);
      const send = stubMethod(mail, 'sendSignupEmailConfirmation');
      const invalid = mockResponse();
      await adminAcquisitionStories.resendConfirmation(
        { params: { memberId: 'not-an-id' } },
        invalid,
      );
      expect(invalid.statusCode).toBe(400);
      const confirmed = mockResponse();
      await adminAcquisitionStories.resendConfirmation(
        { params: { memberId: user._id.toString() } },
        confirmed,
      );
      expect(confirmed.statusCode).toBe(400);
      expect(send).not.toHaveBeenCalled();
    });

    it('does not overwrite an account changed before the atomic update', async () => {
      const [fixture] = generateStoryUsers(1);
      fixture.email = 'signup-member@example.org';
      fixture.acquisitionStory = 'A fictional introduction.';
      fixture.public = false;
      fixture.emailTemporary = fixture.email;
      setEmailConfirmationToken(fixture, 'fictional-current-token');
      const [user] = await utils.saveUsersWithCachedPasswords([fixture]);
      const update = stubMethod(User, 'updateOne').mockReturnValue({
        exec: async () => ({ modifiedCount: 0 }),
      } as never);
      const send = stubMethod(mail, 'sendSignupEmailConfirmation');
      const res = mockResponse();

      await adminAcquisitionStories.resendConfirmation(
        { params: { memberId: user._id.toString() } },
        res,
      );

      expect(update).toHaveBeenCalledTimes(1);
      expect(res.statusCode).toBe(400);
      expect(send).not.toHaveBeenCalled();
    });

    it('reports delivery failures without returning signup details', async () => {
      const [fixture] = generateStoryUsers(1);
      fixture.email = 'signup-member@example.org';
      fixture.acquisitionStory = 'A fictional introduction.';
      fixture.public = false;
      fixture.emailTemporary = fixture.email;
      const [user] = await utils.saveUsersWithCachedPasswords([fixture]);
      stubMethod(mail, 'sendSignupEmailConfirmation').mockImplementation(
        (
          _sentUser: Parameters<typeof mail.sendSignupEmailConfirmation>[0],
          done: Parameters<typeof mail.sendSignupEmailConfirmation>[1],
        ) => done(new Error('fictional failure')),
      );
      const res = mockResponse();

      await adminAcquisitionStories.resendConfirmation(
        { params: { memberId: user._id.toString() } },
        res,
      );

      expect(res.statusCode).toBe(500);
      expect((res.body as { message: string }).message).toBe(
        'Could not send the confirmation email. Please try again.',
      );
      expect(res.body).not.toHaveProperty('email');
    });
  });
});

describe('Admin acquisition stories controller edge cases', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    return utils.clearDatabase();
  });

  describe('list', () => {
    it('matches only other restricted members', async () => {
      const users = generateStoryUsers(3);
      users[0].username = 'sharedclue';
      users[0].roles = ['user', 'shadowban'];
      users[0].acquisitionStory = 'A restricted member story.';
      // Part of the story's identifier, but not restricted.
      users[1].username = 'cluecopy';
      users[2].username = 'sharedcluecopy';
      users[2].acquisitionStory = 'An active member story.';
      await utils.saveUsersWithCachedPasswords(users);
      const res = mockResponse();
      await adminAcquisitionStories.list({}, res);
      expect(
        findStory(res, story => story.username === 'sharedclue')
          .restrictedMatches,
      ).toEqual([]);
      expect(
        findStory(
          res,
          story => story.username === 'sharedcluecopy',
        ).restrictedMatches.map(match => match.username),
      ).toEqual(['sharedclue']);
    });

    it('lists no languages when a story has none', async () => {
      const story = {
        _id: new mongoose.Types.ObjectId(),
        roles: ['user'],
        username: 'nolanguages',
        email: 'nolanguages@example.test',
        emailTemporary: '',
        member: [],
        acquisitionStory: 'A fictional source.',
      };
      const find = stubMethod(User, 'find') as unknown as Mock;
      find.mockReturnValueOnce({
        sort: () => ({ limit: () => ({ exec: async () => [story] }) }),
      });
      find.mockReturnValueOnce({ select: () => ({ exec: async () => [] }) });
      find.mockReturnValueOnce({
        select: () => ({
          sort: () => ({ limit: () => ({ exec: async () => [] }) }),
        }),
      });
      (stubMethod(Offer, 'find') as unknown as Mock).mockReturnValue({
        select: () => ({ sort: () => ({ exec: async () => [] }) }),
      });
      (stubMethod(Message, 'aggregate') as unknown as Mock).mockReturnValue({
        exec: async () => [],
      });
      const res = mockResponse();
      await adminAcquisitionStories.list({}, res);
      expect(storyList(res)[0].languages).toEqual([]);
    });

    it('ignores a sender who left the welcome team after the team was read', async () => {
      const users = generateStoryUsers(2);
      users[0].acquisitionStory = 'A fictional recommendation.';
      const [recipient, former] =
        await utils.saveUsersWithCachedPasswords(users);
      await Message.create({
        userFrom: former._id,
        userTo: recipient._id,
        content: 'Welcome.',
      });
      const find = User.find;
      stubMethod(User, 'find').mockImplementation(function (
        this: typeof User,
        ...args: Parameters<typeof User.find>
      ) {
        if (
          (args[0] as { roles?: unknown } | undefined)?.roles === 'welcome-team'
        ) {
          return {
            select: () => ({ exec: async () => [{ _id: former._id }] }),
          } as never;
        }
        return find.apply(this, args);
      });
      const res = mockResponse();
      await adminAcquisitionStories.list({}, res);
      expect(storyList(res)[0].welcomer).toBe(null);
    });

    it('locates only available hosting offers', async () => {
      const users = generateStoryUsers(4);
      users.forEach((user, index) => {
        user.acquisitionStory = `Story ${index}.`;
      });
      const saved = await utils.saveUsersWithCachedPasswords(users);
      await Offer.create(
        (
          [
            ['host', 'yes'],
            ['host', 'maybe'],
            ['host', 'no'],
            ['meet', 'yes'],
          ] as const
        ).map(([type, status], index) => ({
          user: saved[index]._id,
          type,
          status,
          location: [52.5, 13.4],
        })),
      );
      const res = mockResponse();
      await adminAcquisitionStories.list({}, res);
      const located = Object.fromEntries(
        storyList(res).map(story => [
          story.username,
          story.hostingLocation !== null,
        ]),
      );
      expect(located).toEqual({
        [saved[0].username]: true,
        [saved[1].username]: true,
        [saved[2].username]: false,
        [saved[3].username]: false,
      });
    });
  });

  describe('resendConfirmation', () => {
    async function resend(params?: { memberId?: unknown }) {
      const res = mockResponse();
      await adminAcquisitionStories.resendConfirmation(
        params === undefined ? {} : { params },
        res,
      );
      return { statusCode: res.statusCode, body: res.body };
    }
    async function pendingMember(overrides: Partial<StoryFixture> = {}) {
      const [fixture] = generateStoryUsers(1);
      fixture.acquisitionStory = 'A fictional introduction.';
      fixture.public = false;
      fixture.emailTemporary = fixture.email;
      const [user] = await utils.saveUsersWithCachedPasswords([
        { ...fixture, ...overrides },
      ]);
      return user;
    }
    const invalidAccount = {
      statusCode: 400,
      body: { message: 'Invalid account.' },
    };
    const ineligible = {
      statusCode: 400,
      body: {
        message: 'This account is no longer eligible for signup confirmation.',
      },
    };
    const changed = {
      statusCode: 400,
      body: {
        message: 'This account changed. Refresh the page and try again.',
      },
    };
    const sent = {
      statusCode: 200,
      body: { message: 'Sent confirmation email.' },
    };
    function stubSend() {
      return stubMethod(mail, 'sendSignupEmailConfirmation').mockImplementation(
        (
          _user: Parameters<typeof mail.sendSignupEmailConfirmation>[0],
          done: Parameters<typeof mail.sendSignupEmailConfirmation>[1],
        ) => done(),
      );
    }

    it('rejects malformed member IDs', async () => {
      const user = await pendingMember();
      const send = stubSend();
      const id = user._id.toString();
      expect(await resend()).toEqual(invalidAccount);
      for (const memberId of [[id], 'x' + id, id + 'x']) {
        expect(await resend({ memberId })).toEqual(invalidAccount);
      }
      expect(send).not.toHaveBeenCalled();
    });

    it('refuses members without a story or a pending address', async () => {
      const send = stubSend();
      for (const overrides of [
        { acquisitionStory: '' },
        { emailTemporary: '' },
      ]) {
        const user = await pendingMember(overrides);
        expect(await resend({ memberId: user._id.toString() })).toEqual(
          ineligible,
        );
      }
      expect(send).not.toHaveBeenCalled();
    });

    it('replaces an empty previous token', async () => {
      const user = await pendingMember();
      await User.collection.updateOne(
        { _id: user._id },
        { $set: { emailToken: '' } },
      );
      const send = stubSend();
      expect(await resend({ memberId: user._id.toString() })).toEqual(sent);
      expect(send).toHaveBeenCalledTimes(1);
    });

    it('does not send when the story is removed during the resend', async () => {
      const user = await pendingMember();
      const findOne = User.findOne;
      stubMethod(User, 'findOne').mockImplementation(function (
        this: typeof User,
        ...args: Parameters<typeof User.findOne>
      ) {
        const query = findOne.apply(this, args);
        return {
          exec: async () => {
            const found = await query.exec();
            await User.collection.updateOne(
              { _id: user._id },
              { $set: { acquisitionStory: '' } },
            );
            return found;
          },
        } as never;
      });
      const send = stubSend();
      expect(await resend({ memberId: user._id.toString() })).toEqual(changed);
      expect(send).not.toHaveBeenCalled();
    });
  });
});
