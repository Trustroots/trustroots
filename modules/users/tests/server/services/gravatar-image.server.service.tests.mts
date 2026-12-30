import mongoose from 'mongoose';
import sharp from 'sharp';
import mockModule from '../../../../../testutils/server/mock-module.mts';
import { rm, readdir } from 'node:fs/promises';
import path from 'node:path';
import config from '../../../../../config/config.mts';
import processor from '../../../server/services/avatar-processing.server.service.mts';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { expect, it, vi } from 'vitest';
import {
  importGravatar,
  removeGravatarImport,
} from '../../../server/services/gravatar-image.server.service.mts';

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
    expect(upstream).toHaveBeenCalledExactlyOnceWith(
      `https://gravatar.com/avatar/${hash}?s=1024&d=404`,
      { redirect: 'error', signal: expect.any(AbortSignal) },
    );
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

  it('cleans the private input after a processor error and keeps the original selection', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(photo());
    let source = '';
    vi.spyOn(processor, 'enqueueAvatarProcessing').mockImplementation(job => {
      source = job.sourcePath;
      expect(path.basename(path.dirname(source))).toMatch(
        /^trustroots-gravatar-/,
      );
      expect(statSync(source).mode & 0o777).toBe(0o600);
      job.callback(new Error('thumbnail failure'));
      return true;
    });
    await expect(importGravatar(profile)).rejects.toThrow('thumbnail failure');
    expect(source).toBeTruthy();
    expect(existsSync(path.dirname(source))).toBe(false);
    expect(await User.collection.findOne({ _id: profile._id })).toMatchObject({
      avatarSource: 'gravatar',
    });
  });

  it('preserves the current local import and ignores missing accounts', async () => {
    const version = 'b'.repeat(32);
    await User.updateOne(
      { _id: profile._id },
      {
        $set: {
          avatarSource: 'local',
          avatarVersion: version,
          gravatarImport: { version },
        },
      },
    );
    const remove = vi.spyOn(processor, 'removeAvatarVersion');
    expect(await removeGravatarImport(profile._id)).toBeUndefined();
    expect(
      await removeGravatarImport(new mongoose.Types.ObjectId()),
    ).toBeUndefined();
    expect(remove).not.toHaveBeenCalled();
    expect(await User.collection.findOne({ _id: profile._id })).toMatchObject({
      gravatarImport: { version },
    });
  });

  it('restores a previous version even if removing the import from disk fails', async () => {
    const version = 'b'.repeat(32);
    const previousVersion = 'c'.repeat(32);
    const imported = { version, previousVersion, previousUploaded: true };
    await User.updateOne(
      { _id: profile._id },
      {
        $set: {
          avatarSource: 'none',
          avatarVersion: version,
          gravatarImport: imported,
        },
      },
    );
    const remove = vi
      .spyOn(processor, 'removeAvatarVersion')
      .mockRejectedValue(new Error('disk error'));
    const log = vi.fn();
    const service = await mockModule<
      typeof import('../../../server/services/gravatar-image.server.service.mts')
    >(
      new URL(
        '../../../server/services/gravatar-image.server.service.mts',
        import.meta.url,
      ),
      { '@trustroots/logger': log },
    );
    expect(await service.removeGravatarImport(profile._id)).toMatchObject(
      imported,
    );
    expect(log).toHaveBeenCalledExactlyOnceWith(
      'error',
      'Failed to remove imported avatar.',
      expect.objectContaining({ message: 'disk error' }),
    );
    expect(remove).toHaveBeenCalledExactlyOnceWith(directory, version);
    const saved = await User.collection.findOne({ _id: profile._id });
    expect(saved).toMatchObject({
      avatarSource: 'none',
      avatarUploaded: true,
      avatarVersion: previousVersion,
    });
    expect(saved).not.toHaveProperty('gravatarImport');
  });

  it('does not remove files if a concurrent change wins the cleanup update', async () => {
    const version = 'd'.repeat(32);
    const remove = vi.spyOn(processor, 'removeAvatarVersion');
    await User.updateOne(
      { _id: profile._id },
      {
        $set: {
          avatarSource: 'none',
          avatarVersion: version,
          gravatarImport: { version },
        },
      },
    );
    const snapshot = await User.findById(profile._id).select('+gravatarImport');
    await User.updateOne(
      { _id: profile._id },
      { $set: { avatarSource: 'local' } },
    );
    expect(await removeGravatarImport(profile._id, snapshot!)).toBeUndefined();
    expect(remove).not.toHaveBeenCalled();
  });

  it('rejects non-success statuses and misleading media types before decoding', async () => {
    const fetch = vi.spyOn(globalThis, 'fetch');
    for (const [status, type] of [
      [404, 'image/png'],
      [200, 'ximage/png'],
      [200, 'image/pngx'],
    ] as const) {
      const response = new Response(
        new Uint8Array(readFileSync('public/img/avatar-32.png')),
        { status, headers: { 'content-type': type } },
      );
      const cancel = vi.spyOn(response.body!, 'cancel');
      fetch.mockResolvedValueOnce(response);
      expect(await importGravatar(profile)).toBeUndefined();
      expect(cancel).toHaveBeenCalledOnce();
    }
  });

  it('accepts supported formats without enlarging small images and strips metadata', async () => {
    const fetch = vi.spyOn(globalThis, 'fetch');
    const queue = vi.spyOn(processor, 'enqueueAvatarProcessing');
    const sources: Buffer[] = [];
    queue.mockImplementation(job => {
      sources.push(readFileSync(job.sourcePath));
      return false;
    });
    for (const format of ['jpeg', 'webp', 'gif', 'png'] as const) {
      const bytes = await sharp('public/img/avatar-32.png')
        .toFormat(format)
        .withMetadata()
        .toBuffer();
      fetch.mockResolvedValueOnce(
        new Response(new Uint8Array(bytes), {
          headers: { 'content-type': `image/${format}; charset=binary` },
        }),
      );
      expect(await importGravatar(profile)).toBeUndefined();
    }
    expect(sources).toHaveLength(4);
    for (const source of sources) {
      const metadata = await sharp(source).metadata();
      expect(metadata).toMatchObject({ width: 32, height: 32, format: 'jpeg' });
      expect(metadata.exif).toBeUndefined();
    }
  });

  it('bounds streamed bytes and decoded pixels independently', async () => {
    const fetch = vi.spyOn(globalThis, 'fetch');
    const queue = vi
      .spyOn(processor, 'enqueueAvatarProcessing')
      .mockReturnValue(false);
    const headers = { 'content-type': 'image/png' };
    for (const extra of [0, 1]) {
      const bytes = new Uint8Array(2 * 1024 * 1024 + extra);
      bytes.set(readFileSync('public/img/avatar-32.png'));
      fetch.mockResolvedValueOnce(new Response(bytes, { headers }));
      expect(await importGravatar(profile)).toBeUndefined();
      expect(queue).toHaveBeenCalledTimes(1);
    }
    const large = await sharp({
      create: { width: 2049, height: 2048, channels: 3, background: 'white' },
    })
      .png()
      .toBuffer();
    fetch.mockResolvedValueOnce(
      new Response(new Uint8Array(large), { headers }),
    );
    await expect(importGravatar(profile)).rejects.toThrow(/pixel limit/);
    expect(queue).toHaveBeenCalledTimes(1);
  });

  it('keeps in-flight requests for different upload versions separate', async () => {
    const fetch = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async () => new Response(null, { status: 404 }));
    await Promise.all(
      ['a', 'b'].map(c =>
        importGravatar({ ...profile, avatarVersion: c.repeat(32) }),
      ),
    );
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('checks the encoded byte limit before submitting the private file', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () => photo());
    const queue = vi
      .spyOn(processor, 'enqueueAvatarProcessing')
      .mockReturnValue(false);
    const encoder = {
      metadata: async () => ({ format: 'png' }),
      resize: () => encoder,
      jpeg: () => encoder,
      toBuffer: vi
        .fn()
        .mockResolvedValueOnce(Buffer.alloc(2 * 1024 * 1024))
        .mockResolvedValueOnce(Buffer.alloc(2 * 1024 * 1024 + 1)),
    };
    const service = await mockModule<
      typeof import('../../../server/services/gravatar-image.server.service.mts')
    >(
      new URL(
        '../../../server/services/gravatar-image.server.service.mts',
        import.meta.url,
      ),
      { sharp: () => encoder },
    );
    expect(await service.importGravatar(profile)).toBeUndefined();
    expect(queue).toHaveBeenCalledOnce();
    expect(await service.importGravatar(profile)).toBeUndefined();
    expect(queue).toHaveBeenCalledOnce();
  });

  it('removes all unpublished sizes when the database write fails', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(photo());
    vi.spyOn(User.collection, 'updateOne').mockRejectedValueOnce(
      new Error('save failed'),
    );
    await expect(importGravatar(profile)).rejects.toThrow('save failed');
    expect(await readdir(directory)).toEqual([]);
  });

  it('records an existing upload and restores it after deselection', async () => {
    const avatarVersion = 'c'.repeat(32);
    await User.updateOne(
      { _id: profile._id },
      { $set: { avatarVersion, avatarUploaded: true } },
    );
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(photo());
    const version = await importGravatar({
      ...profile,
      avatarVersion,
      avatarUploaded: true,
    });
    expect(version).toMatch(/^[a-f0-9]{32}$/);
    await User.updateOne(
      { _id: profile._id },
      { $set: { avatarSource: 'none' } },
    );
    expect(await removeGravatarImport(profile._id)).toMatchObject({
      version,
      previousVersion: avatarVersion,
      previousUploaded: true,
    });
    expect(await User.collection.findOne({ _id: profile._id })).toMatchObject({
      avatarVersion,
      avatarUploaded: true,
    });
    expect(await readdir(directory)).toEqual([]);
  });

  it('clears the pointer when the import was the only photo', async () => {
    const version = 'b'.repeat(32);
    await User.updateOne(
      { _id: profile._id },
      {
        $set: {
          avatarSource: 'none',
          avatarUploaded: true,
          avatarVersion: version,
          gravatarImport: { version },
        },
      },
    );
    expect(await removeGravatarImport(profile._id)).toMatchObject({ version });
    const saved = await User.collection.findOne({ _id: profile._id });
    expect(saved).toMatchObject({ avatarUploaded: false });
    expect(saved).not.toHaveProperty('avatarVersion');
    expect(saved).not.toHaveProperty('gravatarImport');
  });

  it('keeps the replacement upload and removes only the obsolete import', async () => {
    const version = 'd'.repeat(32);
    const avatarVersion = 'e'.repeat(32);
    await User.updateOne(
      { _id: profile._id },
      {
        $set: {
          avatarSource: 'local',
          avatarVersion,
          gravatarImport: { version },
        },
      },
    );
    const remove = vi.spyOn(processor, 'removeAvatarVersion');
    expect(await removeGravatarImport(profile._id)).toBeUndefined();
    expect(remove).toHaveBeenCalledExactlyOnceWith(directory, version);
    const saved = await User.collection.findOne({ _id: profile._id });
    expect(saved).toMatchObject({ avatarVersion });
    expect(saved).not.toHaveProperty('gravatarImport');
  });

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
      new Response(new Uint8Array(readFileSync('public/img/avatar-32.png'))),

      new Response(
        '<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"/>',
        { headers },
      ),
      new Response(new Uint8Array(2 * 1024 * 1024 + 1), { headers }),
    ]) {
      upstream.mockResolvedValueOnce(response);
      expect(await importGravatar(profile)).toBeUndefined();
    }
    upstream.mockResolvedValueOnce(new Response('bad', { headers }));
    await expect(importGravatar(profile)).rejects.toThrow();
    upstream.mockRejectedValueOnce(new Error('timeout'));
    await expect(importGravatar(profile)).rejects.toThrow('timeout');
    upstream.mockResolvedValueOnce(photo());
    expect(await importGravatar(profile)).toMatch(/^[a-f0-9]{32}$/);
  });
});
