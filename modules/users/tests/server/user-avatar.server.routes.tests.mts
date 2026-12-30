import { expect, vi } from 'vitest';
import path from 'node:path';
import processor from '../../server/services/avatar-processing.server.service.mts';
import { existsSync, readFileSync } from 'node:fs';
import request from 'supertest';
import mongoose from 'mongoose';
import config from './../../../../config/config.mts';
import express from './../../../../config/lib/express.mts';
import * as utils from '../../../../testutils/server/data.server.testutil.mts';
import type { ServerUserFixture } from '../../../../testutils/common/data.common.testutil.mts';

describe('User Avatar CRUD tests', () => {
  // Get application
  let app: import('express').Express;
  let agent: ReturnType<typeof request.agent>;

  before(async function () {
    app = await express.init(mongoose.connection);
    agent = request.agent(app);
  });
  type AvatarFixture = ServerUserFixture & {
    avatarSource?: string;
    avatarUploaded?: boolean;
    additionalProvidersData?: {
      facebook?: { id?: string };
    };
  };
  const _users: AvatarFixture[] = utils.generateUsers(6);

  // "Gravatar" avatar user
  // Existing Gravatar selection retained during the transition
  _users[0].public = true;
  _users[0].avatarSource = 'gravatar';
  _users[0].avatarUploaded = true; // Used to source switching test

  // "None" avatar user
  _users[1].public = true;
  _users[1].avatarSource = 'none';

  // Local avatar user
  _users[2].public = true;
  _users[2].avatarSource = 'local';
  _users[2].avatarUploaded = true;

  // Member with a legacy Facebook avatar selection stored before retirement
  _users[3].public = true;
  _users[3].avatarSource = 'none';
  _users[3].additionalProvidersData = {
    facebook: {
      id: '12345678912345678',
    },
  };

  // Non public user
  _users[4].public = false;

  // Shadowbanned user
  _users[5].public = true;
  _users[5].roles = ['shadowban'];
  const credentials = {
    username: _users[0].username,
    password: _users[0].password,
  };
  const defaultRedirect = `Found. Redirecting to http://${config.domain}/img/avatar-1024.png`;
  type ResponseWithRawText = import('supertest').Response & {
    res: { text: string };
  };
  let gravatarUser: import('mongoose').Types.ObjectId | string;
  let gravatarHash: string | undefined;
  let noneUser: import('mongoose').Types.ObjectId | string;
  let localUser: import('mongoose').Types.ObjectId | string;
  let facebookUser: import('mongoose').Types.ObjectId | string;
  let nonPublicUser: import('mongoose').Types.ObjectId | string;
  let shadowbannedUser: import('mongoose').Types.ObjectId | string;
  beforeEach(async () => {
    const users = await utils.saveUsers(_users);
    gravatarUser = users[0]._id;
    gravatarHash = users[0].emailHash;
    noneUser = users[1]._id;
    localUser = users[2]._id;
    facebookUser = users[3]._id;
    await mongoose
      .model('User')
      .collection.updateOne(
        { _id: facebookUser },
        { $set: { avatarSource: 'facebook' } },
      );
    nonPublicUser = users[4]._id;
    shadowbannedUser = users[5]._id;
  });
  afterEach(utils.clearDatabase);
  afterEach(() => {
    vi.restoreAllMocks();
  });
  describe('See user avatar', () => {
    it('non-authenticated users should not be allowed to see user avatars', async () =>
      await agent.get(`/api/users/${gravatarUser}/avatar`).expect(403));
    describe('As authenticated user...', () => {
      beforeEach(async () => {
        await utils.signIn(credentials, agent);
      });
      afterEach(async () => {
        await utils.signOut(agent);
      });
      it('Should not return images for invalid looking routes', async () =>
        await agent.get(`/api/users/123/avatar`).expect(400));
      it('Get default image for non-existing users', async () => {
        const { res } = (await agent
          .get(`/api/users/5eefc92b4f63d31861f91f57/avatar`)
          .expect(302)) as ResponseWithRawText;
        expect(res.text).toBe(defaultRedirect);
      });
      it('Get 404 response for non public users', async () => {
        await agent.get(`/api/users/${nonPublicUser}/avatar`).expect(404);

        // @TODO: we should just reurn default image instead of 404
        // res.text.should.equal(defaultRedirect);
      });
      it('Get default image for shadow banned users', async () => {
        const { res } = (await agent
          .get(`/api/users/${shadowbannedUser}/avatar`)
          .expect(302)) as ResponseWithRawText;
        expect(res.text).toBe(defaultRedirect);
      });
      it('Get default image when no profile picture', async () => {
        const { res } = (await agent
          .get(`/api/users/${noneUser}/avatar`)
          .expect(302)) as ResponseWithRawText;
        expect(res.text).toBe(defaultRedirect);
      });
      it('Authenticated user can receive their own avatar from different source', async () => {
        const { res } = (await agent
          .get(`/api/users/${gravatarUser}/avatar?source=local`)
          .expect(302)) as ResponseWithRawText;
        expect(res.text).toBe(
          `Found. Redirecting to http://${config.domain}/uploads-profile/${gravatarUser}/avatar/1024.jpg?`,
        );
      });
      it('Authenticated user canot receive other avatars from different source', async () => {
        const { res } = (await agent
          .get(`/api/users/${localUser}/avatar?source=gravatar`)
          .expect(302)) as ResponseWithRawText;
        expect(res.text).toBe(
          `Found. Redirecting to http://${config.domain}/uploads-profile/${localUser}/avatar/1024.jpg?`,
        );
      });
      it('skips import cleanup on unrelated profile edits', async () => {
        const lookup = vi.spyOn(mongoose.model('User'), 'findById');
        await agent
          .put('/api/users')
          .send({ tagline: 'Updated profile' })
          .expect(200);
        expect(lookup).not.toHaveBeenCalledWith(
          expect.anything(),
          expect.stringContaining('+gravatarImport'),
        );
      });
      it('lets a member select no photo before any import', async () => {
        const updated = await agent
          .put('/api/users')
          .send({ avatarSource: 'none' })
          .expect(200);
        expect(updated.body.avatarSource).toBe('none');
        expect(updated.body.avatarUploaded).toBe(true);
      });
      it('rejects Gravatar overrides once the owner switches away', async () => {
        vi.spyOn(globalThis, 'fetch').mockResolvedValue(
          new Response(
            new Uint8Array(readFileSync('public/img/avatar-32.png')),
            { headers: { 'content-type': 'image/png' } },
          ),
        );
        await agent
          .get(`/api/users/${gravatarUser}/avatar?source=gravatar`)
          .expect(302);
        const before = await mongoose.model('User').findById(gravatarUser);
        const dir = path.resolve(
          config.uploadDir,
          String(gravatarUser),
          'avatar',
          before!.get('avatarVersion'),
        );
        expect(existsSync(dir)).toBe(true);
        const updated = await agent
          .put('/api/users')
          .send({ avatarSource: 'none', avatarUploaded: false })
          .expect(200);
        expect(updated.body.avatarVersion).toBeUndefined();
        expect(updated.body.avatarUploaded).toBe(true);
        await agent
          .get(`/api/users/${gravatarUser}/avatar?source=gravatar`)
          .expect(400);
        const stored = await mongoose
          .model('User')
          .findById(gravatarUser)
          .select('+gravatarImport');
        expect(stored?.get('gravatarImport')).toBeUndefined();
        expect(stored?.get('avatarUploaded')).toBe(true);
        expect(stored?.get('avatarVersion')).toBeUndefined();
        expect(existsSync(dir)).toBe(false);
        const response = await agent
          .get(`/api/users/${gravatarUser}/avatar`)
          .expect(302);
        expect(response.headers.location).toContain('/img/avatar-1024.png');
      });
      it('automatically switches to a local photo and reuses it across sizes without forwarding credentials', async () => {
        const upstream = vi
          .spyOn(globalThis, 'fetch')
          .mockResolvedValue(
            new Response(
              new Uint8Array(readFileSync('public/img/avatar-32.png')),
              { headers: { 'content-type': 'image/png' } },
            ),
          );
        const url = `/api/users/${gravatarUser}/avatar?size=128`;
        const first = await agent.get(url).expect(302);
        const stored = await mongoose.model('User').findById(gravatarUser);
        expect(stored?.get('avatarSource')).toBe('local');
        expect(stored?.get('avatarUploaded')).toBe(true);
        const prefix = `http://${config.domain}/uploads-profile/${gravatarUser}/avatar/${stored?.get('avatarVersion')}/`;
        expect(first.headers.location).toContain(prefix + '128.jpg');
        const next = await agent
          .get(`/api/users/${gravatarUser}/avatar?size=64`)
          .expect(302);
        expect(next.headers.location).toContain(prefix + '64.jpg');
        expect(upstream).toHaveBeenCalledExactlyOnceWith(
          `https://gravatar.com/avatar/${gravatarHash}?s=1024&d=404`,
          { redirect: 'error', signal: expect.any(AbortSignal) },
        );
      });
      it('removes the imported version when a member uploads a replacement', async () => {
        vi.spyOn(globalThis, 'fetch').mockResolvedValue(
          new Response(
            new Uint8Array(readFileSync('public/img/avatar-32.png')),
            {
              headers: { 'content-type': 'image/png' },
            },
          ),
        );
        await agent.get(`/api/users/${gravatarUser}/avatar`).expect(302);
        const User = mongoose.model('User');
        const imported = (await User.findById(gravatarUser))!.get(
          'avatarVersion',
        );
        const dir = path.resolve(
          config.uploadDir,
          String(gravatarUser),
          'avatar',
        );
        expect(existsSync(path.join(dir, imported))).toBe(true);
        const remove = vi.spyOn(processor, 'removeAvatarVersion');
        await agent
          .post('/api/users-avatar')
          .set('X-Trustroots-Request', '1')
          .attach('avatar', './modules/users/tests/server/img/avatar.png')
          .expect(200);
        expect(remove).toHaveBeenCalledExactlyOnceWith(dir, imported);
        const replacement =
          await User.findById(gravatarUser).select('+gravatarImport');
        expect(replacement?.get('gravatarImport')).toBeUndefined();
        expect(existsSync(path.join(dir, imported))).toBe(false);
        expect(
          existsSync(
            path.join(dir, replacement!.get('avatarVersion'), '128.jpg'),
          ),
        ).toBe(true);
      });
      it('redirects only to the local default on provider failure', async () => {
        vi.spyOn(globalThis, 'fetch').mockResolvedValue(
          new Response(null, { status: 404 }),
        );
        const response = await agent
          .get(`/api/users/${gravatarUser}/avatar?size=64`)
          .expect(302);
        expect(response.headers.location).toBe(
          `http://${config.domain}/img/avatar-64.png`,
        );
        vi.mocked(globalThis.fetch).mockRejectedValueOnce(new Error('offline'));
        await agent
          .get(`/api/users/${gravatarUser}/avatar?size=64`)
          .expect(302)
          .expect('Location', response.headers.location);
      });
      it('Can get local image', async () => {
        const { res } = (await agent
          .get(`/api/users/${localUser}/avatar`)
          .expect(302)) as ResponseWithRawText;
        expect(res.text).toBe(
          `Found. Redirecting to http://${config.domain}/uploads-profile/${localUser}/avatar/1024.jpg?`,
        );
      });
      it('uses the default image for a legacy Facebook avatar', async () => {
        const { res } = (await agent
          .get(`/api/users/${facebookUser}/avatar`)
          .expect(302)) as ResponseWithRawText;
        expect(res.text).toBe(defaultRedirect);
      });

      it('rejects Facebook as an explicit avatar source', async () => {
        await agent
          .get(`/api/users/${gravatarUser}/avatar?source=facebook`)
          .expect(400);
      });
    });
  });
});
