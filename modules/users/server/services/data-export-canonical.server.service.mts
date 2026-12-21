/**
 * Deterministic serialisation for the member data export.
 *
 * A signature is only worth something if the bytes it covers are a pure
 * function of the member's data. The export is generated on demand, so three
 * separate sources of variation have to be removed before anything is signed:
 *
 * 1. `exportedAt` is stamped at request time. It is therefore kept out of the
 *    signed payload entirely (see `buildSignedPayload`).
 * 2. Object key order is decided by Mongo, Mongoose, and Express. RFC 8785
 *    (JSON Canonicalization Scheme) fixes it: keys sorted by UTF-16 code unit,
 *    no insignificant whitespace, ECMAScript number formatting.
 * 3. The contacts and hosting-offer aggregations return documents in no
 *    guaranteed order. JCS does not reorder arrays, so the sections are sorted
 *    here before they are canonicalised *and* before they are sent, so that the
 *    delivered file matches what was signed.
 */

import crypto from 'node:crypto';

const EXPORT_FORMAT = 'trustroots-data-export';
const EXPORT_VERSION = 2;
const SECTION_NAMES = [
  'profile',
  'contacts',
  'hostingOffers',
  'circles',
  'messages',
  'experiences',
] as const;
const SIGNATURE_ALGORITHM = 'nostr-schnorr-secp256k1/jcs-sha256';
// The attestation travels in the export file. Kind 30410 is provisional
// pending an assignment in the nostroots nr-common kind registry.
const ATTESTATION_KIND = 30410;

type SectionName = (typeof SECTION_NAMES)[number];
type JsonRecord = Record<string, unknown>;
type SignedPayload = {
  format: typeof EXPORT_FORMAT;
  version: typeof EXPORT_VERSION;
  profile: unknown;
} & Record<Exclude<SectionName, 'profile'>, unknown[]>;
type PayloadInput = Partial<Record<SectionName, unknown>>;

function serialise(value: unknown): string | undefined {
  if (value === null) {
    return 'null';
  }

  switch (typeof value) {
    case 'boolean':
      return value ? 'true' : 'false';
    case 'number':
      if (!Number.isFinite(value)) {
        throw new TypeError('Cannot canonicalise a non-finite number');
      }
      // JSON.stringify also serialises negative zero as zero.
      return JSON.stringify(value);
    case 'string':
      return JSON.stringify(value);
    case 'object':
      break;
    default:
      return undefined;
  }

  if (Array.isArray(value)) {
    const items = value.map(item => {
      const serialised = serialise(item);
      return serialised === undefined ? 'null' : serialised;
    });
    return `[${items.join(',')}]`;
  }

  const members: string[] = [];
  const record = value as JsonRecord;
  // Default string sort compares UTF-16 code units, as RFC 8785 requires.
  Object.keys(record)
    .sort()
    .forEach(key => {
      const serialised = serialise(record[key]);
      if (serialised !== undefined) {
        members.push(`${JSON.stringify(key)}:${serialised}`);
      }
    });

  return `{${members.join(',')}}`;
}

/**
 * RFC 8785 canonical JSON for an already-plain JSON value.
 */
function canonicalise(value: unknown): string {
  const serialised = serialise(value);

  if (serialised === undefined) {
    throw new TypeError('Value is not representable as canonical JSON');
  }

  return serialised;
}

/**
 * Turn Mongoose documents, ObjectIds, and Dates into plain JSON values, so
 * that canonicalisation only ever sees objects, arrays, strings, numbers,
 * booleans, and null.
 */
function toPlainJson<T = unknown>(value: unknown): T {
  return JSON.parse(JSON.stringify(value));
}

function sha256Hex(input: string): string {
  return crypto.createHash('sha256').update(input).digest('hex');
}

function compareStrings(left: string, right: string): number {
  return Number(left > right) - Number(left < right);
}

function sortSection(items: unknown[]): unknown[] {
  return items
    .map(item => ({
      item,
      id: String((item as { _id?: unknown } | null)?._id || ''),
      canonical: canonicalise(item),
    }))
    .sort(
      (left, right) =>
        compareStrings(left.id, right.id) ||
        compareStrings(left.canonical, right.canonical),
    )
    .map(entry => entry.item);
}

/**
 * The exact object the signature covers: the member's data and the format
 * identifiers, and nothing that varies between two downloads of unchanged
 * data.
 */
function buildSignedPayload({
  profile,
  contacts,
  hostingOffers,
  circles,
  messages,
  experiences,
}: PayloadInput = {}): SignedPayload {
  return {
    format: EXPORT_FORMAT,
    version: EXPORT_VERSION,
    profile: toPlainJson(profile || {}),
    contacts: sortSection(toPlainJson<unknown[]>(contacts || [])),
    hostingOffers: sortSection(toPlainJson<unknown[]>(hostingOffers || [])),
    circles: sortSection(toPlainJson<unknown[]>(circles || [])),
    messages: sortSection(toPlainJson<unknown[]>(messages || [])),
    experiences: sortSection(toPlainJson<unknown[]>(experiences || [])),
  };
}

/**
 * One digest per section, plus a root digest that also binds the format and
 * version. Sections are digested separately so that a member can hand on a
 * single section — the profile without the contacts, say — and have it still
 * verify.
 */
function digestPayload(payload: SignedPayload) {
  const sections = {} as Record<SectionName, string>;

  SECTION_NAMES.forEach(name => {
    sections[name] = sha256Hex(canonicalise(payload[name]));
  });

  const root = sha256Hex(
    canonicalise({
      format: payload.format,
      version: payload.version,
      sections,
    }),
  );

  return { sections, root };
}

interface ExportMember {
  [field: string]: unknown;
  _id?: unknown;
  username?: unknown;
  displayName?: unknown;
}

function isExportMember(value: unknown): value is ExportMember {
  // Stryker disable next-line ConditionalExpression: `value !== null` is redundant because selectMember returns early for a falsy member; this also ignores the line's other ConditionalExpression mutants, which the function-valued userTo test would kill
  return typeof value === 'object' && value !== null;
}

function selectMember(member: unknown): unknown {
  const record = isExportMember(member) ? member : undefined;
  if (!member || !record?._id) {
    return member || null;
  }
  return {
    _id: record._id,
    ...(record.username === undefined ? {} : { username: record.username }),
    ...(record.displayName === undefined
      ? {}
      : { displayName: record.displayName }),
  };
}

export type { SectionName, SignedPayload };
export {
  ATTESTATION_KIND,
  EXPORT_FORMAT,
  EXPORT_VERSION,
  SECTION_NAMES,
  SIGNATURE_ALGORITHM,
  buildSignedPayload,
  canonicalise,
  digestPayload,
  selectMember,
  sha256Hex,
  toPlainJson,
};
