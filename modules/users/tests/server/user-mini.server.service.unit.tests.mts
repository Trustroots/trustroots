import { expect, vi } from 'vitest';
import { stubMethod } from '../../../../testutils/server/mocks.mts';
import mongoose from 'mongoose';

import userMiniService, {
  membersBlockingViewer,
  visibleMeetingMemberIds,
} from '../../server/services/user-mini.server.service.mts';
import userRolesService from '../../../core/server/services/user-roles.server.service.mts';

describe('Service: user mini', function () {
  afterEach(function () {
    vi.restoreAllMocks();
  });

  describe('userMiniProfileFields', function () {
    it('lists exactly the mini profile fields', function () {
      expect(userMiniService.userMiniProfileFields).toBe(
        [
          'id',
          'updated',
          'displayName',
          'username',
          'avatarSource',
          'avatarUploaded',
          'avatarVersion',
          'emailHash',
        ].join(' '),
      );
    });
  });

  describe('userMiniProjectionMap', function () {
    it('returns the inclusion map for mini profile fields', function () {
      expect(userMiniService.userMiniProjectionMap()).toEqual({
        _id: 1,
        updated: 1,
        displayName: 1,
        username: 1,
        avatarSource: 1,
        avatarUploaded: 1,
        avatarVersion: 1,
        emailHash: 1,
      });
    });

    it('extends the map with extra fields', function () {
      const map = userMiniService.userMiniProjectionMap({ created: 1 });
      expect(map).toHaveProperty('created', 1);
      expect(map).toHaveProperty('username', 1);
    });
  });

  describe('userMiniProjection', function () {
    it('returns the nested projection for the default prefix', function () {
      const projection = userMiniService.userMiniProjection();
      expect(projection).toEqual({
        _id: '$user._id',
        updated: '$user.updated',
        displayName: '$user.displayName',
        username: '$user.username',
        avatarSource: '$user.avatarSource',
        avatarUploaded: '$user.avatarUploaded',
        avatarVersion: '$user.avatarVersion',
        emailHash: '$user.emailHash',
      });
    });

    it('uses the given prefix and extends with extra fields', function () {
      const projection = userMiniService.userMiniProjection('$user', {
        locationFrom: '$user.locationFrom',
      });
      expect(projection).toHaveProperty('_id', '$user._id');
      expect(projection).toHaveProperty('locationFrom', '$user.locationFrom');
      expect(projection).not.toHaveProperty('additionalProvidersData');
    });
  });

  describe('miniUserPopulate', function () {
    it('returns populate options for mini profile fields', function () {
      expect(userMiniService.miniUserPopulate('userFrom userTo')).toEqual({
        path: 'userFrom userTo',
        select: userMiniService.userMiniProfileFields,
        model: 'User',
      });
    });

    it('drops restricted roles when asked to', function () {
      const populate = userMiniService.miniUserPopulate('userTo', {
        excludeRestrictedRoles: true,
      });
      if (!('match' in populate))
        throw new Error('Expected restricted-role populate filter');
      expect(populate.match).toEqual({
        roles: { $nin: userRolesService.restrictedMessagingRoles },
      });
    });
  });

  describe('visibleUserLookupStages', function () {
    it('joins the user and drops restricted roles', function () {
      expect(
        userMiniService.visibleUserLookupStages({
          localField: 'user',
          as: 'user',
        }),
      ).toEqual([
        {
          $lookup: {
            from: 'users',
            localField: 'user',
            foreignField: '_id',
            as: 'user',
          },
        },
        { $unwind: '$user' },
        {
          $match: {
            'user.roles': {
              $nin: userRolesService.restrictedMessagingRoles,
            },
          },
        },
      ]);
    });
  });

  it('only checks for blocks among participants and skips the query for an empty list', async () => {
    const viewer = new mongoose.Types.ObjectId();
    const sender = new mongoose.Types.ObjectId();
    const members = [String(sender), String(new mongoose.Types.ObjectId())];
    const distinct = stubMethod(
      mongoose.model('User'),
      'distinct',
    ).mockResolvedValue([sender]);
    expect(await membersBlockingViewer(viewer, [])).toEqual(new Set());
    expect(distinct).not.toHaveBeenCalled();
    expect(await membersBlockingViewer(viewer, members)).toEqual(
      new Set([String(sender)]),
    );
    expect(distinct).toHaveBeenCalledWith('_id', {
      _id: { $in: members },
      blocked: viewer,
    });
  });

  describe('visibleMeetingMemberIds', function () {
    it('uses an empty exclusion list when the viewer has no blocked users', async function () {
      const viewerId = new mongoose.Types.ObjectId();
      const candidateId = new mongoose.Types.ObjectId();
      const distinct = stubMethod(
        mongoose.model('User'),
        'distinct',
      ).mockResolvedValue([candidateId]);

      const visibleIds = await visibleMeetingMemberIds({ _id: viewerId }, [
        candidateId,
      ]);

      expect(distinct).toHaveBeenCalledTimes(1);
      expect(distinct.mock.calls[0]).toEqual([
        '_id',
        {
          _id: { $in: [candidateId], $nin: [] },
          roles: { $nin: userRolesService.restrictedMessagingRoles },
          blocked: { $ne: viewerId },
        },
      ]);
      expect(visibleIds).toEqual(new Set([String(candidateId)]));
    });
  });
});
