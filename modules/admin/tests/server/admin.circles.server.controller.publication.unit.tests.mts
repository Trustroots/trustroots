import { expect, vi, type Mock } from 'vitest';
import { restoreMocks } from '../../../../testutils/server/mocks.mts';
import { strict as assert } from 'node:assert';
import realFs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import realSharp from 'sharp';
import mockModule from '../../../../testutils/server/mock-module.mts';
type Stub = Mock;
type Controller =
  typeof import('../../server/controllers/admin.circles.server.controller.mts').default;
type FileSystem = Record<
  'mkdir' | 'chmod' | 'open' | 'rename' | 'rm' | 'stat',
  Stub
>;
interface Circle {
  _id: string;
  slug?: string;
  label?: string;
  image?: boolean;
  public?: boolean;
  save: Stub;
  validate: Stub;
  toJSON(): Record<string, unknown>;
}
interface MockResponse {
  statusCode: number;
  body: { message?: string; [key: string]: unknown };
  status(code: number): MockResponse;
  json(body: unknown): MockResponse;
  send(body: unknown): MockResponse;
}

function response(): MockResponse {
  return {
    statusCode: 200,
    body: {},
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(body) {
      this.body = body as MockResponse['body'];
      return this;
    },
    send(body) {
      return this.json(body);
    },
  };
}

// Drives the controller with the real error service, so responses carry the
// message a client would actually receive.
describe('Admin circles controller image publication', () => {
  let controller: Controller;
  let fs: FileSystem;
  let sharp: Stub;
  let image: Record<
    'metadata' | 'rotate' | 'jpeg' | 'webp' | 'resize' | 'toFile',
    Stub
  >;
  let lockHandle: Record<'writeFile' | 'close', Stub>;
  let circle: Circle;
  let query: Record<'select' | 'sort' | 'exec', Stub>;
  let config: { circleImagesDir: string };
  let log: Stub;
  let res: MockResponse;
  const failure = new Error('Storage unavailable');
  const missing = Object.assign(new Error('Missing'), { code: 'ENOENT' });
  const busy = Object.assign(new Error('busy'), { code: 'EEXIST' });
  const lock = '/circle-images/.staging-lock-walkers';
  const upload = {
    params: { circle: 'circle-1' },
    body: { label: 'Walkers' },
    file: { path: '/upload.png' },
  };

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
    const Tribe = Object.assign(
      vi.fn(function (data: Partial<Circle>) {
        Object.assign(circle, data);
        return circle;
      }),
      { find: vi.fn(), findById: vi.fn() },
    );
    query = {
      select: vi.fn().mockReturnThis(),
      sort: vi.fn().mockReturnThis(),
      exec: vi.fn().mockResolvedValue(circle),
    };
    Tribe.find.mockReturnValue(query);
    Tribe.findById.mockReturnValue(query);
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
    config = { circleImagesDir: '/circle-images' };
    log = vi.fn();
    controller = (
      await mockModule<{ default: Controller }>(
        new URL(
          '../../server/controllers/admin.circles.server.controller.mts',
          import.meta.url,
        ),
        {
          mongoose: { model: () => Tribe },
          'node:fs': { promises: fs },
          sharp,
          '../../../../config/config': config,
          '@trustroots/logger': log,
          '../../../core/server/services/file-upload.service': {
            uploadFile: vi.fn(),
          },
        },
      )
    ).default;
    res = response();
  });

  afterEach(() => {
    restoreMocks();
  });

  const renamed = (from: RegExp, to: string) =>
    fs.rename.mock.calls
      .map(args => ({ args }))
      .some(call => from.test(call.args[0]) && call.args[1] === to);

  it('reports validation messages without logging them', async () => {
    const cases: [Record<string, unknown>, string][] = [
      [{ color: 'zzzzzz' }, 'Please choose a valid colour.'],
      [{ color: 'z1e3a8a' }, 'Please choose a valid colour.'],
      [{ color: '1e3a8az' }, 'Please choose a valid colour.'],
      [
        { description: 'x'.repeat(4001) },
        'Please keep the description under 4000 characters.',
      ],
    ];
    for (const [body, message] of cases) {
      res = response();
      await controller.create({ body: { label: 'Walkers', ...body } }, res);
      assert.equal(res.statusCode, 400);
      assert.deepEqual(res.body, { message });
    }
    expect(log).not.toHaveBeenCalled();
    expect(circle.save).not.toHaveBeenCalled();
  });

  it('accepts a description of exactly 4000 characters', async () => {
    const description = 'x'.repeat(4000);
    await controller.create({ body: { label: 'Walkers', description } }, res);
    assert.equal(res.statusCode, 201);
    assert.equal(res.body.description, description);
  });

  for (const error of [failure, 'fictional failure'])
    it(`logs and reports the unexpected failure ${error}`, async () => {
      query.exec.mockImplementation(() => Promise.reject(error));
      await controller.list({}, res);
      assert.equal(res.statusCode, 400);
      assert.equal(typeof res.body.message, 'string');
      expect(log).toHaveBeenCalledExactlyOnceWith(
        'error',
        'Failed to process circle administration request.',
        { error },
      );
    });

  it('rejects unsafe slugs before touching the image store', async () => {
    for (const slug of ['walkers/../../outside', 'walkers.', '-walkers']) {
      circle.slug = slug;
      res = response();
      await controller.update(upload, res);
      assert.equal(res.statusCode, 400, slug);
      assert.deepEqual(res.body, {
        message: 'Circle slug is not safe for image storage.',
      });
    }
    expect(fs.open).not.toHaveBeenCalled();
    expect(sharp).not.toHaveBeenCalled();
    expect(log).not.toHaveBeenCalled();
  });

  it('publishes images for hyphenated slugs', async () => {
    circle.slug = 'long-distance-walkers';
    await controller.update(upload, res);
    assert.equal(res.statusCode, 200);
    assert(
      renamed(/\/canonical\.jpg$/, '/circle-images/long-distance-walkers.jpg'),
    );
  });

  it('writes the process id into the lock file and closes it', async () => {
    await controller.update(upload, res);
    assert.equal(res.statusCode, 200);
    expect(lockHandle.writeFile).toHaveBeenCalledExactlyOnceWith(
      String(process.pid),
    );
    expect(lockHandle.close).toHaveBeenCalledTimes(1);
  });

  it('removes a stale lock before retrying, but keeps a live one', async () => {
    fs.open.mockRejectedValueOnce(busy);
    fs.stat.mockResolvedValue({ mtimeMs: Date.now() - 130_000 });
    await controller.update(upload, res);
    assert.equal(res.statusCode, 200);
    // Once for the stale lock and once when this update releases its own.
    assert.equal(fs.rm.mock.calls.filter(([arg]) => arg === lock).length, 2);

    fs.rm.mockClear();
    fs.open.mockReset();
    fs.open.mockRejectedValueOnce(busy);
    fs.open.mockResolvedValue(lockHandle);
    fs.stat.mockResolvedValue({ mtimeMs: Date.now() });
    res = response();
    await controller.update(upload, res);
    assert.equal(res.statusCode, 200);
    assert.equal(fs.rm.mock.calls.filter(([arg]) => arg === lock).length, 1);
  });

  it('treats a lock exactly at the staleness limit as live', async () => {
    const clock = vi.useFakeTimers({
      now: 1_000_000,
      toFake: ['Date', 'setTimeout'],
    });
    fs.open.mockRejectedValueOnce(busy);
    fs.stat.mockResolvedValue({ mtimeMs: 1_000_000 - 120_000 });
    const pending = controller.update(upload, res);
    await clock.advanceTimersByTimeAsync(25);
    await pending;
    assert.equal(res.statusCode, 200);
    assert.equal(fs.rm.mock.calls.filter(([arg]) => arg === lock).length, 1);
  });

  it('gives up exactly when the lock wait deadline is reached', async () => {
    const clock = vi.useFakeTimers({
      now: 1_000_000,
      toFake: ['Date', 'setTimeout'],
    });
    fs.open.mockRejectedValue(busy);
    fs.stat.mockResolvedValue({ mtimeMs: 1_000_000 });
    const pending = controller.update(upload, res);
    await clock.advanceTimersByTimeAsync(30_000);
    assert.equal(res.statusCode, 400);
    assert.deepEqual(res.body, {
      message: 'Another update of this circle image is in progress.',
    });
    await clock.advanceTimersByTimeAsync(1_000);
    await pending;
    expect(log).not.toHaveBeenCalled();
  });

  it('accepts images at exactly the pixel limit and reports larger ones', async () => {
    for (const [height, statusCode] of [
      [5_000, 201],
      [5_001, 400],
    ]) {
      image.metadata.mockResolvedValue({ width: 10_000, height });
      res = response();
      await controller.create(
        { body: { label: 'Walkers' }, file: upload.file },
        res,
      );
      assert.equal(res.statusCode, statusCode);
    }
    assert.deepEqual(res.body, {
      message:
        'Upload a valid JPEG, PNG, or GIF image with no more than 50 million pixels.',
    });
  });

  it('keeps the published image when generation fails before the swap', async () => {
    image.toFile.mockRejectedValue(failure);
    await controller.update(upload, res);
    assert.equal(res.statusCode, 400);
    expect(fs.rm.mock.calls.map(args => args.slice(0, 1))).not.toContainEqual([
      '/circle-images/walkers.jpg',
    ]);
    expect(fs.rm.mock.calls.map(args => args.slice(0, 1))).not.toContainEqual([
      '/circle-images/walkers',
    ]);
    expect(fs.rename).not.toHaveBeenCalled();
  });

  it('restores both previous canonical and variants when publication fails after the swap', async () => {
    fs.rename.mockImplementation(async (from: string, to: string) => {
      if (String(from).endsWith('/variants') && to === '/circle-images/walkers')
        throw failure;
    });
    await controller.update(upload, res);
    assert.equal(res.statusCode, 400);
    assert(renamed(/previous-canonical\.jpg$/, '/circle-images/walkers.jpg'));
    assert(renamed(/previous-variants$/, '/circle-images/walkers'));
  });

  it('does not restore backups that were never made', async () => {
    fs.rename.mockImplementation(async (from: string, to: string) => {
      if (String(to).includes('previous-')) throw missing;
      if (String(from).endsWith('/variants') && to === '/circle-images/walkers')
        throw failure;
    });
    await controller.update(upload, res);
    assert.equal(res.statusCode, 400);
    assert(!renamed(/previous-canonical\.jpg$/, '/circle-images/walkers.jpg'));
    assert(!renamed(/previous-variants$/, '/circle-images/walkers'));
  });

  it('keeps the new images when cleanup fails after the circle is saved', async () => {
    fs.rm.mockImplementation(async (target: string) => {
      if (/\/\.staging-walkers-/.test(target)) throw failure;
    });
    await controller.update(upload, res);
    assert.equal(res.statusCode, 400);
    expect(circle.save).toHaveBeenCalledTimes(1);
    assert(!renamed(/previous-canonical\.jpg$/, '/circle-images/walkers.jpg'));
    assert(!renamed(/previous-variants$/, '/circle-images/walkers'));
  });

  it('publishes canonical and variant files in the expected formats and qualities, then removes staging', async () => {
    const directory = await realFs.promises.mkdtemp(
      path.join(os.tmpdir(), 'circle-publication-'),
    );
    config.circleImagesDir = directory;
    for (const name of Object.keys(fs) as Array<keyof FileSystem>) {
      fs[name].mockImplementation((...args: unknown[]) =>
        Reflect.apply(realFs.promises[name], realFs.promises, args),
      );
    }
    sharp.mockImplementation(realSharp);
    const source = path.join(directory, 'upload.png');
    try {
      await realSharp({
        create: { width: 64, height: 48, channels: 3, background: '#3a6ea5' },
      })
        .composite([
          {
            input: Buffer.from(
              '<svg width="64" height="48"><circle cx="20" cy="20" r="14" fill="#f5c542"/></svg>',
            ),
          },
        ])
        .png()
        .toFile(source);
      const uploaded = await realFs.promises.readFile(source);
      await controller.create(
        { body: { label: 'Walkers' }, file: { path: source } },
        res,
      );
      assert.equal(res.statusCode, 201);
      const canonical = await realFs.promises.readFile(
        path.join(directory, 'walkers.jpg'),
      );
      const expectedCanonical = await realSharp(uploaded)
        .rotate()
        .jpeg({ quality: 85 })
        .toBuffer();
      assert(canonical.equals(expectedCanonical), 'canonical quality 85');
      const size = { width: 120, height: 120, fit: 'cover' as const };
      for (const [extension, format] of [
        ['jpg', 'jpeg'],
        ['webp', 'webp'],
      ] as const) {
        const variant = await realFs.promises.readFile(
          path.join(directory, 'walkers', `120x120.${extension}`),
        );
        assert.equal((await realSharp(variant).metadata()).format, format);
        const expected = await realSharp(canonical)
          .resize(size)
          [format]({ quality: 72 })
          .toBuffer();
        assert(variant.equals(expected), `${format} variant quality 72`);
      }
      const leftovers = (await realFs.promises.readdir(directory)).filter(
        name => name.startsWith('.staging'),
      );
      assert.deepEqual(leftovers, []);
    } finally {
      await realFs.promises.rm(directory, { recursive: true, force: true });
    }
  });
});
