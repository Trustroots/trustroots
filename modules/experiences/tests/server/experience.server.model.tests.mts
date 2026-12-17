import { expect } from 'vitest';
import type {
  ExperienceModel,
  ExperienceRecord,
  UserModelDocument,
  UserModel,
  UserRecord,
} from '../../../../testutils/server/model-contracts.mts';
import mongoose from 'mongoose';
import * as utils from '../../../../testutils/server/data.server.testutil.mts';
const User = mongoose.model<UserRecord, UserModel>('User');
const Experience = mongoose.model<ExperienceRecord, ExperienceModel>(
  'Experience',
);

describe('Experience Model Unit Tests', () => {
  describe('Method Save', () => {
    let user1: UserModelDocument;
    let user2: UserModelDocument;
    let user3: UserModelDocument;

    beforeEach(async () => {
      [user1, user2, user3] = utils
        .generateUsers(3)
        .map(_user => new User(_user));

      await Experience.init();
    });

    afterEach(utils.clearDatabase);

    it('save both directions without problems', async () => {
      const experience1 = new Experience({
        userFrom: user1._id,
        userTo: user2._id,
        interactions: {
          met: true,
          guest: true,
          host: false,
        },
        recommend: 'no',
      });

      const experience2 = new Experience({
        userFrom: user2._id,
        userTo: user1._id,
        interactions: {
          met: true,
          guest: false,
          host: true,
        },
        recommend: 'yes',
      });

      await expect(experience1.save()).resolves.toBeDefined();
      await expect(experience2.save()).resolves.toBeDefined();
    });

    it('save multiple experiences from one user to different users without problems', async () => {
      const experience1 = new Experience({
        userFrom: user1._id,
        userTo: user2._id,
        interactions: {
          met: true,
          guest: true,
          host: false,
        },
        recommend: 'no',
      });

      const experience2 = new Experience({
        userFrom: user1._id,
        userTo: user3._id,
        interactions: {
          met: true,
          guest: false,
          host: true,
        },
        recommend: 'yes',
      });

      await expect(experience1.save()).resolves.toBeDefined();
      await expect(experience2.save()).resolves.toBeDefined();
    });

    it("show error when saving invalid values of 'met', 'recommend', 'guest', 'host'", async () => {
      const experience = new Experience({
        userFrom: user1._id,
        userTo: user2._id,
        interactions: {
          met: 'foo',
          guest: 'foolme',
          host: 'foolthem',
        },
        recommend: 'bar',
      });

      await expect(experience.save()).rejects.toMatchObject({
        errors: {
          'interactions.met': { value: 'foo', kind: 'Boolean' },
          'interactions.guest': { value: 'foolme', kind: 'Boolean' },
          'interactions.host': { value: 'foolthem', kind: 'Boolean' },
          recommend: { value: 'bar', kind: 'enum' },
        },
      });
    });

    it('show error when saving duplicate experience (experience (from, to) already exists)', async () => {
      const experience1 = new Experience({
        userFrom: user2._id,
        userTo: user1._id,
        interactions: {
          met: true,
          guest: false,
          host: true,
        },
        recommend: 'yes',
      });

      const experience2 = new Experience({
        userFrom: user2._id,
        userTo: user1._id,
        interactions: {
          met: true,
          guest: true,
          host: false,
        },
        recommend: 'no',
      });

      // the first experience should be successfully saved
      await expect(experience1.save()).resolves.toBeDefined();

      // the second experience should fail with unique error
      await expect(experience2.save()).rejects.toMatchObject({
        errors: {
          userFrom: { kind: 'unique' },
          userTo: { kind: 'unique' },
        },
      });
    });
  });
});
