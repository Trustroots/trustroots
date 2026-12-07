import axios from './http-client';

import { getMapBoxToken } from '../utils/map';
import {
  getBounds,
  getCenter,
  shortTitle,
  type Geolocation,
  type MapBounds,
  type MapPoint,
} from '../utils/location';

interface LocationFeature extends Geolocation {
  id: string;
}

export interface LocationSuggestion extends LocationFeature {
  trTitle: string;
  suggestionLabel?: string;
}

type LocationSuggestionOptions = {
  types?: string;
  includeLocalName?: boolean;
  token?: string | false;
  signal?: AbortSignal;
};

export async function fetchLocationSuggestions(
  query: string,
  {
    types,
    includeLocalName = false,
    token = getMapBoxToken(),
    signal,
  }: LocationSuggestionOptions = {},
): Promise<LocationSuggestion[]> {
  if (!token || !query || query.length <= 1) {
    return [];
  }

  try {
    const url = `https://api.mapbox.com/geocoding/v5/mapbox.places/${encodeURIComponent(query)}.json`;
    const params = { access_token: token, ...(types ? { types } : {}) };
    const requestOptions = signal ? { signal } : {};
    const englishRequest = axios.get<{ features?: LocationFeature[] }>(url, {
      ...requestOptions,
      params: { ...params, language: 'en' },
    });
    // Omitting language returns Mapbox's default names. Match by ID because
    // changing the language can change result order and which places are returned.
    const localRequest = includeLocalName
      ? axios
          .get<{ features?: LocationFeature[] }>(url, {
            ...requestOptions,
            params,
            timeout: 2000,
          })
          .then(response => response.data?.features)
          .catch(() => undefined)
      : undefined;
    const { data, status } = await englishRequest;

    if (status !== 200 || !data?.features?.length) {
      return [];
    }

    const localFeatures = (await localRequest) ?? [];
    const localNames = new Map(
      localFeatures.map(feature => [feature.id, feature.text?.trim()]),
    );

    return data.features.map(feature => {
      const trTitle = shortTitle(feature);
      const localName = localNames.get(feature.id);
      if (
        localName &&
        feature.text &&
        localName.normalize().toLowerCase() !==
          feature.text.trim().normalize().toLowerCase()
      ) {
        return {
          ...feature,
          trTitle,
          suggestionLabel: `${trTitle} (${localName})`,
        };
      }
      return { ...feature, trTitle };
    });
  } catch {
    return [];
  }
}

export function locatePlace(
  feature: LocationFeature,
):
  | { data: MapBounds; type: 'bounds' }
  | { data: MapPoint; type: 'center' }
  | null {
  const bounds = getBounds(feature);
  const center = getCenter(feature);

  if (bounds) {
    return { data: bounds, type: 'bounds' };
  }

  if (center) {
    return { data: center, type: 'center' };
  }

  return null;
}
