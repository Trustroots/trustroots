import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import config from '../../../../config/config.mts';
import log from '@trustroots/logger';
import processor from './avatar-processing.server.service.mts';
import type { AvatarProcessingResult } from './avatar-processing.server.types.mts';
import mongoose from 'mongoose';
import type {
  UserServerRecord,
  UserServerModel,
} from '../models/user.server.types.mts';
import sharp from 'sharp';
import { isGravatarHash } from './gravatar-cleanup.server.service.mts';

const maxBytes = 2 * 1024 * 1024;
const pending = new Map<string, Promise<string | undefined>>();
type Profile = Pick<
  UserServerRecord,
  '_id' | 'emailHash' | 'avatarVersion' | 'avatarUploaded'
>;

async function download(hash: string) {
  const response = await fetch(
    `https://gravatar.com/avatar/${hash}?s=1024&d=404`,
    { redirect: 'error', signal: AbortSignal.timeout(5000) },
  );
  if (
    response.status !== 200 ||
    !response.body ||
    !/^image\/(jpeg|png|gif|webp)(;|$)/i.test(
      response.headers.get('content-type') ?? '',
    )
  ) {
    await response.body?.cancel();
    return;
  }
  const chunks: Buffer[] = [];
  let length = 0;
  for await (const chunk of response.body) {
    length += chunk.byteLength;
    if (length > maxBytes) return;
    chunks.push(Buffer.from(chunk));
  }
  // Serve freshly encoded raster pixels only. Never pass through provider headers or metadata.
  const input = sharp(Buffer.concat(chunks), { limitInputPixels: 2048 * 2048 });
  const { format } = await input.metadata();
  if (!['jpeg', 'png', 'gif', 'webp'].includes(format)) return;
  return input
    .resize(1024, 1024, { withoutEnlargement: true })
    .jpeg()
    .toBuffer();
}

async function saveFirstPhoto(profile: Profile, hash: string) {
  const image = await download(hash);
  if (!image || image.length > maxBytes) return;
  const dir = await mkdtemp(path.join(tmpdir(), 'trustroots-gravatar-'));
  const sourcePath = path.join(dir, 'source.jpg');
  try {
    await writeFile(sourcePath, image, { mode: 0o600 });
    const result = await new Promise<AvatarProcessingResult | undefined>(
      (resolve, reject) => {
        if (
          !processor.enqueueAvatarProcessing({
            userId: profile._id,
            sourcePath,
            callback(error, processed) {
              if (error) reject(error);
              else resolve(processed);
            },
          })
        )
          resolve(undefined);
      },
    );
    if (!result) return;
    let published = false;
    try {
      const User = mongoose.model<UserServerRecord, UserServerModel>('User');
      const { version } = result;
      const saved = await User.updateOne(
        {
          _id: profile._id,
          avatarSource: 'gravatar',
          emailHash: hash,
          avatarVersion: profile.avatarVersion ?? null,
        },
        {
          $set: {
            avatarSource: 'local',
            avatarUploaded: true,
            avatarVersion: version,
            gravatarImport: {
              version,
              previousUploaded: profile.avatarUploaded,
              previousVersion: profile.avatarVersion,
            },
          },
        },
      ).exec();
      published = saved.modifiedCount === 1;
      if (published) return version;
    } finally {
      if (!published)
        await processor.removeAvatarVersion(
          result.avatarDirectory,
          result.version,
        );
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

/** Only import after checking profile visibility and the selected source. */
export async function importGravatar(profile: Profile) {
  const hash = profile.emailHash;
  if (!isGravatarHash(hash)) return;
  const key = `${profile._id}:${hash}:${profile.avatarVersion ?? ''}`;
  const active = pending.get(key);
  if (active) return active;
  if (pending.size >= 12) return;
  const request = saveFirstPhoto(profile, hash)
    .catch(() => undefined)
    .finally(() => pending.delete(key));
  pending.set(key, request);
  return request;
}

// A member may have had a local upload before the import. Restore its pointer
// only when deselecting the imported version, never over a newer upload.
export async function removeGravatarImport(
  id: Profile['_id'],
  snapshot?: UserServerRecord,
) {
  const User = mongoose.model<UserServerRecord, UserServerModel>('User');
  const current =
    snapshot ??
    (await User.findById(
      id,
      'avatarVersion avatarSource +gravatarImport',
    ).exec());
  const imported = current?.gravatarImport;
  if (!current || !imported) return;
  const restore = current.avatarVersion === imported.version;
  if (restore && current.avatarSource !== 'none') return;
  const result = await User.updateOne(
    {
      _id: id,
      'gravatarImport.version': imported.version,
      avatarVersion: current.avatarVersion,
      avatarSource: current.avatarSource,
    },
    {
      $unset: {
        gravatarImport: 1,
        ...(restore && !imported.previousVersion ? { avatarVersion: 1 } : {}),
      },
      ...(restore && {
        $set: {
          avatarUploaded: !!imported.previousUploaded,
          avatarVersion: imported.previousVersion,
        },
      }),
    },
  ).exec();
  if (!result.modifiedCount) return;
  try {
    await processor.removeAvatarVersion(
      path.resolve(config.uploadDir, String(id), 'avatar'),
      imported.version,
    );
  } catch (error) {
    log(
      'error',
      'Failed to remove imported avatar.',
      error as Record<string, unknown>,
    );
  }
  return restore ? imported : undefined;
}
