import mongoose from 'mongoose';
import { rm, readdir } from 'node:fs/promises';
import path from 'node:path';
import config from '../../../../../config/config.mts';
import processor from '../../../server/services/avatar-processing.server.service.mts';
import { readFileSync } from 'node:fs';
import { expect, it, vi } from 'vitest';
import { importGravatar } from '../../../server/services/gravatar-image.server.service.mts';

const photo = () =>
  new Response(new Uint8Array(readFileSync('public/img/avatar-32.png')), {
    headers: { 'content-type': 'image/png' },
  });
const User = mongoose.model('User');
const hash = '8'.repeat(32);
const profile = { _id: new mongoose.Types.ObjectId(), emailHash: hash };
const directory = path.resolve(config.uploadDir, String(profile._id), 'avatar');
describe('Account-bound Gravatar delivery', () => {
  beforeEach(async () => {
    await User.collection.insertOne({ ...profile, avatarSource: 'gravatar' });
  });
  afterEach(async () => {
    vi.restoreAllMocks();
    await rm(directory, { recursive: true, force: true });
    await User.deleteOne({ _id: profile._id });
  });

  it('coalesces requests and publishes all local sizes together', async () => {
    const upstream = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async () => photo());
    const [one, two] = await Promise.all([
      importGravatar(profile),
      importGravatar(profile),
    ]);
    expect(one).toMatch(/^[a-f0-9]{32}$/);
    expect(two).toBe(one);
    expect(upstream).toHaveBeenCalledTimes(1);
    expect(await readdir(path.join(directory, one!))).toEqual(
      expect.arrayContaining(processor.avatarSizes.map(size => size + '.jpg')),
    );
    expect(await User.collection.findOne({ _id: profile._id })).toMatchObject({
      avatarSource: 'local',
      avatarVersion: one,
      avatarUploaded: true,
    });
  });

  it('leaves the selection unchanged when processing is busy', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(photo());
    vi.spyOn(processor, 'enqueueAvatarProcessing').mockReturnValue(false);
    expect(await importGravatar(profile)).toBeUndefined();
    expect(await User.collection.findOne({ _id: profile._id })).toMatchObject({
      avatarSource: 'gravatar',
    });
  });

  it.each(['delete', 'switch', 'competing save'])(
    'handles a concurrent %s during a download',
    async action => {
      const winner = 'a'.repeat(32);
      vi.spyOn(globalThis, 'fetch').mockImplementation(async () => {
        if (action === 'delete') await User.deleteOne({ _id: profile._id });
        else
          await User.updateOne(
            { _id: profile._id },
            {
              $set:
                action === 'switch'
                  ? { avatarSource: 'none' }
                  : { avatarVersion: winner },
            },
          );
        return photo();
      });
      const result = await importGravatar(profile);
      expect(result).toBeUndefined();
      expect(await readdir(directory)).toEqual([]);
      if (action === 'competing save')
        expect((await User.findById(profile._id))?.get('avatarVersion')).toBe(
          winner,
        );
    },
  );

  it('limits concurrent upstream downloads', async () => {
    const upstream = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(new Response(null, { status: 404 }));
    const pending = Array.from({ length: 13 }, () =>
      importGravatar({ ...profile, _id: new mongoose.Types.ObjectId() }),
    );
    await Promise.all(pending);
    expect(upstream).toHaveBeenCalledTimes(12);
  });

  it('rejects invalid hashes, redirects, failures and non-raster or oversized bodies without caching them', async () => {
    const upstream = vi.spyOn(globalThis, 'fetch');
    expect(
      await importGravatar({ ...profile, emailHash: '../bad' }),
    ).toBeUndefined();
    expect(upstream).not.toHaveBeenCalled();
    const headers = { 'content-type': 'image/png' };

    for (const response of [
      new Response(null, { status: 302 }),
      new Response(null, { status: 200 }),
      new Response('html'),
      new Response('bad', { headers }),
      new Response(
        '<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"/>',
        { headers },
      ),
      new Response(new Uint8Array(2 * 1024 * 1024 + 1), { headers }),
    ]) {
      upstream.mockResolvedValueOnce(response);
      expect(await importGravatar(profile)).toBeUndefined();
    }
    upstream.mockRejectedValueOnce(new Error('timeout'));
    expect(await importGravatar(profile)).toBeUndefined();
    upstream.mockResolvedValueOnce(photo());
    expect(await importGravatar(profile)).toMatch(/^[a-f0-9]{32}$/);
  });
});
