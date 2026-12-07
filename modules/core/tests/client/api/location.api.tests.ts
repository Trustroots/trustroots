import type { Mocked, MockedFunction } from 'vitest';
import axios from 'axios';

import { getMapBoxToken } from '@/modules/core/client/utils/map';
import {
  fetchLocationSuggestions,
  locatePlace,
} from '@/modules/core/client/api/location.api';
import {
  getBounds,
  getCenter,
  type MapBounds,
  type MapPoint,
} from '@/modules/core/client/utils/location';

vi.mock(
  'axios',
  async () => await import('@/modules/core/tests/client/api/axios.mock'),
);
vi.mock('@/modules/core/client/utils/map', () => ({
  getMapBoxToken: vi.fn(),
}));
vi.mock('@/modules/core/client/utils/location', () => ({
  getBounds: vi.fn(),
  getCenter: vi.fn(),
  shortTitle: vi.fn(
    (feature: { text?: string; place_name?: string }) =>
      feature.text || feature.place_name || '',
  ),
}));

const mockedAxios = axios as Mocked<typeof axios>;
const getMapBoxTokenMock = getMapBoxToken as MockedFunction<
  typeof getMapBoxToken
>;
const getBoundsMock = getBounds as MockedFunction<typeof getBounds>;
const getCenterMock = getCenter as MockedFunction<typeof getCenter>;

describe('location api', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('returns an empty list when the token or query is missing', async () => {
    getMapBoxTokenMock.mockReturnValue('mapbox-token');
    await expect(fetchLocationSuggestions('A')).resolves.toEqual([]);
    getMapBoxTokenMock.mockReturnValue(false);

    await expect(fetchLocationSuggestions('Paris')).resolves.toEqual([]);
    expect(mockedAxios.get).not.toHaveBeenCalled();
  });

  it('returns mapped suggestions when Mapbox responds with features', async () => {
    getMapBoxTokenMock.mockReturnValue('mapbox-token');
    mockedAxios.get.mockResolvedValue({
      status: 200,
      data: {
        features: [
          { id: 'place-1', text: 'Paris', place_name: 'Paris, France' },
        ],
      },
    });

    await expect(
      fetchLocationSuggestions('Paris', { types: 'place' }),
    ).resolves.toEqual([
      {
        id: 'place-1',
        place_name: 'Paris, France',
        text: 'Paris',
        trTitle: 'Paris',
      },
    ]);

    expect(mockedAxios.get).toHaveBeenCalledWith(
      'https://api.mapbox.com/geocoding/v5/mapbox.places/Paris.json',
      {
        params: {
          access_token: 'mapbox-token',
          language: 'en',
          types: 'place',
        },
      },
    );
  });

  it('pairs names by feature ID and keeps the English result order', async () => {
    getMapBoxTokenMock.mockReturnValue('mapbox-token');
    mockedAxios.get
      .mockResolvedValueOnce({
        status: 200,
        data: {
          features: [
            { id: 'place-1', text: 'Alderhaven', center: [135, 35] },
            { id: 'place-2', text: 'Silverbrook' },
            { id: 'place-3', text: 'Woodmere' },
            { id: 'place-4', place_name: 'Westfield County' },
            { id: 'place-5', text: 'Oakridge' },
          ],
        },
      })
      .mockResolvedValueOnce({
        status: 200,
        data: {
          features: [
            { id: 'place-2', text: ' silverbrook ' },
            { id: 'place-1', text: ' アルダーヘイヴン ' },
            { id: 'place-4', text: 'Westfeld' },
            { id: 'place-5' },
            { id: 'place-6', text: 'Alderdale' },
          ],
        },
      });

    await expect(
      fetchLocationSuggestions('Alder', {
        includeLocalName: true,
        types: 'place',
      }),
    ).resolves.toEqual([
      {
        id: 'place-1',
        text: 'Alderhaven',
        center: [135, 35],
        trTitle: 'Alderhaven',
        suggestionLabel: 'Alderhaven (アルダーヘイヴン)',
      },
      { id: 'place-2', text: 'Silverbrook', trTitle: 'Silverbrook' },
      { id: 'place-3', text: 'Woodmere', trTitle: 'Woodmere' },
      {
        id: 'place-4',
        place_name: 'Westfield County',
        trTitle: 'Westfield County',
      },
      { id: 'place-5', text: 'Oakridge', trTitle: 'Oakridge' },
    ]);
    expect(mockedAxios.get).toHaveBeenNthCalledWith(
      2,
      'https://api.mapbox.com/geocoding/v5/mapbox.places/Alder.json',
      {
        params: { access_token: 'mapbox-token', types: 'place' },
        timeout: 2000,
      },
    );
  });

  it('keeps English suggestions when the local lookup fails', async () => {
    getMapBoxTokenMock.mockReturnValue('mapbox-token');
    const feature = { id: 'place-1', text: 'Alderhaven' };
    mockedAxios.get
      .mockResolvedValueOnce({ status: 200, data: { features: [feature] } })
      .mockRejectedValueOnce(new Error('Network error'));

    await expect(
      fetchLocationSuggestions('Alder', { includeLocalName: true }),
    ).resolves.toEqual([{ ...feature, trTitle: 'Alderhaven' }]);
  });

  it('returns an empty list when the Mapbox request fails', async () => {
    getMapBoxTokenMock.mockReturnValue('mapbox-token');
    mockedAxios.get.mockRejectedValue(new Error('Network error'));

    await expect(fetchLocationSuggestions('Paris')).resolves.toEqual([]);
  });

  it('returns an empty list for unsuccessful or empty Mapbox responses', async () => {
    getMapBoxTokenMock.mockReturnValue('mapbox-token');
    mockedAxios.get.mockResolvedValueOnce({
      status: 500,
      data: { features: [] },
    });
    await expect(fetchLocationSuggestions('Paris')).resolves.toEqual([]);

    mockedAxios.get.mockResolvedValueOnce({ status: 200, data: {} });
    await expect(fetchLocationSuggestions('Paris')).resolves.toEqual([]);
  });

  it('locates a place using bounds when available', () => {
    const bounds: MapBounds = {
      northEast: { lat: 1, lng: 2 },
      southWest: { lat: 0, lng: 1 },
    };
    getBoundsMock.mockReturnValue(bounds);
    getCenterMock.mockReturnValue(false);

    expect(locatePlace({ id: 'place-1' })).toEqual({
      data: bounds,
      type: 'bounds',
    });
  });

  it('locates a place using centre coordinates when bounds are unavailable', () => {
    const center: MapPoint = { lat: 48.8, lng: 2.3 };
    getBoundsMock.mockReturnValue(false);
    getCenterMock.mockReturnValue(center);

    expect(locatePlace({ id: 'place-1' })).toEqual({
      data: center,
      type: 'center',
    });
  });

  it('returns null when neither bounds nor centre are available', () => {
    getBoundsMock.mockReturnValue(false);
    getCenterMock.mockReturnValue(false);

    expect(locatePlace({ id: 'place-1' })).toBeNull();
  });
});
