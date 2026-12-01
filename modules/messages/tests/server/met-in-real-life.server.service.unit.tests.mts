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

  it('combines only visible evidence for the requested pairs', async () => {
    const viewer = id();
    const [
      manual,
      outgoing,
      hosted,
      guest,
      hidden,
      removed,
      empty,
      stranger,
      unconfirmed,
      outside,
      suspended,
      shadowbanned,
      falseInteraction,
    ] = Array.from({ length: 13 }, id);
    const peers = [
      manual,
      outgoing,
      hosted,
      guest,
      hidden,
      removed,
      empty,
      stranger,
      unconfirmed,
      suspended,
      shadowbanned,
      falseInteraction,
    ];
    await User.collection.insertMany(
      [
        { _id: viewer, roles: ['user'] },
        { _id: hosted, roles: ['user'] },
        { _id: guest, roles: ['user'] },
        { _id: hidden, roles: ['user'] },
        { _id: outside, roles: ['user'] },
        { _id: suspended, roles: ['user', 'suspended'] },
        { _id: shadowbanned, roles: ['user', 'shadowban'] },
      ].map(({ _id, roles }) => ({
        _id,
        roles,
        username: `meeting-${_id}`,
        email: `${_id}@example.invalid`,
      })),
    );
    await Marker.create([
      {
        firstMember: viewer,
        secondMember: manual,
        firstMet: true,
        secondMet: true,
      },
      ...[hosted, hidden, suspended, shadowbanned, outside].map(
        secondMember => ({
          firstMember: viewer,
          secondMember,
          firstMet: true,
        }),
      ),
      { firstMember: viewer, secondMember: unconfirmed, firstMet: false },
      { firstMember: hidden, secondMember: stranger, secondMet: true },
      { firstMember: viewer, secondMember: falseInteraction, secondMet: true },
    ]);
    const met = { met: true, host: false, guest: false };
    await Experience.collection.insertMany([
      { userFrom: viewer, userTo: outgoing, interactions: met, public: false },
      {
        userFrom: hosted,
        userTo: viewer,
        interactions: { host: true },
        public: true,
      },
      {
        userFrom: guest,
        userTo: viewer,
        interactions: { guest: true },
        public: true,
      },
      { userFrom: viewer, userTo: guest, interactions: met, public: true },
      { userFrom: hidden, userTo: viewer, interactions: met, public: false },
      { userFrom: suspended, userTo: viewer, interactions: met, public: true },
      {
        userFrom: shadowbanned,
        userTo: viewer,
        interactions: met,
        public: true,
      },
      {
        userFrom: viewer,
        userTo: removed,
        interactions: met,
        public: true,
        removedAt: new Date(),
      },
      {
        userFrom: viewer,
        userTo: empty,
        interactions: { met: false, host: false, guest: false },
        public: true,
      },
      { userFrom: hidden, userTo: stranger, interactions: met, public: true },
      { userFrom: viewer, userTo: outside, interactions: met, public: true },
      { userFrom: outside, userTo: viewer, interactions: met, public: true },
      {
        userFrom: viewer,
        userTo: falseInteraction,
        interactions: { met: false, guest: false, host: false },
        public: true,
      },
    ]);
    const markerFind = sinon.spy(Marker, 'find');
    const find = sinon.spy(Experience, 'find');
    assert.deepEqual(
      await effectiveMetInRealLifeForPairs(viewer, peers),
      new Set([manual, hosted, guest].map(String)),
    );
    assert.deepEqual(find.firstCall.returnValue.projection(), {
      userFrom: 1,
      userTo: 1,
    });
    assert.deepEqual(markerFind.firstCall.returnValue.projection(), {
      firstMember: 1,
      secondMember: 1,
      firstMet: 1,
      secondMet: 1,
    });
    const populateOptions = find.firstCall.returnValue.mongooseOptions()
      .populate as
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
    assert.deepEqual(await effectiveMetInRealLife(viewer, String(manual)), {
      confirmedByMe: true,
      metInRealLife: true,
    });
    assert.deepEqual(await effectiveMetInRealLife(hidden, viewer), {
      confirmedByMe: false,
      metInRealLife: false,
    });
    assert.deepEqual(await effectiveMetInRealLife(viewer, hidden), {
      confirmedByMe: true,
      metInRealLife: false,
    });
  });
});
