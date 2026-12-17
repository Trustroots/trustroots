import { expect, vi, type Mock } from 'vitest';
import {
  stubMethod,
  restoreMocks,
} from '../../../../testutils/server/mocks.mts';
import assert from 'assert';
import mongoose from 'mongoose';
import realFs from 'node:fs';
import { IncomingMessage } from 'node:http';
import { Socket } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import realSharp from 'sharp';
import { default as urlslugs } from '../../../../config/lib/mongoose-url-slugs.mts';
import mockModule from '../../../../testutils/server/mock-module.mts';
type Stub = Mock;
type CircleFields = Partial<
  import('../../../../testutils/server/model-contracts.mts').TribeRecord
> & { _id: string };
type Circle = CircleFields & {
  save: Stub;
  validate: Stub;
  toJSON(): CircleFields;
};
type ResponseBody = Partial<CircleFields> & { message?: string };
interface MockResponse {
  statusCode: number;
  body: ResponseBody;
  status(code: number): MockResponse;
  json(body: unknown): MockResponse;
  send(body: unknown): MockResponse;
}
type FileSystem = Record<
  'mkdir' | 'chmod' | 'open' | 'rename' | 'rm' | 'stat',
  Stub
>;
type Query = Record<'select' | 'sort' | 'exec', Stub>;
type TribeStub = Stub & Record<'find' | 'findById' | 'findByIdAndDelete', Stub>;
type Controller =
  typeof import('../../server/controllers/admin.circles.server.controller.mts').default;

function response(): MockResponse {
  return {
    statusCode: 200,
    body: {},
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(body) {
      this.body = body as ResponseBody;
      return this;
    },
    send(body) {
      return this.json(body);
    },
  };
}

describe('Admin circles controller', () => {
  let controller: Controller;
  let Tribe: TribeStub;
  let fs: FileSystem;
  let sharp: Stub;
  let image: Record<'rotate' | 'jpeg' | 'webp' | 'resize' | 'toFile', Stub> & {
    metadata: Stub;
  };
  let lockHandle: Record<'writeFile' | 'close', Stub>;
  let uploadFile: Stub;
  let circle: Circle;
  let query: Query;
  let findOrganisers: Stub;
  let countOrganisers: Stub;
  let config: { circleImagesDir: string };
  let res: MockResponse;
  const failure = new Error('Storage unavailable');
  const missing = Object.assign(new Error('Missing'), { code: 'ENOENT' });

  afterEach(() => {
    restoreMocks();
  });

  beforeEach(async () => {
    circle = {
      _id: 'circle-1',
      slug: 'walkers',
      image: false,
      public: false,
      save: vi.fn(),
      validate: vi.fn().mockResolvedValue(undefined),
      toJSON: () => ({ ...circle }),
    };
    circle.save.mockResolvedValue(circle);
    Tribe = Object.assign(
      vi.fn(function (data: Partial<CircleFields>) {
        Object.assign(circle, data);
        return circle;
      }),
      {
        find: vi.fn(),
        findById: vi.fn(),
        findByIdAndDelete: vi.fn(),
      },
    );
    query = {
      select: vi.fn().mockReturnThis(),
      sort: vi.fn().mockReturnThis(),
      exec: vi.fn().mockResolvedValue(circle),
    };
    Tribe.find = vi.fn().mockReturnValue(query);
    Tribe.findById = vi.fn().mockReturnValue(query);
    Tribe.findByIdAndDelete = vi.fn().mockResolvedValue(undefined);
    lockHandle = {
      writeFile: vi.fn().mockResolvedValue(undefined),
      close: vi.fn().mockResolvedValue(undefined),
    };
    fs = {
      mkdir: vi.fn().mockResolvedValue(undefined),
      chmod: vi.fn().mockResolvedValue(undefined),
      open: vi.fn().mockResolvedValue(lockHandle),
      rename: vi.fn().mockResolvedValue(undefined),
      rm: vi.fn().mockResolvedValue(undefined),
      stat: vi.fn().mockResolvedValue({ mtimeMs: 0 }),
    };
    image = {
      metadata: vi.fn().mockResolvedValue({ width: 8, height: 8 }),
      rotate: vi.fn().mockReturnThis(),
      jpeg: vi.fn().mockReturnThis(),
      webp: vi.fn().mockReturnThis(),
      resize: vi.fn().mockReturnThis(),
      toFile: vi.fn().mockResolvedValue(undefined),
    };
    sharp = vi.fn().mockReturnValue(image);
    uploadFile = vi.fn();
    findOrganisers = vi.fn();
    countOrganisers = vi.fn();
    config = { circleImagesDir: '/circle-images' };
    controller = (
      await mockModule<{ default: Controller }>(
        new URL(
          '../../server/controllers/admin.circles.server.controller.mts',
          import.meta.url,
        ),
        {
          mongoose: {
            Types: mongoose.Types,
            model: (name: string) =>
              name === 'Tribe'
                ? Tribe
                : { find: findOrganisers, countDocuments: countOrganisers },
          },
          'node:fs': { promises: fs },
          sharp,
          '../../../../config/config': config,
          '../../../core/server/services/error.server.service': {
            sendBadRequest: (res: MockResponse, err: Error) =>
              res.status(400).send({ message: err.message }),
          },
          '../../../core/server/services/file-upload.service': { uploadFile },
        },
      )
    ).default;
    res = response();
  });

  it('lists the catalogue sorted by label', async () => {
    query.exec.mockResolvedValue([circle]);
    await controller.list({}, res);
    assert.deepStrictEqual(res.body, [circle]);
    expect(query.sort.mock.calls.map(args => args.slice(0, 1))).toContainEqual([
      { label: 1 },
    ]);
    expect(query.select).toHaveBeenCalledTimes(1);
  });

  it('reads an existing circle', async () => {
    await controller.get({ params: { circle: 'circle-1' } }, res);
    assert.strictEqual(res.body, circle);
    expect(
      Tribe.findById.mock.calls.map(args => args.slice(0, 1)),
    ).toContainEqual(['circle-1']);
  });

  it('resolves current organiser details and retains deleted assignments', async () => {
    const existing = new mongoose.Types.ObjectId();
    const deleted = new mongoose.Types.ObjectId();
    circle.organiserIds = [existing, deleted];
    const unassigned = {
      ...circle,
      organiserIds: undefined,
      toJSON: () => ({ label: 'Unassigned' }),
    };
    query.exec.mockResolvedValue([circle, unassigned]);
    const select = vi.fn().mockReturnThis();
    findOrganisers.mockReturnValue({
      select,
      lean: () => ({
        exec: async () => [
          {
            _id: existing,
            username: 'examplemember',
            displayName: 'Example Member',
          },
        ],
      }),
    });
    await controller.list({}, res);
    expect(findOrganisers).toHaveBeenCalledExactlyOnceWith({
      _id: { $in: [String(existing), String(deleted)] },
    });
    expect(select).toHaveBeenCalledExactlyOnceWith('username displayName');
    const result = res.body as unknown as { organisers: unknown[] }[];
    assert.deepStrictEqual(result[0].organisers, [
      {
        _id: String(existing),
        username: 'examplemember',
        displayName: 'Example Member',
      },
      { _id: String(deleted), username: undefined, displayName: undefined },
    ]);
    assert.deepStrictEqual(result[1].organisers, []);
  });

  it('checks and saves organiser assignments when creating a circle', async () => {
    const organiser = new mongoose.Types.ObjectId();
    countOrganisers.mockReturnValue({ exec: async () => 1 });
    await controller.create(
      { body: { label: 'Walkers', organiserIds: [String(organiser)] } },
      res,
    );
    assert.strictEqual(res.statusCode, 201);
    assert.deepStrictEqual(res.body.organiserIds, [organiser]);
    expect(countOrganisers).toHaveBeenCalledExactlyOnceWith({
      _id: { $in: [String(organiser)] },
    });
  });

  it('validates organiser assignments before saving', async () => {
    const existing = new mongoose.Types.ObjectId();
    const added = new mongoose.Types.ObjectId();
    circle.organiserIds = [existing];
    const body = {
      label: 'Walkers',
      organiserIds: JSON.stringify([String(existing), String(added)]),
    };
    const request = { params: { circle: 'circle-1' }, body };
    countOrganisers.mockReturnValue({ exec: async () => 1 });
    await controller.update(request, res);
    assert.deepStrictEqual(res.body.organiserIds, [existing, added]);
    expect(countOrganisers).toHaveBeenCalledWith({
      _id: { $in: [String(added)] },
    });

    countOrganisers.mockReturnValue({ exec: async () => 0 });
    const malformed = 'Enter valid organiser IDs.';
    countOrganisers.mockClear();
    const invalidJson = response();
    await controller.update(
      { ...request, body: { ...body, organiserIds: '{' } },
      invalidJson,
    );
    assert.strictEqual(invalidJson.statusCode, 400);
    assert.strictEqual(
      invalidJson.body.message,
      'Enter organiser IDs as a JSON array.',
    );

    for (const organiserIds of [
      {},
      [[String(added)]],
      ['invalid'],
      [`x${added}`],
      [`${added}x`],
    ]) {
      const invalid = response();
      await controller.update(
        { ...request, body: { ...body, organiserIds } },
        invalid,
      );
      assert.strictEqual(invalid.statusCode, 400);
      assert.strictEqual(invalid.body.message, malformed);
    }
    expect(countOrganisers).not.toHaveBeenCalled();

    const duplicate = response();
    await controller.update(
      {
        ...request,
        body: {
          ...body,
          organiserIds: [String(added), String(added).toUpperCase()],
        },
      },
      duplicate,
    );
    assert.strictEqual(duplicate.statusCode, 400);
    assert.strictEqual(duplicate.body.message, 'An organiser is listed twice.');

    const unknown = response();
    await controller.update(
      {
        ...request,
        body: {
          ...body,
          organiserIds: [String(new mongoose.Types.ObjectId())],
        },
      },
      unknown,
    );
    assert.strictEqual(unknown.statusCode, 400);
    assert.strictEqual(
      unknown.body.message,
      'An organiser account could not be found.',
    );
    await controller.update(
      { ...request, body: { ...body, organiserIds: [] } },
      res,
    );
    assert.deepStrictEqual(res.body.organiserIds, []);
    expect(circle.save).toHaveBeenCalledTimes(2);
  });

  for (const method of ['get', 'update'] as const) {
    it(`${method} returns 404 for an absent circle`, async () => {
      query.exec.mockResolvedValue(null);
      await controller[method]({ params: { circle: 'missing' } }, res);
      assert.strictEqual(res.statusCode, 404);
      assert.strictEqual(res.body.message, 'Circle not found.');
    });
  }

  for (const method of ['list', 'get', 'update'] as const) {
    it(`${method} reports database errors`, async () => {
      query.exec.mockRejectedValue(failure);
      await controller[method]({ params: { circle: 'circle-1' } }, res);
      assert.strictEqual(res.statusCode, 400);
      assert.strictEqual(res.body.message, failure.message);
    });
  }

  for (const [value, expected] of [
    [undefined, true],
    [false, false],
    [true, true],
    ['true', true],
    ['false', false],
  ]) {
    it(`creates with public=${value}`, async () => {
      await controller.create(
        {
          body: {
            label: 'Walkers',
            public: value,
            attribution: '',
            attribution_url: '',
          },
        },
        res,
      );
      assert.strictEqual(res.statusCode, 201);
      assert.strictEqual(res.body.public, expected);
      assert.strictEqual(res.body.attribution, undefined);
      assert.strictEqual(res.body.attribution_url, undefined);
      expect(sharp).not.toHaveBeenCalled();
    });
  }

  it('updates optional metadata and preserves omitted visibility', async () => {
    await controller.update(
      {
        params: { circle: 'circle-1' },
        body: {
          label: 'Walkers',
          attribution: 'Example artist',
          attribution_url: 'https://example.org',
        },
      },
      res,
    );
    assert.strictEqual(res.body.public, false);
    assert.strictEqual(res.body.attribution, 'Example artist');
    assert.strictEqual(res.body.attribution_url, 'https://example.org');
    assert(res.body.modified instanceof Date);
  });

  for (const method of ['create', 'update'] as const) {
    it(`${method} generates canonical and responsive images and removes the upload`, async () => {
      await controller[method](
        {
          params: { circle: 'circle-1' },
          body: { label: 'Walkers' },
          file: { path: '/upload.png' },
        },
        res,
      );
      assert.strictEqual(res.body.image, true);
      expect(circle.save).toHaveBeenCalledTimes(1);
      expect(fs.mkdir.mock.calls.map(args => args.slice(0, 2))).toContainEqual([
        expect.stringMatching(
          /\/circle-images\/\.staging-walkers-[^/]+\/variants$/,
        ),
        expect.objectContaining({ recursive: true }),
      ]);
      expect(
        image.toFile.mock.calls.map(args => args.slice(0, 1)),
      ).toContainEqual([expect.stringMatching(/\/canonical\.jpg$/)]);
      for (const size of ['120x120', '742x496', '906x240', '1400x900']) {
        for (const ext of ['jpg', 'webp'])
          expect(
            image.toFile.mock.calls.map(args => args.slice(0, 1)),
          ).toContainEqual([
            expect.stringMatching(new RegExp(`/variants/${size}\\.${ext}$`)),
          ]);
      }
      expect(fs.rename.mock.calls.map(args => args.slice(0, 2))).toContainEqual(
        [
          expect.stringMatching(/\/canonical\.jpg$/),
          '/circle-images/walkers.jpg',
        ],
      );
      expect(fs.rename.mock.calls.map(args => args.slice(0, 2))).toContainEqual(
        [expect.stringMatching(/\/variants$/), '/circle-images/walkers'],
      );
      expect(
        image.rotate.mock.calls.map(args => args.slice(0, 0)),
      ).toContainEqual([]);
      expect(sharp.mock.calls.map(args => args.slice(0, 2))).toContainEqual([
        '/upload.png',
        {
          animated: false,
          limitInputPixels: 50_000_000,
        },
      ]);
      expect(fs.open.mock.calls.map(args => args.slice(0, 3))).toContainEqual([
        '/circle-images/.staging-lock-walkers',
        'wx',
        0o600,
      ]);
      expect(fs.rm.mock.calls.map(args => args.slice(0, 2))).toContainEqual([
        '/circle-images/.staging-lock-walkers',
        {
          recursive: true,
          force: true,
        },
      ]);
      expect(fs.rm.mock.calls.map(args => args.slice(0, 2))).toContainEqual([
        '/upload.png',
        {
          recursive: true,
          force: true,
        },
      ]);
    });
  }

  it('explains how to correct an unsupported or corrupt image upload', async () => {
    image.metadata.mockImplementation(() =>
      Promise.reject('Input file contains unsupported image format'),
    );
    await controller.create(
      { body: { label: 'Walkers' }, file: { path: '/upload.bin' } },
      res,
    );
    assert.strictEqual(res.statusCode, 400);
    assert.match(res.body.message || '', /valid JPEG, PNG, or GIF/i);
    assert.match(res.body.message || '', /50 million pixels/i);
    expect(circle.save).not.toHaveBeenCalled();
    expect(fs.rename).not.toHaveBeenCalled();
  });

  it('keeps unexpected image metadata failures generic and creates no staging files', async () => {
    image.metadata.mockRejectedValue(failure);
    await controller.create(
      { body: { label: 'Walkers' }, file: { path: '/upload.png' } },
      res,
    );
    assert.strictEqual(res.statusCode, 400);
    assert.strictEqual(res.body.message, failure.message);
    expect(circle.save).not.toHaveBeenCalled();
    expect(fs.mkdir).toHaveBeenCalledExactlyOnceWith('/circle-images', {
      recursive: true,
    });
    expect(fs.rename).not.toHaveBeenCalled();
  });

  it('converts decoder failures during canonical output into an image error', async () => {
    image.toFile.mockRejectedValue(
      new Error('Input buffer has corrupt header'),
    );
    await controller.create(
      { body: { label: 'Walkers' }, file: { path: '/corrupt.png' } },
      res,
    );
    assert.strictEqual(res.statusCode, 400);
    assert.match(res.body.message || '', /valid JPEG, PNG, or GIF/i);
    assert.match(res.body.message || '', /50 million pixels/i);
    expect(circle.save).not.toHaveBeenCalled();
    expect(fs.rename).not.toHaveBeenCalled();
  });

  it('rejects images whose dimensions exceed the pixel limit before publication', async () => {
    image.metadata.mockResolvedValue({ width: 7100, height: 7100 });
    await controller.create(
      { body: { label: 'Walkers' }, file: { path: '/large.png' } },
      res,
    );
    assert.strictEqual(res.statusCode, 400);
    assert.match(res.body.message || '', /50 million pixels/i);
    expect(circle.save).not.toHaveBeenCalled();
    expect(fs.rename).not.toHaveBeenCalled();
  });

  it('continues to bounded decoding when metadata does not report dimensions', async () => {
    image.metadata.mockResolvedValue({});
    await controller.create(
      { body: { label: 'Walkers' }, file: { path: '/upload.png' } },
      res,
    );
    assert.strictEqual(res.statusCode, 201);
    assert.strictEqual(res.body.image, true);
    expect(sharp.mock.calls.map(args => args.slice(0, 2))).toContainEqual([
      '/upload.png',
      {
        animated: false,
        limitInputPixels: 50_000_000,
      },
    ]);
  });

  it('publishes real image variants with web-server traversal permissions', async () => {
    const directory = await realFs.promises.mkdtemp(
      path.join(os.tmpdir(), 'circle-images-'),
    );
    config.circleImagesDir = directory;
    for (const name of Object.keys(fs) as Array<keyof FileSystem>) {
      fs[name].mockImplementation((...args: unknown[]) =>
        Reflect.apply(realFs.promises[name], realFs.promises, args),
      );
    }
    sharp.mockImplementation(realSharp);
    const upload = path.join(directory, 'upload.png');
    try {
      await realSharp({
        create: { width: 8, height: 8, channels: 3, background: '#123456' },
      })
        .png()
        .toFile(upload);
      await controller.create(
        { body: { label: 'Walkers' }, file: { path: upload } },
        res,
      );
      assert.strictEqual(res.statusCode, 201);
      const variants = path.join(directory, 'walkers');
      assert.strictEqual(
        (await realFs.promises.stat(variants)).mode & 0o777,
        0o755,
      );
      for (const size of ['120x120', '742x496', '906x240', '1400x900']) {
        for (const extension of ['jpg', 'webp']) {
          const metadata = await realSharp(
            path.join(variants, `${size}.${extension}`),
          ).metadata();
          assert.strictEqual(`${metadata.width}x${metadata.height}`, size);
        }
      }
    } finally {
      await realFs.promises.rm(directory, { recursive: true, force: true });
    }
  });

  it('creates a missing image root before acquiring the upload lock', async () => {
    const parent = await realFs.promises.mkdtemp(
      path.join(os.tmpdir(), 'circle-image-root-'),
    );
    const directory = path.join(parent, 'uploads-circle');
    config.circleImagesDir = directory;
    for (const name of Object.keys(fs) as Array<keyof FileSystem>) {
      fs[name].mockImplementation((...args: unknown[]) =>
        Reflect.apply(realFs.promises[name], realFs.promises, args),
      );
    }
    sharp.mockImplementation(realSharp);
    const upload = path.join(parent, 'upload.png');
    try {
      await realSharp({
        create: { width: 8, height: 8, channels: 3, background: '#123456' },
      })
        .png()
        .toFile(upload);
      await controller.create(
        { body: { label: 'Walkers' }, file: { path: upload } },
        res,
      );
      assert.strictEqual(res.statusCode, 201);
      assert(
        (
          await realFs.promises.stat(path.join(directory, 'walkers.jpg'))
        ).isFile(),
      );
    } finally {
      await realFs.promises.rm(parent, { recursive: true, force: true });
    }
  });

  it('rolls back a colliding create without regenerating its published slug', async () => {
    const schema = new mongoose.Schema({
      label: String,
      image: Boolean,
      modified: Date,
    });
    schema.plugin(urlslugs('label', { generator: () => 'walkers' }));
    const Probe =
      mongoose.models.AdminCircleCollisionProbe ||
      mongoose.model('AdminCircleCollisionProbe', schema);
    const available = Probe.find();
    const occupied = Probe.find();
    stubMethod(available, 'exec').mockResolvedValue([]);
    stubMethod(occupied, 'exec').mockResolvedValue([{ get: () => 'walkers' }]);
    const find = stubMethod(Probe, 'find');
    find.mockReturnValueOnce(available);
    // A competing create commits after initial validation. A second validation
    // would silently choose walkers-2, after publishing this upload at walkers.
    find.mockReturnValue(occupied);
    const duplicate = Object.assign(new Error('Duplicate slug'), {
      code: 11000,
    });
    const insert = stubMethod(Probe.collection, 'insertOne').mockRejectedValue(
      duplicate,
    );
    Tribe.mockImplementation(function (data) {
      return new Probe(data);
    });
    await controller.create(
      { body: { label: 'Walkers!' }, file: { path: '/upload.png' } },
      res,
    );
    assert.strictEqual(res.statusCode, 400);
    expect(find).toHaveBeenCalledTimes(1);
    expect(insert).toHaveBeenCalledTimes(1);
    assert.strictEqual(insert.mock.calls[0][0].slug, 'walkers');
    expect(fs.rename.mock.calls.map(args => args.slice(0, 2))).toContainEqual([
      expect.stringMatching(/previous-variants$/),
      '/circle-images/walkers',
    ]);
  });

  it('keeps existing images when setting publication permissions fails', async () => {
    fs.chmod.mockRejectedValue(failure);
    await controller.update(
      {
        params: { circle: 'circle-1' },
        body: { label: 'Walkers' },
        file: { path: '/upload.png' },
      },
      res,
    );
    assert.strictEqual(res.statusCode, 400);
    expect(circle.save).not.toHaveBeenCalled();
    expect(fs.rename).not.toHaveBeenCalled();
  });

  it('reports validation failures before any circle is saved', async () => {
    circle.save.mockRejectedValue(failure);
    await controller.create({ body: {} }, res);
    assert.strictEqual(res.statusCode, 400);
    expect(Tribe.findByIdAndDelete).not.toHaveBeenCalled();
  });

  it('cleans failed uploads even before the first save', async () => {
    circle.save.mockRejectedValue(failure);
    await controller.create({ body: {}, file: { path: '/upload.png' } }, res);
    assert.strictEqual(res.statusCode, 400);
    expect(fs.rm.mock.calls.map(args => args.slice(0, 2))).toContainEqual([
      '/upload.png',
      {
        recursive: true,
        force: true,
      },
    ]);
  });

  it('leaves existing assets in place when image generation fails', async () => {
    image.toFile.mockRejectedValue(failure);
    await controller.create(
      {
        body: { label: 'Walkers', color: '1e3a8a' },
        file: { path: '/upload.png' },
      },
      res,
    );
    assert.strictEqual(res.statusCode, 400);
    assert.strictEqual(res.body.message, failure.message);
    expect(circle.save).not.toHaveBeenCalled();
    expect(Tribe.findByIdAndDelete).not.toHaveBeenCalled();
    expect(fs.rename).not.toHaveBeenCalled();
    expect(fs.rm.mock.calls.map(args => args.slice(0, 2))).toContainEqual([
      expect.stringMatching(/\/\.staging-walkers-/),
      {
        recursive: true,
        force: true,
      },
    ]);
  });

  it('cleans an upload when the update target is absent', async () => {
    query.exec.mockResolvedValue(null);
    await controller.update({ params: {}, file: { path: '/upload.png' } }, res);
    assert.strictEqual(res.statusCode, 404);
    expect(fs.rm).toHaveBeenCalledTimes(1);
  });

  it('ignores missing temporary uploads during cleanup', async () => {
    fs.rm.mockRejectedValue(missing);
    await controller.create({ body: {}, file: { path: '/upload.png' } }, res);
    assert.strictEqual(res.statusCode, 201);
  });

  it('surfaces unexpected cleanup failures', async () => {
    fs.rm.mockRejectedValue(failure);
    await assert.rejects(
      controller.update(
        { params: {}, body: {}, file: { path: '/upload.png' } },
        res,
      ),
      /Storage unavailable/,
    );
  });

  it('keeps image files on the original slug when a save changes it', async () => {
    circle.image = true;
    circle.save.mockImplementation(async () => {
      circle.slug = 'renamed';
      return circle;
    });
    await controller.update({ params: {}, body: {} }, res);
    assert.strictEqual(res.statusCode, 200);
    expect(fs.rename).not.toHaveBeenCalled();
    expect(fs.open).not.toHaveBeenCalled();
  });

  it('passes JSON requests through the upload middleware', () => {
    const next = vi.fn();
    const req = Object.assign(new IncomingMessage(new Socket()), {
      is: () => false,
    });
    controller.processImageUpload(req, res, next);
    expect(next).toHaveBeenCalledTimes(1);
    expect(uploadFile).not.toHaveBeenCalled();
  });

  it('rejects a non-hexadecimal colour before saving or processing', async () => {
    for (const color of ['zzzzzz', 123456]) {
      await controller.create({ body: { label: 'Walkers', color } }, res);
      assert.strictEqual(res.statusCode, 400);
      assert.strictEqual(res.body.message, 'Please choose a valid colour.');
    }
    expect(circle.save).not.toHaveBeenCalled();
    expect(sharp).not.toHaveBeenCalled();
  });

  it('rejects an oversized or non-text description before saving', async () => {
    for (const description of ['x'.repeat(4001), 12]) {
      await controller.create(
        { body: { label: 'Walkers', color: '1e3a8a', description } },
        res,
      );
      assert.strictEqual(res.statusCode, 400);
      assert.strictEqual(
        res.body.message,
        'Please keep the description under 4000 characters.',
      );
    }
    expect(circle.save).not.toHaveBeenCalled();
  });

  it('keeps the stored colour when the submitted colour is blank', async () => {
    circle.color = 'e74c3c';
    await controller.update(
      {
        params: { circle: 'circle-1' },
        body: { label: 'Walkers', color: '' },
      },
      res,
    );
    assert.strictEqual(res.statusCode, 200);
    assert.strictEqual(circle.color, 'e74c3c');
  });

  for (const slug of ['../outside', undefined]) {
    it(`rejects an unsafe or absent slug (${slug}) before writing image files`, async () => {
      circle.slug = slug;
      await controller.update(
        {
          params: { circle: 'circle-1' },
          body: { label: 'Walkers', color: '1e3a8a' },
          file: { path: '/upload.png' },
        },
        res,
      );
      assert.strictEqual(res.statusCode, 400);
      assert.strictEqual(
        res.body.message,
        'Circle slug is not safe for image storage.',
      );
      expect(sharp).not.toHaveBeenCalled();
      expect(circle.save).not.toHaveBeenCalled();
    });
  }

  it('unsets cleared attribution fields', async () => {
    const document = new mongoose.Schema({
      label: String,
      color: String,
      public: Boolean,
      attribution: String,
      attribution_url: String,
      description: String,
      image: Boolean,
      slug: String,
      modified: Date,
    });
    const Probe =
      mongoose.models.AdminCircleUnsetProbe ||
      mongoose.model('AdminCircleUnsetProbe', document);
    const stored = new Probe();
    stored.init({
      _id: new mongoose.Types.ObjectId(),
      label: 'Walkers',
      color: '1e3a8a',
      public: true,
      attribution: 'Artist',
      attribution_url: 'https://example.org/artist',
      description: 'Keep',
      image: false,
      slug: 'walkers',
    });
    stored.save = vi.fn().mockResolvedValue(stored);
    stored.validate = vi.fn().mockResolvedValue(undefined);
    stored.toJSON = () => stored.toObject();
    query.exec.mockResolvedValue(stored);
    await controller.update(
      {
        params: { circle: 'circle-1' },
        body: {
          label: 'Walkers',
          color: 'e74c3c',
          public: true,
          attribution: '   ',
          attribution_url: '',
          description: 'Keep',
        },
      },
      res,
    );
    assert.strictEqual(res.statusCode, 200);
    assert.deepStrictEqual(stored.getChanges().$unset, {
      attribution: 1,
      attribution_url: 1,
    });
    assert.strictEqual(stored.color, 'e74c3c');
  });

  it('restores the previous image when saving fails after processing', async () => {
    circle.image = true;
    circle.save.mockRejectedValue(failure);
    await controller.update(
      {
        params: { circle: 'circle-1' },
        body: { label: 'Walkers', color: '1e3a8a' },
        file: { path: '/upload.png' },
      },
      res,
    );
    assert.strictEqual(res.statusCode, 400);
    expect(fs.rename.mock.calls.map(args => args.slice(0, 2))).toContainEqual([
      expect.stringMatching(/previous-canonical\.jpg$/),
      '/circle-images/walkers.jpg',
    ]);
    expect(fs.rename.mock.calls.map(args => args.slice(0, 2))).toContainEqual([
      expect.stringMatching(/previous-variants$/),
      '/circle-images/walkers',
    ]);
  });

  it('publishes generated images when no previous files exist', async () => {
    fs.rename.mockImplementation(async (_from: string, to: string) => {
      if (String(to).includes('previous-')) throw missing;
    });
    await controller.create(
      {
        body: { label: 'Walkers', color: '1e3a8a' },
        file: { path: '/upload.png' },
      },
      res,
    );
    assert.strictEqual(res.statusCode, 201);
    expect(fs.rename.mock.calls.map(args => args.slice(0, 2))).toContainEqual([
      expect.stringMatching(/\/canonical\.jpg$/),
      '/circle-images/walkers.jpg',
    ]);
  });

  it('restores previous files when publication fails', async () => {
    fs.rename.mockImplementation(async (from: string, to: string) => {
      if (
        String(from).endsWith('/variants') &&
        to === '/circle-images/walkers'
      ) {
        throw failure;
      }
    });
    await controller.create(
      {
        body: { label: 'Walkers', color: '1e3a8a' },
        file: { path: '/upload.png' },
      },
      res,
    );
    assert.strictEqual(res.statusCode, 400);
    expect(circle.save).not.toHaveBeenCalled();
    expect(fs.rename.mock.calls.map(args => args.slice(0, 2))).toContainEqual([
      expect.stringMatching(/previous-canonical\.jpg$/),
      '/circle-images/walkers.jpg',
    ]);
  });

  it('restores a moved canonical image when variant backup fails', async () => {
    fs.rename.mockImplementation(async (_from: string, to: string) => {
      if (String(to).endsWith('previous-variants')) throw failure;
    });
    await controller.create(
      {
        body: { label: 'Walkers', color: '1e3a8a' },
        file: { path: '/upload.png' },
      },
      res,
    );
    assert.strictEqual(res.statusCode, 400);
    expect(circle.save).not.toHaveBeenCalled();
    expect(fs.rename.mock.calls.map(args => args.slice(0, 2))).toContainEqual([
      expect.stringMatching(/previous-canonical\.jpg$/),
      '/circle-images/walkers.jpg',
    ]);
  });

  it('discards a failed publication when the circle has no previous files', async () => {
    fs.rename.mockImplementation(async (from: string, to: string) => {
      if (String(to).includes('previous-')) throw missing;
      if (
        String(from).endsWith('/variants') &&
        to === '/circle-images/walkers'
      ) {
        throw failure;
      }
    });
    await controller.create(
      {
        body: { label: 'Walkers', color: '1e3a8a' },
        file: { path: '/upload.png' },
      },
      res,
    );
    assert.strictEqual(res.statusCode, 400);
    expect(circle.save).not.toHaveBeenCalled();
  });

  const busy = Object.assign(new Error('busy'), { code: 'EEXIST' });

  it('waits while another update holds the image lock', async () => {
    fs.open.mockRejectedValueOnce(busy);
    fs.open.mockResolvedValueOnce(lockHandle);
    fs.stat.mockResolvedValue({ mtimeMs: Date.now() });
    await controller.update(
      {
        params: { circle: 'circle-1' },
        body: { label: 'Walkers', color: '1e3a8a' },
        file: { path: '/upload.png' },
      },
      res,
    );
    assert.strictEqual(res.statusCode, 200);
    expect(fs.open).toHaveBeenCalledTimes(2);
  });

  it('replaces a stale image lock', async () => {
    fs.open.mockRejectedValueOnce(busy);
    fs.open.mockResolvedValueOnce(lockHandle);
    fs.stat.mockResolvedValue({ mtimeMs: Date.now() - 130_000 });
    await controller.update(
      {
        params: { circle: 'circle-1' },
        body: { label: 'Walkers', color: '1e3a8a' },
        file: { path: '/upload.png' },
      },
      res,
    );
    assert.strictEqual(res.statusCode, 200);
    expect(fs.rm.mock.calls.map(args => args.slice(0, 2))).toContainEqual([
      '/circle-images/.staging-lock-walkers',
      {
        recursive: true,
        force: true,
      },
    ]);
  });

  it('retries when the image lock disappears while waiting', async () => {
    fs.open.mockRejectedValueOnce(busy);
    fs.open.mockResolvedValueOnce(lockHandle);
    fs.stat.mockRejectedValue(missing);
    await controller.update(
      {
        params: { circle: 'circle-1' },
        body: { label: 'Walkers', color: '1e3a8a' },
        file: { path: '/upload.png' },
      },
      res,
    );
    assert.strictEqual(res.statusCode, 200);
    expect(fs.open).toHaveBeenCalledTimes(2);
  });

  it('reports an image-lock status failure', async () => {
    fs.open.mockRejectedValue(busy);
    fs.stat.mockRejectedValue(failure);
    await controller.update(
      {
        params: { circle: 'circle-1' },
        body: { label: 'Walkers', color: '1e3a8a' },
        file: { path: '/upload.png' },
      },
      res,
    );
    assert.strictEqual(res.statusCode, 400);
    assert.strictEqual(res.body.message, failure.message);
    expect(sharp).not.toHaveBeenCalled();
  });

  it('reports a failure to create the image lock', async () => {
    fs.open.mockRejectedValue(failure);
    await controller.update(
      {
        params: { circle: 'circle-1' },
        body: { label: 'Walkers', color: '1e3a8a' },
        file: { path: '/upload.png' },
      },
      res,
    );
    assert.strictEqual(res.statusCode, 400);
    assert.strictEqual(res.body.message, failure.message);
    expect(sharp).not.toHaveBeenCalled();
  });

  it('stops waiting when an image update stays locked', async () => {
    const clock = vi.useFakeTimers({ now: 1_000_000 });
    fs.open.mockRejectedValue(busy);
    fs.stat.mockResolvedValue({ mtimeMs: 1_000_000 });
    const pending = controller.update(
      {
        params: { circle: 'circle-1' },
        body: { label: 'Walkers', color: '1e3a8a' },
        file: { path: '/upload.png' },
      },
      res,
    );
    await clock.advanceTimersByTimeAsync(31_000);
    await pending;
    assert.strictEqual(res.statusCode, 400);
    assert.strictEqual(
      res.body.message,
      'Another update of this circle image is in progress.',
    );
    expect(sharp).not.toHaveBeenCalled();
  });

  it('validates multipart images through the shared upload handler', () => {
    const req = Object.assign(new IncomingMessage(new Socket()), {
      is: vi.fn().mockReturnValue(true),
    });
    const next = vi.fn();
    controller.processImageUpload(req, res, next);
    expect(req.is.mock.calls.map(args => args.slice(0, 1))).toContainEqual([
      'multipart/form-data',
    ]);
    expect(uploadFile.mock.calls.map(args => args.slice(0, 5))).toContainEqual([
      ['image/gif', 'image/jpeg', 'image/jpg', 'image/png'],
      'image',
      req,
      res,
      next,
    ]);
  });
});
