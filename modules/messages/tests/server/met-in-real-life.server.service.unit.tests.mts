import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import sinon from 'sinon';
import { clearDatabase } from '../../../../testutils/server/data.server.testutil.mts';
import type { ExperienceRecord } from '../../../experiences/server/models/experiences.server.model.mts';
import type { RelationshipRecord } from '../../../core/server/models/relationship.server.model.mts';
import {
  createMeetingWriter,
  effectiveMetInRealLife,
  effectiveMetInRealLifeForPairs,
} from '../../server/services/met-in-real-life.server.service.mts';

const Experience = mongoose.model<ExperienceRecord>('Experience');
const Marker = mongoose.model<RelationshipRecord>('Relationship');
const User = mongoose.model('User');
const id = () => new mongoose.Types.ObjectId();

describe('Effective meeting status', () => {
  afterEach(() => sinon.restore());
  afterEach(clearDatabase);

  it('skips both lookups for an empty contact list', async () => {
    const markers = sinon.spy(Marker, 'find');
    const experiences = sinon.spy(Experience, 'find');
    assert.deepEqual(await effectiveMetInRealLifeForPairs(id(), []), new Set());
    sinon.assert.notCalled(markers);
    sinon.assert.notCalled(experiences);
  });

  it('preserves both answers when the members create the relationship concurrently', async () => {
    const first = id();
    const second = id();
    const setMetInRealLife = createMeetingWriter();
    // Simulate first use with automatic indexing disabled in production.
    await Marker.collection.dropIndex('firstMember_1_secondMember_1');
    const createIndexes = sinon.stub(Marker, 'createIndexes');
    createIndexes.onFirstCall().rejects(new Error('Index unavailable'));
    createIndexes.callThrough();
    await assert.rejects(
      setMetInRealLife(first, second, true),
      /Index unavailable/,
    );
    assert.equal(await Marker.countDocuments(), 0);
    await Promise.all([
      setMetInRealLife(first, second, true),
      setMetInRealLife(second, first, true),
    ]);
    sinon.assert.calledTwice(createIndexes);
    assert.equal(await Marker.countDocuments(), 1);
    assert.deepEqual(await effectiveMetInRealLife(second, first), {
      confirmedByMe: true,
      metInRealLife: true,
    });
    await setMetInRealLife(second, first, false);
    assert.deepEqual(await effectiveMetInRealLife(first, second), {
      confirmedByMe: true,
      metInRealLife: false,
    });
  });

  it('counts mutual published met Experiences and explicit answers', async () => {
    const viewer = id();
    const mutual = id();
    const oneSided = id();
    const hosted = id();
    const withdrawn = id();
    const suspended = id();
    const peers = [mutual, oneSided, hosted, withdrawn, suspended];
    await User.collection.insertMany(
      [viewer, mutual, oneSided, hosted, withdrawn, suspended].map(
        (memberId, index) => ({
          _id: memberId,
          roles: memberId === suspended ? ['user', 'suspended'] : ['user'],
          username: `meeting-${index}-${memberId}`,
          email: `${memberId}@example.invalid`,
        }),
      ),
    );
    function answers(
      member: mongoose.Types.ObjectId,
      other: mongoose.Types.ObjectId,
      memberMet: boolean,
      otherMet?: boolean,
    ) {
      const memberFirst = member.toHexString() < other.toHexString();
      return {
        firstMember: memberFirst ? member : other,
        secondMember: memberFirst ? other : member,
        firstMet: memberFirst ? memberMet : otherMet,
        secondMet: memberFirst ? otherMet : memberMet,
      };
    }
    await Marker.create([answers(viewer, withdrawn, false)]);
    const met = { met: true, host: false, guest: false };
    await Experience.collection.insertMany([
      { userFrom: viewer, userTo: mutual, interactions: met, public: true },
      { userFrom: mutual, userTo: viewer, interactions: met, public: true },
      { userFrom: viewer, userTo: oneSided, interactions: met, public: true },
      {
        userFrom: hosted,
        userTo: viewer,
        interactions: { host: true, met: false, guest: false },
        public: true,
      },
      { userFrom: viewer, userTo: hosted, interactions: met, public: true },
      {
        userFrom: viewer,
        userTo: withdrawn,
        interactions: met,
        public: true,
      },
      { userFrom: withdrawn, userTo: viewer, interactions: met, public: true },
      {
        userFrom: suspended,
        userTo: viewer,
        interactions: met,
        public: true,
      },
      { userFrom: viewer, userTo: suspended, interactions: met, public: true },
    ]);
    const markerFind = sinon.spy(Marker, 'find');
    const find = sinon.spy(Experience, 'find');
    assert.deepEqual(
      await effectiveMetInRealLifeForPairs(viewer, peers),
      new Set([String(mutual)]),
    );
    const experienceQuery = find.firstCall.returnValue;
    // Scope the database lookup in both directions before grouping the results.
    assert.deepEqual(experienceQuery.getFilter().$or, [
      { userFrom: viewer, userTo: { $in: peers } },
      { userTo: viewer, userFrom: { $in: peers } },
    ]);
    assert.deepEqual(experienceQuery.projection(), {
      userFrom: 1,
      userTo: 1,
    });
    assert.deepEqual(markerFind.firstCall.returnValue.projection(), {
      firstMember: 1,
      secondMember: 1,
      firstMet: 1,
      secondMet: 1,
    });
    const populateOptions = experienceQuery.mongooseOptions().populate as
      | Record<
          string,
          {
            path?: string;
            select?: string;
            match?: { roles?: { $nin?: unknown[] } };
          }
        >
      | undefined;
    const authorPopulation = populateOptions?.userFrom;
    assert.equal(authorPopulation?.path, 'userFrom');
    assert.equal(authorPopulation?.select, '_id');
    assert.ok((authorPopulation?.match?.roles?.$nin?.length ?? 0) > 0);
    assert.deepEqual(await effectiveMetInRealLife(viewer, mutual), {
      confirmedByMe: true,
      metInRealLife: true,
    });
    assert.deepEqual(await effectiveMetInRealLife(mutual, viewer), {
      confirmedByMe: true,
      metInRealLife: true,
    });
    assert.deepEqual(await effectiveMetInRealLife(viewer, oneSided), {
      confirmedByMe: false,
      metInRealLife: false,
    });
    assert.deepEqual(await effectiveMetInRealLife(viewer, withdrawn), {
      confirmedByMe: false,
      metInRealLife: false,
    });
    assert.deepEqual(await effectiveMetInRealLife(withdrawn, viewer), {
      confirmedByMe: true,
      metInRealLife: false,
    });
  });
});
