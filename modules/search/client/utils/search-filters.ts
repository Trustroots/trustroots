import {
  isOfferSearchRelationship,
  type OfferSearchRelationship,
} from '@/modules/offers/shared/offer';
import { profileGenders } from '@/modules/users/shared/profile-genders';

type SearchType = string | { id: string };

export interface SearchFilters {
  tribes: string[];
  types: SearchType[];
  languages: string[];
  seen: { months: number };
  relationship: OfferSearchRelationship;
  volunteering?: boolean;
  multipleGuests?: boolean;
  gender?: string;
  canHost?: boolean;
  [key: string]: unknown;
}

const DEFAULT_FILTERS: SearchFilters = {
  tribes: [],
  types: ['host', 'meet'],
  languages: [],
  seen: {
    months: 6,
  },
  relationship: 'everyone',
  volunteering: false,
  multipleGuests: false,
};

function normalizeTypes(
  types: SearchType[] = [],
  volunteering = false,
): string[] {
  const values = (types || []).map(type =>
    typeof type === 'object' ? type.id : type,
  );
  const selected = ['host', 'meet'].filter(type => values.includes(type));
  return selected.length || volunteering ? selected : ['meet'];
}

/**
 * How many filters narrow the search beyond the defaults: circles, languages,
 * connections, guest capacity, gender, hosting availability and limiting the
 * offer types. Analytics only receives the count.
 */
export function countNarrowingFilters(filters: Partial<SearchFilters>): number {
  return [
    Boolean(filters.tribes?.length),
    Boolean(filters.languages?.length),
    filters.multipleGuests === true,
    Boolean(filters.gender),
    filters.canHost === true,
    Boolean(filters.relationship && filters.relationship !== 'everyone'),
    Boolean(filters.types) &&
      normalizeTypes(filters.types, filters.volunteering).length < 2,
  ].filter(Boolean).length;
}

function readRelationship(
  filters: Record<string, unknown>,
): OfferSearchRelationship {
  if (isOfferSearchRelationship(filters.relationship))
    return filters.relationship;
  if (filters.contactsOfContactsOnly === true) return 'extended';
  return filters.connectionsOnly === true ? 'connections' : 'everyone';
}

function meetingsWithoutHosts(types: SearchType[]) {
  return types.includes('meet') && !types.includes('host');
}

function readHostFilters(filters: Partial<SearchFilters>, types: SearchType[]) {
  const gender = profileGenders.find(value => value === filters.gender);
  // Older searches could select Meetings without Hosts and still require
  // every result to be a host. Honour the explicit choice of map content.
  return {
    ...(gender && { gender }),
    ...(filters.canHost === true &&
      !meetingsWithoutHosts(types) && {
        canHost: true,
      }),
  };
}

function getCacheKey(userId?: string | null): string {
  return userId ? `search.filters.${userId}` : 'search.filters';
}

function readCachedFilters(userId?: string | null): SearchFilters {
  if (typeof window === 'undefined' || !window.localStorage) {
    return { ...DEFAULT_FILTERS };
  }

  try {
    const cached = window.localStorage.getItem(getCacheKey(userId));

    if (!cached) {
      return { ...DEFAULT_FILTERS };
    }

    const parsed = JSON.parse(cached) as Partial<SearchFilters>;
    delete parsed.communityNotes;
    const relationship = readRelationship(parsed);
    const types =
      Array.isArray(parsed.types) &&
      (parsed.types.length > 0 || parsed.volunteering)
        ? normalizeTypes(parsed.types, parsed.volunteering)
        : DEFAULT_FILTERS.types;
    const hostFilters = readHostFilters(parsed, types);
    delete parsed.gender;
    delete parsed.canHost;
    delete parsed.connectionsOnly;
    delete parsed.contactsOfContactsOnly;
    return {
      ...DEFAULT_FILTERS,
      ...parsed,
      ...hostFilters,
      types,
      relationship,
      multipleGuests: parsed.multipleGuests === true,
    };
  } catch {
    return { ...DEFAULT_FILTERS };
  }
}

function writeCachedFilters(
  userId: string | null | undefined,
  filters: SearchFilters,
): void {
  if (typeof window === 'undefined' || !window.localStorage) {
    return;
  }

  window.localStorage.setItem(getCacheKey(userId), JSON.stringify(filters));
}

export function getSearchFilters(userId?: string | null): SearchFilters {
  return readCachedFilters(userId);
}

export function readSearchFiltersParam(value?: string): SearchFilters | null {
  if (!value) return null;

  let parsed: unknown;
  try {
    parsed = JSON.parse(value);
  } catch {
    return null;
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    return null;
  }

  const filters = parsed as Partial<SearchFilters>;
  const volunteering = filters.volunteering === true;
  const types = Array.isArray(filters.types)
    ? normalizeTypes(
        filters.types.filter(type => typeof type === 'string'),
        volunteering,
      )
    : DEFAULT_FILTERS.types;
  return {
    types,
    tribes: Array.isArray(filters.tribes)
      ? filters.tribes.filter(
          id => typeof id === 'string' && /^[a-f0-9]{24}$/i.test(id),
        )
      : [],
    languages: Array.isArray(filters.languages)
      ? filters.languages.filter(language => typeof language === 'string')
      : [],
    seen: filters.seen?.months === 24 ? { months: 24 } : DEFAULT_FILTERS.seen,
    relationship: readRelationship(filters),
    volunteering,
    multipleGuests: filters.multipleGuests === true,
    ...readHostFilters(filters, types),
  };
}

export function setSearchFilter(
  userId: string | null | undefined,
  filter: string,
  content: unknown,
): SearchFilters {
  return setSearchFilters(userId, { [filter]: content });
}

export function setSearchFilters(
  userId: string | null | undefined,
  changes: Partial<SearchFilters>,
  current = readCachedFilters(userId),
): SearchFilters {
  const filters = { ...current, ...changes };
  filters.types = normalizeTypes(filters.types, filters.volunteering);
  // The most recent explicit selection wins, including from the Results tab.
  if (changes.types && filters.types.includes('meet')) {
    delete filters.canHost;
  } else if (changes.canHost && meetingsWithoutHosts(filters.types)) {
    filters.types = ['host'];
  }
  writeCachedFilters(userId, filters);
  return filters;
}

export { DEFAULT_FILTERS, normalizeTypes };
