import { vi } from 'vitest';
import {
  stubMethod,
  whenCalledWith,
} from '../../../../testutils/server/mocks.mts';
import mongoose from 'mongoose';
import { nip19 } from 'nostr-tools';
import assert from 'node:assert/strict';
type CollectorOptions =
  import('../../server/services/hackerspaces.server.service.mts').CollectorOptions;
type SpaceApiService =
  typeof import('../../server/services/hackerspaces.server.service.mts');
type PreviewResponse = {
  statusCode: number;
  body: unknown;
  status(code: number): PreviewResponse;
  json(body: unknown): void;
};

describe('SpaceAPI Collector import service', () => {
  let service: SpaceApiService;
  before(async () => {
    service =
      await import('../../server/services/hackerspaces.server.service.mts');
  });
  it('normalises valid geolocated entries and source snapshots', () => {
    const result = service.normaliseCollectorEntry(
      {
        url: 'https://example.test/spaceapi.json',
        valid: true,
        lastSeen: '2026-10-12',
        data: {
          space: 'Example Workshop',
          url: 'https://example.test',
          location: {
            lat: 51.5,
            lon: -0.1,
            address: '1 Example Road',
            city: 'London',
          },
          state: { open: true },
        },
      },
      '2026-10-12T10:00:00.000Z',
    );
    assert.equal(result.endpoint, 'https://example.test/spaceapi.json');
    assert.equal(result.valid, true);
    assert.equal(result.eligible, true);
    assert.equal(result.name, 'Example Workshop');
    assert.equal(result.latitude, 51.5);
    assert.equal(result.longitude, -0.1);
    assert.equal(result.address, '1 Example Road, London');
    assert.deepEqual(result.addressParts, [
      '1 Example Road',
      'London',
      '',
      '',
      '',
    ]);
    assert.equal(result.open, 'open');
    assert.equal(result.fetchedAt, '2026-10-12T10:00:00.000Z');
  });
  it('excludes invalid entries and out-of-range or non-numeric coordinates', () => {
    assert.equal(
      service.normaliseCollectorEntry(
        {
          url: 'https://example.test/api',
          valid: false,
          data: { space: 'Example', location: { lat: 1, lon: 2 } },
        },
        'now',
      ).eligible,
      false,
    );
    assert.equal(
      service.normaliseCollectorEntry(
        {
          url: 'https://example.test/api',
          valid: true,
          data: { space: 'Example', location: { lat: 91, lon: 2 } },
        },
        'now',
      ).eligible,
      false,
    );
    assert.equal(
      service.normaliseCollectorEntry(
        {
          url: 'https://example.test/api',
          valid: true,
          data: { space: 'Example', location: { lat: 'x', lon: 2 } },
        },
        'now',
      ).latitude,
      null,
    );
  });
  it('fetches only the fixed Collector endpoint and rejects failed or malformed responses', async () => {
    const fetcher = async () => ({
      ok: true,
      json: async () => [{ url: 'https://example.test/api', valid: false }],
    });
    assert.equal((await service.fetchSpaceApiCollector(fetcher)).length, 1);
    const failed = async () => ({
      ok: false,
      status: 503,
      json: async () => [],
    });
    await assert.rejects(service.fetchSpaceApiCollector(failed), /503/);
    const malformed = async () => ({
      ok: true,
      json: async () => ({ unexpected: true }),
    });
    await assert.rejects(
      service.fetchSpaceApiCollector(malformed),
      /not a list/,
    );
    assert.equal(service.SPACEAPI_COLLECTOR_URL, 'https://api.spaceapi.io/');
  });

  it('strips URL credentials and parameters and excludes malformed links', () => {
    const normalise = (
      url: string | undefined,
      website: string | null | undefined,
    ) =>
      service.normaliseCollectorEntry({ url, data: { url: website } }, 'now');
    assert.equal(
      normalise(
        'https://user:password@example.test/api?token=fictional#fragment',
        'https://user:password@example.test/?key=fictional#fragment',
      ).endpoint,
      'https://example.test/api',
    );
    assert.equal(normalise('', '').website, '');
    assert.equal(normalise('', 'javascript:invalid').website, '');
    assert.equal(normalise(undefined, undefined).endpoint, '');
    assert.equal(normalise('invalid', 'invalid').endpoint, 'invalid:invalid');
    assert.equal(
      normalise('file:///example', null).endpoint,
      'invalid:file:///example',
    );
    assert.equal(
      service.normaliseCollectorEntry(undefined, 'now').eligible,
      false,
    );
  });

  it('keeps optional source details and all structured address fields', () => {
    const entry = service.normaliseCollectorEntry(
      {
        url: 'https://example.test/api',
        valid: true,
        data: {
          space: 'Example Lab',
          description: 'Shared tools',
          space_type: 'fablab',
          location: {
            lat: -90,
            lon: -180,
            address: '1 Fictional Road',
            city: 'Example City',
            state: 'Example Region',
            zip: '00000',
            country_code: 'XX',
          },
          state: { open: false },
        },
      },
      'now',
    );
    assert.equal(entry.eligible, false);
    assert.equal(entry.open, 'closed');
    assert.equal(entry.spaceType, 'fablab');
    assert.equal(entry.description, 'Shared tools');
    assert.deepEqual(entry.addressParts, [
      '1 Fictional Road',
      'Example City',
      'Example Region',
      '00000',
      'XX',
    ]);
    const country = service.normaliseCollectorEntry(
      { data: { location: { country: 'Example Country' } } },
      'now',
    );
    assert.equal(country.address, 'Example Country');
    for (const [lat, lon] of [
      [-91, 0],
      [0, 181],
      [0, -181],
      [0, 'invalid'],
      [0, 0],
    ]) {
      assert.equal(
        service.normaliseCollectorEntry(
          { valid: true, data: { location: { lat, lon } } },
          'now',
        ).eligible,
        false,
      );
    }
  });

  it('accepts supported Collector envelopes and the default fetch transport', async () => {
    const original = global.fetch;
    try {
      global.fetch = (async (url: string, options: CollectorOptions) => {
        assert.equal(url, service.SPACEAPI_COLLECTOR_URL);
        assert.equal(options.headers.accept, 'application/json');
        assert.ok(options.signal);
        return { ok: true, json: async () => ({ spaces: [{ valid: false }] }) };
      }) as typeof global.fetch;
      assert.equal((await service.fetchSpaceApiCollector()).length, 1);
      assert.equal(
        (
          await service.fetchSpaceApiCollector(async () => ({
            ok: true,
            json: async () => ({ data: [] }),
          }))
        ).length,
        0,
      );
      await assert.rejects(
        service.fetchSpaceApiCollector(async () => ({
          ok: true,
          json: async () => null,
        })),
        /not a list/,
      );
    } finally {
      global.fetch = original;
    }
  });

  it('retries transient failures once with a fresh timeout and returns the preview', async () => {
    for (const error of [
      Object.assign(new Error('timeout'), { name: 'TimeoutError' }),
      ...[
        'UND_ERR_CONNECT_TIMEOUT',
        'ETIMEDOUT',
        'ECONNRESET',
        'EAI_AGAIN',
      ].map(code => new TypeError('fetch failed', { cause: { code } })),
    ]) {
      const signals: AbortSignal[] = [];
      const entries = await service.fetchSpaceApiCollector(
        async (url, options) => {
          assert.equal(url, service.SPACEAPI_COLLECTOR_URL);
          signals.push(options.signal);
          if (signals.length === 1) throw error;
          return { ok: true, json: async () => [] };
        },
      );
      assert.deepEqual(entries, []);
      assert.equal(signals.length, 2);
      assert.notEqual(signals[0], signals[1]);
    }
  });

  it('stops after two transient failures and reports a useful error', async () => {
    for (const [error, message] of [
      [
        Object.assign(new Error('timeout'), { name: 'TimeoutError' }),
        /timed out/,
      ],
      [
        new TypeError('fetch failed', { cause: { code: 'EAI_AGAIN' } }),
        /could not be reached/,
      ],
    ]) {
      let calls = 0;
      await assert.rejects(
        service.fetchSpaceApiCollector(async () => {
          calls += 1;
          throw error;
        }),
        message,
      );
      assert.equal(calls, 2);
    }
  });

  it('does not retry permanent transport, HTTP or response-format failures', async () => {
    for (const result of [
      new TypeError('fetch failed', { cause: { code: 'CERT_HAS_EXPIRED' } }),
      { ok: false, status: 503 },
      { ok: true, json: async () => ({ unexpected: true }) },
    ]) {
      let calls = 0;
      await assert.rejects(
        service.fetchSpaceApiCollector(async () => {
          calls += 1;
          if (result instanceof Error) throw result;
          return result;
        }),
      );
      assert.equal(calls, 1);
    }
  });
  const located = (lat: unknown, lon: unknown) =>
    service.normaliseCollectorEntry(
      { valid: true, data: { space: 'Example', location: { lat, lon } } },
      'now',
    );

  it('keeps http and https links without credentials, parameters or fragments', () => {
    for (const [input, expected] of [
      ['http://example.test/api', 'http://example.test/api'],
      [
        'https://user:password@example.test/path?key=fictional#fragment',
        'https://example.test/path',
      ],
    ]) {
      const entry = service.normaliseCollectorEntry(
        { url: input, data: { url: input } },
        'now',
      );
      assert.equal(entry.endpoint, expected);
      assert.equal(entry.website, expected);
    }
  });

  it('drops websites that are not strings', () => {
    for (const website of [undefined, ['https://example.test/'], 42]) {
      assert.equal(
        service.normaliseCollectorEntry({ data: { url: website } }, 'now')
          .website,
        '',
      );
    }
  });

  it('truncates long invalid endpoints to 256 characters', () => {
    const unsupported = `ftp://example.test/${'a'.repeat(300)}`;
    assert.equal(
      service.normaliseCollectorEntry({ url: unsupported }, 'now').endpoint,
      `invalid:${unsupported.slice(0, 256)}`,
    );
    const unparseable = `not a url ${'b'.repeat(300)}`;
    assert.equal(
      service.normaliseCollectorEntry({ url: unparseable }, 'now').endpoint,
      `invalid:${unparseable.slice(0, 256)}`,
    );
  });

  it('accepts coordinates on the range boundaries and rejects them just beyond', () => {
    for (const [lat, lon] of [
      [-90, 1],
      [90, 1],
      [1, -180],
      [1, 180],
    ]) {
      const { eligible, latitude, longitude } = located(lat, lon);
      assert.deepEqual([eligible, latitude, longitude], [true, lat, lon]);
      // Half a degree further out on the same axis is out of range.
      const [outLat, outLon] = [lat, lon].map(value =>
        Math.abs(value) > 1 ? value + Math.sign(value) * 0.5 : value,
      );
      assert.equal(located(outLat, outLon).eligible, false, `${lat},${lon}`);
    }
  });

  it('fills defaults for missing source details and last-seen dates', () => {
    const entry = service.normaliseCollectorEntry(
      { data: { location: { country: 'Example Country' } } },
      'now',
    );
    assert.deepEqual(
      [
        entry.name,
        entry.description,
        entry.open,
        entry.spaceType,
        entry.lastSeen,
      ],
      ['', '', '', 'hackerspace', null],
    );
    assert.deepEqual(entry.addressParts, ['', '', '', '', 'Example Country']);
    assert.equal(
      service.normaliseCollectorEntry({ lastSeen: 1760000000 }, 'now').lastSeen,
      1760000000,
    );
  });

  it('joins every address part and ignores non-boolean open states', () => {
    const entry = service.normaliseCollectorEntry(
      {
        data: {
          location: {
            address: '1 Fictional Road',
            city: 'Example City',
            state: 'Example Region',
            zip: '00000',
            country_code: 'XX',
          },
          state: { open: 'yes' },
        },
      },
      'now',
    );
    assert.equal(
      entry.address,
      '1 Fictional Road, Example City, Example Region, 00000, XX',
    );
    assert.equal(entry.open, '');
  });

  it('normalises every fetched entry', async () => {
    const entries = await service.fetchSpaceApiCollector(async () => ({
      ok: true,
      json: async () => [
        { url: 'https://example.test/one', data: { space: 'One' } },
      ],
    }));
    assert.equal(entries.length, 1);
    assert.equal(entries[0].endpoint, 'https://example.test/one');
    assert.equal(entries[0].name, 'One');
  });

  it('keeps the transport failure as the cause after the retry fails', async () => {
    const failure = new TypeError('fetch failed', {
      cause: { code: 'ECONNRESET' },
    });
    await assert.rejects(
      service.fetchSpaceApiCollector(async () => {
        throw failure;
      }),
      (error: Error) => {
        assert.equal(error.cause, failure);
        return true;
      },
    );
  });
});

describe('SpaceAPI import preview controller', () => {
  type PreviewController = Pick<
    typeof import('../../server/controllers/admin.hackerspaces.server.controller.mts'),
    'preview' | 'signerIdentity'
  >;
  let controller: PreviewController;
  const originalFetch = global.fetch;
  before(async () => {
    controller =
      await import('../../server/controllers/admin.hackerspaces.server.controller.mts');
  });
  afterEach(() => {
    global.fetch = originalFetch;
    vi.restoreAllMocks();
  });
  function response(): PreviewResponse {
    const res: PreviewResponse = {
      statusCode: 200,
      body: undefined,
      status(code) {
        res.statusCode = code;
        return res;
      },
      json(body) {
        res.body = body;
      },
    };
    return res;
  }
  it('returns a reviewable preview without signing or publishing', async () => {
    global.fetch = (async () => ({
      ok: true,
      json: async () => [],
    })) as unknown as typeof global.fetch;
    const res = response();
    await controller.preview({}, res);
    assert.equal(res.statusCode, 200);
    assert.deepEqual(res.body, []);
  });
  it('looks up only an eligible public Trustroots identity by the stored npub', async () => {
    const exec = vi.fn().mockResolvedValue({ username: 'fictional-workshop' });
    const select = vi.fn().mockReturnValue({ lean: () => ({ exec }) });
    const findOne = vi.fn().mockReturnValue({ select });
    whenCalledWith(stubMethod(mongoose, 'model'), 'User').mockReturnValue({
      findOne,
    });
    const res = response();
    await controller.signerIdentity(
      { query: { publicKey: 'A'.repeat(64) } },
      res,
    );
    assert.deepEqual(res.body, { nip05: 'fictional-workshop@trustroots.org' });
    assert.deepEqual(findOne.mock.calls[0][0], {
      nostrNpub: nip19.npubEncode('a'.repeat(64)),
      public: true,
      email: { $exists: true, $nin: ['', null] },
      roles: { $nin: ['suspended', 'shadowban'] },
    });
    assert.equal(select.mock.calls[0][0], 'username -_id');
    exec.mockResolvedValue(null);
    await controller.signerIdentity(
      { query: { publicKey: 'a'.repeat(64) } },
      res,
    );
    assert.deepEqual(res.body, { nip05: null });
    exec.mockRejectedValue(new Error('Database unavailable'));
    await controller.signerIdentity(
      { query: { publicKey: 'a'.repeat(64) } },
      res,
    );
    assert.equal(res.statusCode, 500);
    assert.equal(
      previewErrorMessage(res),
      'Could not look up the signing identity.',
    );
  });

  it('rejects malformed and structured public-key inputs before querying MongoDB', async () => {
    const model = stubMethod(mongoose, 'model');
    for (const publicKey of [
      undefined,
      null,
      [],
      {},
      'short',
      'z'.repeat(64),
      `z${'a'.repeat(64)}`,
      `${'a'.repeat(64)}z`,
      ['a'.repeat(64)],
    ]) {
      const res = response();
      await controller.signerIdentity({ query: { publicKey } }, res);
      assert.equal(res.statusCode, 400);
      assert.equal(
        previewErrorMessage(res),
        'A valid Nostr public key is required.',
      );
    }
    assert.equal(model.mock.calls.length > 0, false);
  });
  it('reports upstream failures and handles missing error messages', async () => {
    for (const error of [
      new Error('Collector unavailable'),
      null,
      'fictional failure',
    ]) {
      global.fetch = (() => Promise.reject(error)) as typeof global.fetch;
      const res = response();
      await controller.preview({}, res);
      assert.equal(res.statusCode, 502);
      assert.equal(
        previewErrorMessage(res),
        error instanceof Error
          ? error.message
          : 'Could not fetch the SpaceAPI Collector.',
      );
    }
  });
});

function previewErrorMessage(res: PreviewResponse): string | undefined {
  if (
    typeof res.body !== 'object' ||
    res.body === null ||
    !('message' in res.body)
  ) {
    return undefined;
  }
  return typeof res.body.message === 'string' ? res.body.message : undefined;
}
