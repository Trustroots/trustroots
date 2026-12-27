import { invokeMalformed } from '@/testutils/client/malformed-fixtures';
import {
  countNarrowingFilters,
  DEFAULT_FILTERS,
  getSearchFilters,
  normalizeTypes,
  readSearchFiltersParam,
  setSearchFilter,
  setSearchFilters,
} from '@/modules/search/client/utils/search-filters';

describe('search-filters utils', () => {
  it('counts connections, circles, languages and either single offer type as narrowing filters', () => {
    expect(countNarrowingFilters({})).toBe(0);
    expect(countNarrowingFilters(DEFAULT_FILTERS)).toBe(0);
    expect(
      countNarrowingFilters({
        relationship: 'connections',
        tribes: ['circle-1'],
        languages: ['fin'],
        types: ['meet'],
      }),
    ).toBe(4);
    expect(countNarrowingFilters({ types: [{ id: 'host' }] })).toBe(1);
    expect(countNarrowingFilters({ volunteering: true })).toBe(0);
    expect(countNarrowingFilters({ types: [], volunteering: true })).toBe(1);
    expect(countNarrowingFilters({ volunteering: false })).toBe(0);
    expect(countNarrowingFilters({ relationship: 'extended' })).toBe(1);
  });

  beforeEach(() => {
    window.localStorage.clear();
  });

  it('returns default filters when nothing is cached', () => {
    expect(getSearchFilters('user-1')).toEqual(DEFAULT_FILTERS);
  });

  it('preserves host-only cached types', () => {
    window.localStorage.setItem(
      'search.filters.user-1',
      JSON.stringify({
        types: ['host'],
      }),
    );

    expect(getSearchFilters('user-1').types).toEqual(['host']);
  });

  it('persists single filter updates', () => {
    setSearchFilter('user-1', 'languages', ['en', 'fi']);

    expect(getSearchFilters('user-1').languages).toEqual(['en', 'fi']);
  });

  it('restores default offer types when the saved list is empty', () => {
    window.localStorage.setItem(
      'search.filters.user-1',
      JSON.stringify({ types: [], languages: ['fi'] }),
    );

    expect(getSearchFilters('user-1')).toMatchObject({
      types: ['host', 'meet'],
      languages: ['fi'],
    });
  });

  it('defaults volunteering off and persists enabling and disabling it', () => {
    expect(getSearchFilters('user-1').volunteering).toBe(false);
    setSearchFilters('user-1', { volunteering: true });
    expect(getSearchFilters('user-1').volunteering).toBe(true);
    setSearchFilters('user-1', { types: [] });
    expect(getSearchFilters('user-1')).toMatchObject({
      types: [],
      volunteering: true,
    });
    setSearchFilter('user-1', 'volunteering', false);
    expect(getSearchFilters('user-1').volunteering).toBe(false);
  });

  it('merges partial filter updates', () => {
    setSearchFilters('user-1', {
      tribes: ['cyclists'],
      types: ['meet'],
    });

    expect(getSearchFilters('user-1')).toMatchObject({
      tribes: ['cyclists'],
      types: ['meet'],
    });
  });

  it('keeps meet-only filters when hosts are disabled', () => {
    expect(normalizeTypes(['meet'])).toEqual(['meet']);
  });

  it('keeps a shared search independent of a previous host restriction', () => {
    setSearchFilter('user-1', 'canHost', true);
    const shared = readSearchFiltersParam('{"relationship":"extended"}')!;
    setSearchFilters('user-1', { languages: ['fi'] }, shared);
    expect(getSearchFilters('user-1')).toEqual({
      ...shared,
      languages: ['fi'],
    });
  });

  it('preserves host-only object filters', () => {
    expect(normalizeTypes([{ id: 'host' }])).toEqual(['host']);
  });

  it('returns default filters when cached JSON is invalid', () => {
    window.localStorage.setItem('search.filters.user-1', '{not-json');

    expect(getSearchFilters('user-1')).toEqual(DEFAULT_FILTERS);
  });

  it('uses the anonymous cache key when no user id is provided', () => {
    setSearchFilter(null, 'languages', ['en']);

    expect(window.localStorage.getItem('search.filters')).toContain('"en"');
  });

  it('normalises empty and meet-only type values', () => {
    expect(normalizeTypes()).toEqual(['meet']);
    // Cached input can be malformed at runtime despite the typed helper API.
    expect(invokeMalformed(normalizeTypes, null)).toEqual(['meet']);
    expect(normalizeTypes([{ id: 'meet' }])).toEqual(['meet']);
  });

  it('reads only supported fields from a map filter URL', () => {
    expect(
      readSearchFiltersParam(
        JSON.stringify({
          types: ['host', null, 'unknown'],
          tribes: ['abc', 'a'.repeat(24)],
          languages: ['en', 5],
          seen: { months: 24 },
          communityNotes: false,
          connectionsOnly: true,
          volunteering: true,
          unknown: true,
        }),
      ),
    ).toEqual({
      types: ['host'],
      tribes: ['a'.repeat(24)],
      languages: ['en'],
      seen: { months: 24 },
      relationship: 'connections',
      volunteering: true,
      multipleGuests: false,
    });
  });

  it('restores supported host filters from saved and shared searches', () => {
    const saved = { gender: 'non-binary', canHost: true };
    expect(countNarrowingFilters(saved)).toBe(2);

    for (const [filters, expected] of [
      [saved, { ...DEFAULT_FILTERS, ...saved }],
      [{ gender: 'unknown', canHost: 'true' }, DEFAULT_FILTERS],
    ]) {
      const serialised = JSON.stringify(filters);
      window.localStorage.setItem('search.filters.user-1', serialised);
      expect(getSearchFilters('user-1')).toEqual(expected);
      expect(readSearchFiltersParam(serialised)).toEqual(expected);
    }
  });

  it.each([false, true])(
    'discards a stale host restriction for meetings without Hosts (volunteering %s)',
    volunteering => {
      const saved = {
        types: ['meet'],
        volunteering,
        relationship: 'connections',
      };
      const data = JSON.stringify({ ...saved, canHost: true });
      window.localStorage.setItem('search.filters.user-1', data);
      for (const restored of [
        getSearchFilters('user-1'),
        readSearchFiltersParam(data),
      ]) {
        expect(restored).toMatchObject(saved);
        expect(restored).not.toHaveProperty('canHost');
      }
    },
  );

  it('restores the guest capacity filter only for an explicit true value', () => {
    expect(countNarrowingFilters({ multipleGuests: true })).toBe(1);
    expect(
      setSearchFilters('user-1', { multipleGuests: true }).multipleGuests,
    ).toBe(true);
    expect(getSearchFilters('user-1').multipleGuests).toBe(true);
    expect(
      readSearchFiltersParam('{"multipleGuests":true}')?.multipleGuests,
    ).toBe(true);
    setSearchFilter('user-1', 'multipleGuests', 'true');
    expect(getSearchFilters('user-1').multipleGuests).toBe(false);
    expect(
      readSearchFiltersParam('{"multipleGuests":"true"}')?.multipleGuests,
    ).toBe(false);
  });

  it.each([
    [{ contactsOfContactsOnly: true, connectionsOnly: true }, 'extended'],
    [{ connectionsOnly: true }, 'connections'],
    [{ relationship: 'everyone', connectionsOnly: true }, 'everyone'],
    [{ relationship: 'unknown', connectionsOnly: false }, 'everyone'],
  ])('restores relationship filters from %j', (legacy, relationship) => {
    const data = JSON.stringify(legacy);
    window.localStorage.setItem('search.filters.user-1', data);

    for (const filters of [
      getSearchFilters('user-1'),
      readSearchFiltersParam(data),
    ]) {
      expect(filters).toMatchObject({ relationship });
      expect(filters).not.toHaveProperty('connectionsOnly');
      expect(filters).not.toHaveProperty('contactsOfContactsOnly');
    }
    expect(
      setSearchFilters('user-1', { relationship: 'extended' }),
    ).toMatchObject({
      relationship: 'extended',
    });
    expect(getSearchFilters('user-1').relationship).toBe('extended');
  });

  it('rejects malformed filter URLs and defaults missing fields', () => {
    expect(readSearchFiltersParam()).toBeNull();
    expect(readSearchFiltersParam('{invalid')).toBeNull();
    expect(readSearchFiltersParam('[]')).toBeNull();
    expect(readSearchFiltersParam('null')).toBeNull();
    expect(readSearchFiltersParam('{}')).toEqual(DEFAULT_FILTERS);
    expect(
      readSearchFiltersParam('{"types":["meet"],"volunteering":true}'),
    ).toMatchObject({ types: ['meet'], volunteering: true });
    expect(
      readSearchFiltersParam('{"types":[],"volunteering":true}'),
    ).toMatchObject({ types: [], volunteering: true });
  });

  it('uses defaults when local storage is unavailable', () => {
    const originalStorage = window.localStorage;
    Object.defineProperty(window, 'localStorage', {
      configurable: true,
      value: null,
    });

    try {
      expect(getSearchFilters('user-1')).toEqual(DEFAULT_FILTERS);
      expect(setSearchFilter('user-1', 'languages', ['fi'])).toEqual(
        expect.objectContaining({ languages: ['fi'] }),
      );
    } finally {
      Object.defineProperty(window, 'localStorage', {
        configurable: true,
        value: originalStorage,
      });
    }
  });
});
