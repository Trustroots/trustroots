import { expect, type Mock } from 'vitest';
import { stubMethod } from '../../../../testutils/server/mocks.mts';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import mongoose from 'mongoose';
import config from '../../../../config/config.mts';
import * as utils from '../../../../testutils/server/data.server.testutil.mts';
import * as connectionHistoryBackfill from '../../server/services/connection-history-backfill.server.service.mts';
/**
 * Module dependencies.
 */
import type {
  UserModel,
  UserModelDocument,
  UserRecord,
  UserUpdateOne,
} from '../../../../testutils/server/model-contracts.mts';

const User = mongoose.model<UserRecord, UserModel>('User');
type TestUserDocument = UserModelDocument;
function assertPresent<T>(value: T | null | undefined): asserts value is T {
  expect(value).to.exist;
  if (value === null || value === undefined) {
    throw new Error('Expected a value to be present');
  }
}
function present<T>(value: T | null | undefined): T {
  assertPresent(value);
  return value;
}
/**
 * Globals
 */
let user: TestUserDocument;
let user2: TestUserDocument;
let user3: Partial<UserRecord> &
  Pick<
    UserRecord,
    | 'firstName'
    | 'lastName'
    | 'displayName'
    | 'email'
    | 'username'
    | 'password'
    | 'provider'
  >;
/**
 * Unit tests
 */
describe('User Model Unit Tests:', function () {
  before(function (done) {
    user = new User({
      firstName: 'Full',
      lastName: 'Name',
      displayName: 'Full Name',
      email: 'test@test.com',
      username: 'username123',
      password: 'password123',
      provider: 'local',
    });
    user2 = new User({
      firstName: 'Full',
      lastName: 'Name',
      displayName: 'Full Name',
      email: 'test@test.com',
      username: 'username123',
      password: 'password123',
      provider: 'local',
    });
    user3 = {
      firstName: 'Different',
      lastName: 'User',
      displayName: 'Full Different Name',
      email: 'test3@test.com',
      username: 'differentusername',
      password: 'different_password',
      provider: 'local',
    };
    User.init().then(() => done(), done);
  });
  afterEach(utils.clearDatabase);
  describe('Servas profile paths', function () {
    it('allows asynchronous validation with an omitted or explicitly undefined path', async function () {
      const member = new User(user3);
      await member.validate();
      member.extSitesServas = undefined;
      await member.validate();
    });
    for (const path of [
      '',
      'household/fictional-host',
      'address/fictional-host',
      ' address/fictional-host ',
    ]) {
      it(`accepts the supported path ${JSON.stringify(path)}`, function () {
        const member = new User({ ...user3, extSitesServas: path });
        expect(member.validateSync()?.errors.extSitesServas).not.to.exist;
        expect(present(member.extSitesServas)).toBe(path.trim());
      });
    }
    for (const path of [
      'https://example.test/host',
      'user/fictional-host',
      'household/',
      'address/host name',
      'address/host?query=1',
      'address/host#fragment',
      'address/host\\other',
    ]) {
      it(`rejects the unsupported path ${JSON.stringify(path)}`, function () {
        const member = new User({ ...user3, extSitesServas: path });
        expect(member.validateSync()?.errors.extSitesServas).to.exist;
      });
    }
  });
  describe('Default profile image source', function () {
    it('defaults new accounts to no photo and allows explicit Gravatar selection', function () {
      const member = new User();
      expect(present(member.avatarSource)).toBe('none');
      member.avatarSource = 'gravatar';
      expect(present(member.avatarSource)).toBe('gravatar');
    });
  });
  describe('Retired Facebook avatars', function () {
    it('normalises stored selections and allows unrelated profile saves', async function () {
      const [saved] = await utils.saveUsers(utils.generateUsers(1));
      await User.collection.updateOne(
        { _id: saved._id },
        { $set: { avatarSource: 'facebook' } },
      );
      const legacy = await User.findById(saved._id);
      assertPresent(legacy);
      expect(present(legacy.avatarSource)).toBe('none');
      legacy.tagline = 'A fictional member updates their profile';
      await legacy.save();
      const reloaded = await User.findById(saved._id);
      assertPresent(reloaded);
      assertPresent(reloaded.tagline);
      expect(reloaded.tagline).toBe(legacy.tagline);
      expect(present(reloaded.avatarSource)).toBe('none');
    });
    it('rejects new Facebook avatar selections', async function () {
      const member = new User(utils.generateUsers(1)[0]);
      member.avatarSource = 'facebook';
      const error = member.validateSync();
      assertPresent(error);
      expect(error.errors.avatarSource.kind).toBe('enum');
    });
  });
  describe('Method Save', function () {
    it('should begin with no users', function (done) {
      User.find({})
        .then((users: TestUserDocument[]) => {
          expect(users).toHaveLength(0);
          done();
        })
        .catch(done);
    });
    it('should be able to save without problems', function (done) {
      const _user = new User(user);
      _user
        .save()
        .then(() => {
          done();
        })
        .catch(done);
    });
    it('should fail to save an existing user again', function (done) {
      const _user = new User(user);
      const _user2 = new User(user2);
      _user
        .save()
        .then(function () {
          _user2
            .save()
            .then(
              () => {
                throw new Error('Expected the operation to reject');
              },
              err => {
                expect(err).to.exist;
                done();
              },
            )
            .catch(done);
        })
        .catch(done);
    });
    it('should be able to generate displayName when saving user', function (done) {
      const _user = new User(user);
      _user.firstName = 'Test';
      _user
        .save()
        .then(savedUser => {
          expect(savedUser.firstName).toBe('Test');
          expect(savedUser.lastName).toBe('Name');
          expect(present(savedUser.displayName)).toBe('Test Name');
          done();
        })
        .catch(done);
    });
    it('should be able to generate displayName when updating user', function (done) {
      const _user = new User(user);
      // Create user
      _user
        .save()
        .then(() => {
          // Re-save the user we just created, but with new first name
          _user.firstName = 'Test';
          _user
            .save()
            .then(savedUser2 => {
              expect(savedUser2.firstName).toBe('Test');
              expect(savedUser2.lastName).toBe('Name');
              expect(present(savedUser2.displayName)).toBe('Test Name');
              done();
            })
            .catch(done);
        })
        .catch(done);
    });
    it('generates a clean displayName without a surname', async function () {
      for (const surname of [undefined, '', '   ']) {
        const member = new User({
          ...utils.generateUsers(1)[0],
          firstName: 'Single',
          lastName: surname,
        });
        await member.save();
        expect(present(member.displayName)).toBe('Single');
        await member.deleteOne();
      }
    });
    it('should be able to show an error when try to save without first name', function (done) {
      const _user = new User(user);
      _user.firstName = '';
      _user
        .save()
        .then(
          () => {
            throw new Error('Expected the operation to reject');
          },
          err => {
            expect(err).to.exist;
            done();
          },
        )
        .catch(done);
    });
    it('should be able to show an error when try to save with too short password', function (done) {
      const _user = new User(user);
      _user.password = 's1';
      _user
        .save()
        .then(
          () => {
            throw new Error('Expected the operation to reject');
          },
          err => {
            expect(err).to.exist;
            done();
          },
        )
        .catch(done);
    });
    it('should confirm that saving user model doesnt change the password', function (done) {
      const _user = new User(user);
      _user
        .save()
        .then(() => {
          const passwordBefore = present(_user.password);
          _user.firstName = 'test';
          _user
            .save()
            .then(() => {
              const passwordAfter = _user.password;
              expect(passwordBefore).toBe(passwordAfter);
              done();
            })
            .catch(done);
        })
        .catch(done);
    });
    it('should be able to save 2 different users', function (done) {
      const _user = new User(user);
      const _user3 = new User(user3);
      _user
        .save()
        .then(() => {
          _user3
            .save()
            .then(() => {
              done();
            })
            .catch(done);
        })
        .catch(done);
    });
    it('should not be able to save different user with the same email address', async function () {
      const _user = new User(user);
      const _user3 = new User(user3);
      await _user.deleteOne();
      await _user.save();
      const user3Email = _user3.email;
      _user3.email = _user.email;
      try {
        await _user3.save();
        throw new Error('Expected the operation to reject');
      } catch (err) {
        if (
          err instanceof Error &&
          err.message === 'Expected the operation to reject'
        ) {
          throw err;
        }
        assertPresent(err);
        if (!(err instanceof mongoose.Error.ValidationError)) throw err;
        expect(err.errors.email.message).toBe(
          'Account with this email exists already.',
        );
        _user3.email = user3Email;
      }
    });
    it('should not be able to save different user with the same username', async function () {
      const _user = new User(user);
      const _user3 = new User(user3);
      await _user.deleteOne();
      await _user.save();
      const user3Username = _user3.username;
      _user3.username = _user.username;
      try {
        await _user3.save();
        throw new Error('Expected the operation to reject');
      } catch (err) {
        if (
          err instanceof Error &&
          err.message === 'Expected the operation to reject'
        ) {
          throw err;
        }
        assertPresent(err);
        if (!(err instanceof mongoose.Error.ValidationError)) throw err;
        expect(err.errors.username.message).toBe('Username exists already.');
        _user3.username = user3Username;
      }
    });
  });
  describe('Mongoose 6 database compatibility', function () {
    it('reports a duplicate email on updateOne and leaves the stored user unchanged', async function () {
      const first = await new User(user).save();
      const second = await new User(user3).save();
      try {
        await User.updateOne(
          { _id: second._id },
          { $set: { email: first.email } },
        );
        throw new Error('Expected the unique email index to reject the update');
      } catch (err) {
        expect(err).toBeInstanceOf(mongoose.Error.ValidationError);
        if (!(err instanceof mongoose.Error.ValidationError)) throw err;
        expect(err.errors.email?.message).toBe(
          'Account with this email exists already.',
        );
      }
      const stored = await User.findById(second._id);
      assertPresent(stored);
      expect(stored.email).toBe(user3.email);
    });
    it('reports a duplicate username on findOneAndUpdate without changing the user', async function () {
      const first = await new User(user).save();
      const second = await new User(user3).save();
      try {
        await User.findOneAndUpdate(
          { _id: second._id },
          { $set: { username: first.username } },
          { new: true },
        );
        throw new Error(
          'Expected the unique username index to reject the update',
        );
      } catch (err) {
        expect(err).toBeInstanceOf(mongoose.Error.ValidationError);
        if (!(err instanceof mongoose.Error.ValidationError)) throw err;
        expect(err.errors.username?.message).toBe('Username exists already.');
      }
      const stored = await User.findById(second._id);
      assertPresent(stored);
      expect(stored.username).toBe(user3.username);
    });
    it('keeps unknown query fields in the MongoDB filter', async function () {
      await new User(user).save();
      const match = await User.findOne({
        username: user.username,
        fieldNotInSchema: 'anonymous-value',
      });
      expect(match).not.to.exist;
    });
  });
  describe('Username Validation', function () {
    it('should show error to save username beginning with .', function (done) {
      const _user = new User(user);
      _user.username = '.login';
      _user
        .save()
        .then(
          () => {
            throw new Error('Expected the operation to reject');
          },
          err => {
            expect(err).to.exist;
            done();
          },
        )
        .catch(done);
    });
    it('should be able to show an error when try to save with not allowed username', function (done) {
      const _user = new User(user);
      _user.username =
        config.illegalStrings[
          Math.floor(Math.random() * config.illegalStrings.length)
        ];
      _user
        .save()
        .then(
          () => {
            throw new Error('Expected the operation to reject');
          },
          err => {
            expect(err).to.exist;
            done();
          },
        )
        .catch(done);
    });
    it('should show error to save username end with .', function (done) {
      const _user = new User(user);
      _user.username = 'login.';
      _user
        .save()
        .then(
          () => {
            throw new Error('Expected the operation to reject');
          },
          err => {
            expect(err).to.exist;
            done();
          },
        )
        .catch(done);
    });
    it('should show error to save username with ..', function (done) {
      const _user = new User(user);
      _user.username = 'log..in';
      _user
        .save()
        .then(
          () => {
            throw new Error('Expected the operation to reject');
          },
          err => {
            expect(err).to.exist;
            done();
          },
        )
        .catch(done);
    });
    it('should show error to save username shorter than 3 character', function (done) {
      const _user = new User(user);
      _user.username = 'lo';
      _user
        .save()
        .then(
          () => {
            throw new Error('Expected the operation to reject');
          },
          err => {
            expect(err).to.exist;
            done();
          },
        )
        .catch(done);
    });
    it('should show error saving a username without at least one alphanumeric character', function (done) {
      const _user = new User(user);
      _user.username = '-_-';
      _user
        .save()
        .then(
          () => {
            throw new Error('Expected the operation to reject');
          },
          err => {
            expect(err).to.exist;
            done();
          },
        )
        .catch(done);
    });
    it('should show error saving a username longer than 34 characters', function (done) {
      const _user = new User(user);
      _user.username = 'l'.repeat(35);
      _user
        .save()
        .then(
          () => {
            throw new Error('Expected the operation to reject');
          },
          err => {
            expect(err).to.exist;
            done();
          },
        )
        .catch(done);
    });
    it('should reject a new username with dot', function (done) {
      const _user = new User(user);
      _user.username = 'log.in';
      _user
        .save()
        .then(
          () => {
            throw new Error('Expected the operation to reject');
          },
          err => {
            expect(err).to.exist;
            done();
          },
        )
        .catch(done);
    });
  });
  describe('Roles Validation', function () {
    it('should show error when trying to save with non-existing role', function (done) {
      const _user = new User(user);
      _user.roles = ['nope'];
      _user
        .save()
        .then(
          () => {
            throw new Error('Expected the operation to reject');
          },
          err => {
            expect(err).to.exist;
            done();
          },
        )
        .catch(done);
    });
    it('should save without any roles', function (done) {
      const _user = new User(user);
      _user.roles = [];
      _user
        .save()
        .then(() => {
          done();
        })
        .catch(done);
    });
    it('should save with "user" role', function (done) {
      const _user = new User(user);
      _user.roles = ['user'];
      _user
        .save()
        .then(() => {
          done();
        })
        .catch(done);
    });
    it('should save with "admin" role', function (done) {
      const _user = new User(user);
      _user.roles = ['admin'];
      _user
        .save()
        .then(() => {
          done();
        })
        .catch(done);
    });
    it('should tolerate legacy "moderator" role', function (done) {
      const _user = new User(user);
      _user.roles = ['moderator'];
      _user
        .save()
        .then(() => {
          done();
        })
        .catch(done);
    });
    it('should save with "shadowban" role', function (done) {
      const _user = new User(user);
      _user.roles = ['shadowban'];
      _user
        .save()
        .then(() => {
          done();
        })
        .catch(done);
    });
    it('should save with "suspended" role', function (done) {
      const _user = new User(user);
      _user.roles = ['suspended'];
      _user
        .save()
        .then(() => {
          done();
        })
        .catch(done);
    });
    it('should save with multiple roles', function (done) {
      const _user = new User(user);
      _user.roles = ['user', 'admin'];
      _user
        .save()
        .then(() => {
          done();
        })
        .catch(done);
    });
  });
  describe('Language Validation', function () {
    it('should show error when trying to save with non-existing language code', function (done) {
      const _user = new User(user);
      _user.languages = ['nope'];
      _user
        .save()
        .then(
          () => {
            throw new Error('Expected the operation to reject');
          },
          err => {
            expect(err).to.exist;
            done();
          },
        )
        .catch(done);
    });
    it('should save without any languages', function (done) {
      const _user = new User(user);
      _user.languages = [];
      _user
        .save()
        .then(() => {
          done();
        })
        .catch(done);
    });
    it('should save with valid language codes', function (done) {
      const _user = new User(user);
      _user.languages = ['fin', 'iso_639_3-vsi'];
      _user
        .save()
        .then(() => {
          done();
        })
        .catch(done);
    });
  });
  describe('External connection history tracking', function () {
    it('records new account connections as added entries', async function () {
      const member = new User({
        ...user3,
        email: 'connection-history-new@example.test',
        extSitesBW: 'new-member',
        nostrNpub: 'npub1example',
      });
      await member.save();

      const saved = await User.findById(member._id)
        .select(
          '+connectionHistory +connectionHistoryInitialised +connectionHistoryRevision +connectionSearchKeys',
        )
        .exec();
      expect(saved).to.exist;
      const privateSaved = saved as unknown as {
        connectionHistory: Array<{
          network: string;
          oldIdentifier: string | null;
          newIdentifier: string | null;
          changedAt: Date | null;
          initial: boolean;
        }>;
        connectionHistoryInitialised: boolean;
        connectionHistoryRevision: number;
        connectionSearchKeys: string[];
      };
      expect(
        privateSaved.connectionHistory.map(
          ({ network, oldIdentifier, newIdentifier, initial }) => ({
            network,
            oldIdentifier,
            newIdentifier,
            initial,
          }),
        ),
      ).toEqual([
        {
          network: 'bewelcome',
          oldIdentifier: null,
          newIdentifier: 'new-member',
          initial: false,
        },
        {
          network: 'nostr',
          oldIdentifier: null,
          newIdentifier: 'npub1example',
          initial: false,
        },
      ]);
      expect(privateSaved.connectionHistoryInitialised).toBe(true);
      expect(privateSaved.connectionHistoryRevision).toBe(1);
      expect(privateSaved.connectionSearchKeys).toContain(
        'bewelcome:new-member',
      );
    });

    it('initialises a legacy account and records a change atomically', async function () {
      const member = new User({
        ...user3,
        email: 'connection-history-legacy@example.test',
      });
      await member.save();
      await User.collection.updateOne(
        { _id: member._id },
        {
          $set: { extSitesServas: 'household/FormerFamily' },
          $unset: {
            connectionHistory: '',
            connectionSearchKeys: '',
            connectionHistoryInitialised: '',
            connectionHistoryRevision: '',
          },
        },
      );
      const staleSnapshot = await User.findById(member._id).exec();
      assertPresent(staleSnapshot);
      staleSnapshot.extSitesServas = 'household/NewFamily';
      await staleSnapshot.save();

      const saved = await User.findById(member._id)
        .select('+connectionHistory +connectionSearchKeys')
        .exec();
      expect(saved).to.exist;
      const privateSaved = saved as unknown as {
        connectionHistory: Array<{
          network: string;
          oldIdentifier: string | null;
          newIdentifier: string | null;
          changedAt: Date | null;
          initial: boolean;
        }>;
        connectionSearchKeys: string[];
      };
      expect(
        privateSaved.connectionHistory.map(
          ({ network, oldIdentifier, newIdentifier, changedAt, initial }) => ({
            network,
            oldIdentifier,
            newIdentifier,
            changedAt: changedAt?.toISOString() || null,
            initial,
          }),
        ),
      ).toEqual([
        {
          network: 'servas',
          oldIdentifier: null,
          newIdentifier: 'household/FormerFamily',
          changedAt: null,
          initial: true,
        },
        {
          network: 'servas',
          oldIdentifier: 'household/FormerFamily',
          newIdentifier: 'household/NewFamily',
          changedAt:
            privateSaved.connectionHistory[1]?.changedAt?.toISOString(),
          initial: false,
        },
      ]);
      expect(privateSaved.connectionSearchKeys).toContain(
        'servas:household/FormerFamily',
      );
      expect(privateSaved.connectionSearchKeys).toContain(
        'servas:household/NewFamily',
      );
    });

    it('rejects a stale save without overwriting the winning connection', async function () {
      const member = new User({
        ...user3,
        email: 'connection-history-race@example.test',
        extSitesBW: 'original-member',
      });
      await member.save();
      const first = await User.findById(member._id).exec();
      const second = await User.findById(member._id).exec();
      assertPresent(first);
      assertPresent(second);
      first.extSitesBW = 'first-member';
      second.extSitesBW = 'second-member';
      await first.save();

      await expect(second.save()).rejects.toThrow(
        /An external connection changed in another request/,
      );
      const saved = await User.findById(member._id).exec();
      assertPresent(saved);
      expect(present(saved.extSitesBW)).toBe('first-member');
    });

    it('allows a second unrelated save on the same document after a connection CAS', async function () {
      const member = new User({
        ...user3,
        email: 'connection-history-reuse@example.test',
      });
      await member.save();
      member.extSitesBW = 'member-name';
      await member.save();
      member.tagline = 'A later unrelated edit';

      await member.save();

      const saved = await User.findById(member._id).exec();
      assertPresent(saved);
      expect(present(saved.extSitesBW)).toBe('member-name');
      expect(present(saved.tagline)).toBe('A later unrelated edit');
    });

    it('backfills a legacy snapshot once and preserves it after a later edit', async function () {
      const member = new User({
        ...user3,
        email: 'connection-history-backfill@example.test',
      });
      await member.save();
      await User.collection.updateOne(
        { _id: member._id },
        {
          $set: { extSitesServas: 'household/FormerFamily' },
          $unset: {
            connectionHistory: '',
            connectionSearchKeys: '',
            connectionHistoryInitialised: '',
            connectionHistoryRevision: '',
          },
        },
      );
      const model = User as unknown as import('mongoose').Model<
        import('../../server/models/user.server.types.mts').UserServerRecord
      >;

      expect(
        await connectionHistoryBackfill.backfillConnectionHistory(model),
      ).toBe(1);
      expect(
        await connectionHistoryBackfill.backfillConnectionHistory(model),
      ).toBe(0);

      const legacy = await User.findById(member._id)
        .select('+connectionHistory')
        .exec();
      assertPresent(legacy);
      const legacyHistory = legacy as unknown as {
        connectionHistory: Array<{
          network: string;
          oldIdentifier: string | null;
          newIdentifier: string | null;
          changedAt: Date | null;
          initial: boolean;
        }>;
      };
      expect(legacyHistory.connectionHistory).toHaveLength(1);
      expect(legacyHistory.connectionHistory[0]).toMatchObject({
        network: 'servas',
        oldIdentifier: null,
        newIdentifier: 'household/FormerFamily',
        changedAt: null,
        initial: true,
      });

      const edited = await User.findById(member._id).exec();
      assertPresent(edited);
      edited.extSitesServas = 'household/NewFamily';
      await edited.save();
      const afterEdit = await User.findById(member._id)
        .select('+connectionHistory')
        .exec();
      assertPresent(afterEdit);
      const afterEditHistory = afterEdit as unknown as {
        connectionHistory: Array<{
          network: string;
          oldIdentifier: string | null;
          newIdentifier: string | null;
          initial: boolean;
        }>;
      };
      expect(
        afterEditHistory.connectionHistory.map(
          ({ network, oldIdentifier, newIdentifier, initial }) => ({
            network,
            oldIdentifier,
            newIdentifier,
            initial,
          }),
        ),
      ).toEqual([
        {
          network: 'servas',
          oldIdentifier: null,
          newIdentifier: 'household/FormerFamily',
          initial: true,
        },
        {
          network: 'servas',
          oldIdentifier: 'household/FormerFamily',
          newIdentifier: 'household/NewFamily',
          initial: false,
        },
      ]);

      const removed = await User.findOneAndDelete({ _id: member._id }).exec();
      assertPresent(removed);
      expect(
        await User.countDocuments({
          connectionSearchKeys: 'servas:household/FormerFamily',
        }).exec(),
      ).toBe(0);
    });

    it('keeps a concurrent save when the backfill CAS misses', async function () {
      const member = new User({
        ...user3,
        email: 'connection-history-backfill-race@example.test',
      });
      await member.save();
      await User.collection.updateOne(
        { _id: member._id },
        {
          $set: { extSitesBW: 'old-member' },
          $unset: {
            connectionHistory: '',
            connectionSearchKeys: '',
            connectionHistoryInitialised: '',
            connectionHistoryRevision: '',
          },
        },
      );
      const concurrent = await User.findById(member._id).exec();
      assertPresent(concurrent);
      const model = User as unknown as import('mongoose').Model<
        import('../../server/models/user.server.types.mts').UserServerRecord
      >;
      const updateOne = User.updateOne.bind(User);
      const interceptedUpdate = stubMethod(User, 'updateOne');
      interceptedUpdate.mockImplementation(
        (...args) =>
          ({
            exec: async () => {
              concurrent.extSitesBW = 'new-member';
              await concurrent.save();
              return updateOne(
                ...(args as Parameters<typeof updateOne>),
              ).exec();
            },
          }) as never,
      );

      try {
        expect(
          await connectionHistoryBackfill.backfillConnectionHistory(model),
        ).toBe(0);
      } finally {
        interceptedUpdate.mockRestore();
      }

      const saved = await User.findById(member._id)
        .select('+connectionHistory')
        .exec();
      assertPresent(saved);
      expect(present(saved.extSitesBW)).toBe('new-member');
      const history = saved as unknown as {
        connectionHistory: Array<{
          oldIdentifier: string | null;
          newIdentifier: string | null;
          initial: boolean;
        }>;
      };
      expect(
        history.connectionHistory.map(
          ({ oldIdentifier, newIdentifier, initial }) => ({
            oldIdentifier,
            newIdentifier,
            initial,
          }),
        ),
      ).toEqual([
        { oldIdentifier: null, newIdentifier: 'old-member', initial: true },
        {
          oldIdentifier: 'old-member',
          newIdentifier: 'new-member',
          initial: false,
        },
      ]);
    });
  });
  describe('Password hash migration', function () {
    const baseUser = {
      firstName: 'Anonymous',
      lastName: 'Traveller',
      email: 'hash-migration@example.org',
      username: 'hashmigrationuser',
      provider: 'local',
    };
    it('hashes modified plaintext with scrypt and clears the separate salt', async function () {
      const candidate = new User({ ...baseUser, password: 'new-password-123' });
      await candidate.save();
      expect(present(candidate.password)).toMatch(/^\$scrypt\$v=1\$/);
      expect(candidate.salt).toBeUndefined();
      expect(await candidate.authenticate('new-password-123')).toBe(true);
      expect(await candidate.authenticate('wrong-password')).toBe(false);
    });
    it('hashes a password that resembles a tagged hash as plaintext on save', async function () {
      const supplied = '$scrypt$v=1$ln=17,r=8,p=1$not-a-salt$not-a-key';
      const candidate = new User({ ...baseUser, password: supplied });
      await candidate.save();
      expect(present(candidate.password)).not.toBe(supplied);
      expect(await candidate.authenticate(supplied)).toBe(true);
    });
    it('upgrades a verified legacy hash with a compare-and-set without changing authVersion', async function () {
      const legacySalt = crypto.randomBytes(16);
      const legacyPassword = crypto
        .pbkdf2Sync('legacy-password', legacySalt, 10000, 64, 'sha1')
        .toString('base64');
      const candidate = new User({
        ...baseUser,
        password: legacyPassword,
        salt: legacySalt.toString('base64'),
      });
      const update = stubMethod(User, 'updateOne') as unknown as Mock<
        (...args: Parameters<UserUpdateOne>) => ReturnType<UserUpdateOne>
      >;
      update.mockImplementation((filter, changes) => {
        if (!filter || !changes || '$set' in changes === false) {
          throw new Error('Expected a password upgrade update');
        }
        expect(present(filter.password)).toBe(legacyPassword);
        expect(present(filter.salt)).toBe(legacySalt.toString('base64'));
        expect(present(filter.$or)).toEqual([
          { authVersion: { $exists: false } },
          { authVersion: 0 },
        ]);
        expect(present(changes.$unset)).toEqual({ salt: 1 });
        expect(present(changes.$set).password).toMatch(/^\$scrypt\$v=1\$/);
        expect(present(changes.$set)).not.toHaveProperty('authVersion');
        return {
          exec: async () => ({
            acknowledged: true,
            matchedCount: 1,
            modifiedCount: 0,
            upsertedCount: 0,
            upsertedId: null,
          }),
        } as unknown as ReturnType<typeof User.updateOne>;
      });
      try {
        expect(await candidate.authenticate('legacy-password')).toBe(true);
        expect(present(candidate.password)).toMatch(/^\$scrypt\$v=1\$/);
        expect(candidate.salt).toBeUndefined();
        expect(update).toHaveBeenCalledTimes(1);
      } finally {
        update.mockRestore();
      }
    });
    it('rejects a legacy login when a concurrent password reset wins the CAS', async function () {
      const legacySalt = crypto.randomBytes(16);
      const legacyPassword = crypto
        .pbkdf2Sync('legacy-password', legacySalt, 10000, 64, 'sha1')
        .toString('base64');
      const candidate = new User({
        ...baseUser,
        password: legacyPassword,
        salt: legacySalt.toString('base64'),
      });
      const resetHash = await User.hashPassword('other-password');
      const update = stubMethod(User, 'updateOne').mockReturnValue({
        exec: async () => ({
          acknowledged: true,
          matchedCount: 0,
          modifiedCount: 0,
          upsertedCount: 0,
          upsertedId: null,
        }),
      } as unknown as ReturnType<typeof User.updateOne>);
      const findById = stubMethod(User, 'findById').mockReturnValue({
        select() {
          return this;
        },
        lean() {
          return this;
        },
        exec: async () => ({ password: resetHash, salt: undefined }),
      } as unknown as ReturnType<typeof User.findById>);
      try {
        expect(await candidate.authenticate('legacy-password')).toBe(false);
        expect(present(candidate.password)).toBe(legacyPassword);
        expect(candidate.salt).toBe(legacySalt.toString('base64'));
        expect(update).toHaveBeenCalledTimes(1);
        expect(findById).toHaveBeenCalledTimes(1);
      } finally {
        update.mockRestore();
        findById.mockRestore();
      }
    });
    it('accepts a legacy login when a concurrent upgrade already stored scrypt', async function () {
      const legacySalt = crypto.randomBytes(16);
      const legacyPassword = crypto
        .pbkdf2Sync('legacy-password', legacySalt, 10000, 64, 'sha1')
        .toString('base64');
      const candidate = new User({
        ...baseUser,
        password: legacyPassword,
        salt: legacySalt.toString('base64'),
      });
      const upgraded = await User.hashPassword('legacy-password');
      const update = stubMethod(User, 'updateOne').mockReturnValue({
        exec: async () => ({
          acknowledged: true,
          matchedCount: 0,
          modifiedCount: 0,
          upsertedCount: 0,
          upsertedId: null,
        }),
      } as unknown as ReturnType<typeof User.updateOne>);
      const findById = stubMethod(User, 'findById').mockReturnValue({
        select() {
          return this;
        },
        lean() {
          return this;
        },
        exec: async () => ({ password: upgraded, salt: undefined }),
      } as unknown as ReturnType<typeof User.findById>);
      try {
        expect(await candidate.authenticate('legacy-password')).toBe(true);
        expect(present(candidate.password)).toBe(upgraded);
        expect(candidate.salt).toBeUndefined();
        expect(update).toHaveBeenCalledTimes(1);
        expect(findById).toHaveBeenCalledTimes(1);
      } finally {
        update.mockRestore();
        findById.mockRestore();
      }
    });
  });
});

describe('User model module', function () {
  it('registers the User model when imported', function () {
    // The suite has already registered every model, so only a fresh process
    // shows what importing this module alone does.
    const modelUrl = import.meta
      .resolve('../../server/models/user.server.model.mts');
    const output = execFileSync(
      process.execPath,
      [
        '--input-type=module',
        '--eval',
        `await import(${JSON.stringify(modelUrl)});
const { default: mongoose } = await import('mongoose');
process.stdout.write(JSON.stringify(mongoose.modelNames()));`,
      ],
      {
        encoding: 'utf8',
        env: { ...process.env, NODE_OPTIONS: '' },
      },
    );
    expect(JSON.parse(output.split('\n').at(-1)!)).toEqual(['User']);
  });
});
