import { expect } from 'vitest';
import mockModule from '../../../../../testutils/server/mock-module.mts';

import * as canonical from '../../../server/services/data-export-canonical.server.service.mts';

describe('Member data export canonicalisation', () => {
  it('uses the published format, version and signature algorithm', async () => {
    const wire = await mockModule<typeof canonical>(
      new URL(
        '../../../server/services/data-export-canonical.server.service.mts',
        import.meta.url,
      ),
      {},
    );

    expect(wire.EXPORT_FORMAT).toBe('trustroots-data-export');
    expect(wire.EXPORT_VERSION).toBe(2);
    expect(wire.SIGNATURE_ALGORITHM).toBe('nostr-schnorr-secp256k1/jcs-sha256');
  });

  describe('canonicalise', () => {
    it('sorts object keys by UTF-16 code unit', () => {
      expect(canonical.canonicalise({ b: 1, a: 2, A: 3, ä: 4, '': 5 })).toBe(
        '{"":5,"A":3,"a":2,"b":1,"ä":4}',
      );
    });

    it('preserves array order', () => {
      expect(canonical.canonicalise([3, 1, 2])).toBe('[3,1,2]');
    });

    it('emits no insignificant whitespace', () => {
      expect(canonical.canonicalise({ a: [1, { b: 'c' }] })).toBe(
        '{"a":[1,{"b":"c"}]}',
      );
    });

    it('serialises literals the way JSON does', () => {
      expect(
        canonical.canonicalise({ n: null, t: true, f: false, s: 'a"b\n' }),
      ).toBe('{"f":false,"n":null,"s":"a\\"b\\n","t":true}');
    });

    it('serialises numbers with ECMAScript number-to-string', () => {
      expect(canonical.canonicalise({ a: 1e21, b: -0, c: 1.5 })).toBe(
        '{"a":1e+21,"b":0,"c":1.5}',
      );
    });

    it('drops object members whose value is not representable', () => {
      expect(canonical.canonicalise({ a: 1, b: undefined, c: () => {} })).toBe(
        '{"a":1}',
      );
    });

    it('represents unrepresentable array items as null', () => {
      expect(canonical.canonicalise([1, undefined, 2])).toBe('[1,null,2]');
    });

    it('refuses non-finite numbers rather than silently emitting null', () => {
      expect(() => canonical.canonicalise({ a: NaN })).toThrow(
        /non-finite number/,
      );
      expect(() => canonical.canonicalise({ a: Infinity })).toThrow(
        /non-finite number/,
      );
    });

    it('refuses a top-level value that is not representable', () => {
      expect(() => canonical.canonicalise(undefined)).toThrow(
        /not representable/,
      );
    });
  });

  describe('toPlainJson', () => {
    it('unwraps documents that expose toJSON', () => {
      const document = {
        toJSON() {
          return { username: 'member' };
        },
      };
      expect(canonical.toPlainJson<object>(document)).toEqual({
        username: 'member',
      });
    });

    it('renders dates as ISO 8601 strings', () => {
      expect(
        canonical.toPlainJson<object>({
          created: new Date('2020-01-02T03:04:05.000Z'),
        }),
      ).toEqual({ created: '2020-01-02T03:04:05.000Z' });
    });
  });

  describe('buildSignedPayload', () => {
    const profile = { username: 'member', displayName: 'Member Example' };

    it('orders list sections deterministically regardless of source order', () => {
      const forwards = canonical.buildSignedPayload({
        profile,
        contacts: [{ _id: 'b' }, { _id: 'a' }],
        hostingOffers: [{ _id: 'y' }, { _id: 'x' }],
        circles: [{ _id: 'd' }, { _id: 'c' }],
        messages: [{ _id: 'f' }, { _id: 'e' }],
        experiences: [{ _id: 'h' }, { _id: 'g' }],
      });
      const backwards = canonical.buildSignedPayload({
        profile,
        contacts: [{ _id: 'a' }, { _id: 'b' }],
        hostingOffers: [{ _id: 'x' }, { _id: 'y' }],
        circles: [{ _id: 'c' }, { _id: 'd' }],
        messages: [{ _id: 'e' }, { _id: 'f' }],
        experiences: [{ _id: 'g' }, { _id: 'h' }],
      });

      expect(canonical.canonicalise(forwards)).toBe(
        canonical.canonicalise(backwards),
      );
      expect(forwards.contacts).toEqual([{ _id: 'a' }, { _id: 'b' }]);
    });

    it('orders items without an identifier by their canonical form', () => {
      const payload = canonical.buildSignedPayload({
        profile,
        contacts: [{ z: 1 }, { a: 1 }],
        hostingOffers: [],
      });

      expect(payload.contacts).toEqual([{ a: 1 }, { z: 1 }]);
    });

    it('orders mixed sections by identifier then by canonical form', () => {
      const records = [
        { 0: 'first key', _id: 'z' },
        { _id: 'A' },
        { _id: 'a', priority: 2 },
        { _id: 'a', priority: 1 },
        { name: 'No identifier' },
      ];
      const expected = [
        records[4],
        records[1],
        records[3],
        records[2],
        records[0],
      ];

      expect(
        canonical.buildSignedPayload({ contacts: records }).contacts,
      ).toEqual(expected);
      expect(
        canonical.buildSignedPayload({ contacts: [...records].reverse() })
          .contacts,
      ).toEqual(expected);
    });

    it('keeps duplicate items in a stable, canonical order', () => {
      const payload = canonical.buildSignedPayload({
        profile,
        contacts: [
          { _id: 'a', n: 2 },
          { _id: 'a', n: 1 },
          { _id: 'a', n: 2 },
        ],
        hostingOffers: [null, null],
      });

      expect(payload.contacts).toEqual([
        { _id: 'a', n: 1 },
        { _id: 'a', n: 2 },
        { _id: 'a', n: 2 },
      ]);
      expect(payload.hostingOffers).toEqual([null, null]);
    });

    it('carries the format and version but never request-time metadata', () => {
      const payload = canonical.buildSignedPayload({
        profile,
        contacts: [],
        hostingOffers: [],
        exportedAt: '2026-09-05T00:00:00.000Z',
      } as Parameters<typeof canonical.buildSignedPayload>[0]);

      for (const key of ['format', 'version'])
        expect(payload).toHaveProperty(key);
      expect(payload).not.toHaveProperty('exportedAt');
      expect(payload).not.toHaveProperty('signature');
    });

    it('defaults missing sections to empty values', () => {
      const payload = canonical.buildSignedPayload();

      expect(payload.profile as object).toEqual({});
      expect(payload.contacts).toEqual([]);
      expect(payload.hostingOffers).toEqual([]);
      expect(payload.circles).toEqual([]);
      expect(payload.messages).toEqual([]);
      expect(payload.experiences).toEqual([]);
    });
  });

  describe('digestPayload', () => {
    const payload = canonical.buildSignedPayload({
      profile: { username: 'member' },
      contacts: [{ _id: 'a' }],
      hostingOffers: [],
    });

    it('produces a hex SHA-256 digest per section plus a root', () => {
      const digests = canonical.digestPayload(payload);

      for (const key of [
        'profile',
        'contacts',
        'hostingOffers',
        'circles',
        'messages',
        'experiences',
      ])
        expect(digests.sections).toHaveProperty(key);
      Object.values(digests.sections).forEach(digest =>
        expect(digest).toMatch(/^[0-9a-f]{64}$/),
      );
      expect(digests.root).toMatch(/^[0-9a-f]{64}$/);
    });

    it('is stable across repeated exports of unchanged data', () => {
      expect(canonical.digestPayload(payload)).toEqual(
        canonical.digestPayload(payload),
      );
    });

    it('changes the affected section digest and the root when data changes', () => {
      const before = canonical.digestPayload(payload);
      const after = canonical.digestPayload(
        canonical.buildSignedPayload({
          profile: { username: 'member' },
          contacts: [{ _id: 'b' }],
          hostingOffers: [],
        }),
      );

      expect(after.sections.contacts).not.toBe(before.sections.contacts);
      expect(after.sections.profile).toBe(before.sections.profile);
      expect(after.root).not.toBe(before.root);
    });

    it('binds the format and version into the root', () => {
      const tampered = { ...payload, version: 99 } as unknown as typeof payload;

      expect(canonical.digestPayload(tampered).root).not.toBe(
        canonical.digestPayload(payload).root,
      );
    });
  });
});
