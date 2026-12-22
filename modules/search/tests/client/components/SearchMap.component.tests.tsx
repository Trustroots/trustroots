import React from 'react';
import {
  act,
  fireEvent,
  render as rtlRender,
  screen,
  waitFor,
} from '@testing-library/react';
import { fakeAnalytics } from '@/testutils/client/analytics.testutil';
import { deferred } from '@/testutils/client/deferred.testutil';

import '@/config/client/i18n';
import type { MapDefaultLocation } from '@/modules/core/client/utils/use-map-default-location';
import SearchMap from '@/modules/search/client/components/SearchMap.component';
import { featureId } from '@/modules/search/client/utils/feature-id';
import type {
  getOffer,
  queryOffers,
} from '@/modules/offers/client/api/offers.api';
import type {
  OfferReadPayload,
  OfferSearchFeature,
  OfferSearchFeatureCollection,
} from '@/modules/offers/shared/offer';
import { resolveMalformed } from '@/testutils/client/malformed-fixtures';
import type {
  MapBounds,
  MapProps,
  MapView,
} from '@/modules/core/client/components/Map/types';

const analytics = fakeAnalytics();
const render = (...[ui, options]: Parameters<typeof rtlRender>) =>
  rtlRender(ui, { wrapper: analytics.wrapper, ...options });

let mockApproximateLocation: MapDefaultLocation | null = null;
let mockHasSavedLocation = true;
const mockStopDefaultLocation = vi.fn();
const mockDefaultLocation = vi.fn();
vi.mock('@/modules/core/client/utils/use-map-default-location', () => ({
  __esModule: true,
  default: (enabled: boolean) => {
    mockDefaultLocation(enabled);
    return [enabled ? mockApproximateLocation : null, mockStopDefaultLocation];
  },
}));
vi.mock('@/modules/core/client/components/DeviceLocationButton', () => ({
  __esModule: true,
  default: ({
    onRequest,
    onLocation,
    onApproximateLocation,
  }: {
    onRequest?: () => void;
    onLocation: (location: { lat: number; lng: number }) => void;
    onApproximateLocation?: (location: MapDefaultLocation) => void;
  }) => (
    <div>
      <button
        onClick={() => {
          onRequest?.();
          onLocation({ lat: 0, lng: 0 });
        }}
        type="button"
      >
        Mock precise location
      </button>
      <button
        onClick={() => {
          onRequest?.();
          onApproximateLocation?.({
            latitude: 12,
            longitude: 23,
            zoom: 5,
          });
        }}
        type="button"
      >
        Mock approximate location
      </button>
    </div>
  ),
}));

function readOffer(
  overrides: Partial<OfferReadPayload> = {},
): OfferReadPayload {
  return {
    _id: 'offer-1',
    type: 'host',
    location: [12, 34],
    user: { _id: 'member-1', username: 'fictional-host' },
    ...overrides,
  };
}

type SearchMapProps = React.ComponentProps<typeof SearchMap>;
type SearchMapRenderProps = Partial<SearchMapProps>;
type OfferSearchResponse = OfferSearchFeatureCollection;
type MockGetOffer = typeof getOffer;
type MockQueryOffers = typeof queryOffers;
const mockGetOffer =
  vi.fn<(...args: Parameters<MockGetOffer>) => ReturnType<MockGetOffer>>();
const mockQueryOffers =
  vi.fn<
    (...args: Parameters<MockQueryOffers>) => ReturnType<MockQueryOffers>
  >();
vi.mock('@/modules/offers/client/api/offers.api', () => ({
  getOffer: (offerId: string) => mockGetOffer(offerId),
  queryOffers: (query?: Parameters<MockQueryOffers>[0]) =>
    mockQueryOffers(query),
}));

vi.mock('@/modules/core/client/hooks/use-debounced-callback', () => ({
  __esModule: true,
  default: <Callback extends (...args: never[]) => unknown>(
    callback: Callback,
  ) => Object.assign(callback, { cancel: vi.fn() }),
}));

// Partial coordinates are intentional regression inputs for fallback behaviour.
let mockPersistentMapLocation: {
  latitude?: number;
  longitude?: number;
  zoom?: number;
} = {
  latitude: 48.6908333333,
  longitude: 9.14055555556,
  zoom: 2,
};
const mockSetPersistentMapLocation = vi.fn();
vi.mock('@/modules/search/client/hooks/use-persistent-map-location', () => ({
  __esModule: true,
  default: () => [
    mockPersistentMapLocation,
    mockSetPersistentMapLocation,
    mockHasSavedLocation,
  ],
}));

vi.mock('@/modules/search/client/components/SearchMapNoContent', () => {
  return {
    default: function MockSearchMapNoContent() {
      return <div>Zoom closer to find members.</div>;
    },
  };
});

const mockHandle = {
  fitBounds: vi.fn(),
  flyTo: vi.fn(),
  setPointState: vi.fn(),
};
const mockCluster = { expansionZoom: vi.fn(), leaves: vi.fn() };
let mockBounds: MapBounds;
let mockAutoLoad = true;
let mockMapProps!: MapProps;
vi.mock('@/modules/core/client/components/Map/index', () => ({
  default: function MockMap(props: MapProps) {
    mockMapProps = props;
    React.useImperativeHandle(props.ref, () => mockHandle);
    React.useEffect(() => {
      // Maps load after the page's own mount effects have run.
      if (mockAutoLoad) {
        void Promise.resolve().then(() =>
          act(() => props.onLoad!(props.view, mockBounds)),
        );
      }
    }, []);
    return <div data-testid="search-map-canvas">{props.children}</div>;
  },
}));

const flushPromises = () => act(async () => {});

function renderSearchMap(props: SearchMapRenderProps = {}) {
  const defaultProps: SearchMapProps = {
    filters: '{}',
    isUserPublic: true,
    onOfferClose: vi.fn(),
    onOfferOpen: vi.fn(),
  };
  return render(<SearchMap {...{ ...defaultProps, ...props }} />);
}

function mapView() {
  const map = document.querySelector<HTMLElement>('.search-map')!;
  return {
    latitude: Number(map.dataset.mapLatitude),
    longitude: Number(map.dataset.mapLongitude),
    zoom: Number(map.dataset.mapZoom),
  };
}

function layer(id: string) {
  return mockMapProps.layers!.find(layer => layer.id === id)!;
}

function clickPoint(layerId: string, properties: Record<string, unknown>) {
  act(() =>
    mockMapProps.onPointClick!(layerId, {
      id: featureId(String(properties.id)),
      latitude: 0,
      longitude: 0,
      colour: '#000',
      properties,
    }),
  );
}

function clickOfferPin(id: string) {
  clickPoint('offers', { id });
}

function clickCluster(layerId: string, [longitude, latitude]: number[]) {
  act(() =>
    mockMapProps.onClusterClick!(layerId, {
      latitude,
      longitude,
      expansionZoom: mockCluster.expansionZoom,
      leaves: mockCluster.leaves,
    }),
  );
}

function clickOfferCluster(coordinates: number[] = [24, 60]) {
  clickCluster('offers', coordinates);
}

const DATELINE_BOUNDS = {
  northEast: { lat: 10, lng: -170 },
  southWest: { lat: -10, lng: 170 },
};

const WORLD_BOUNDS = {
  northEast: { lat: 90, lng: 180 },
  southWest: { lat: -90, lng: -180 },
};

const DATELINE_OFFER_FEATURES: OfferSearchFeature[] = [
  {
    type: 'Feature',
    geometry: { type: 'Point', coordinates: [179, 0] },
    properties: { id: 'east', type: 'host', meeting: true, volunteering: true },
  },
  {
    type: 'Feature',
    geometry: { type: 'Point', coordinates: [-179, 0] },
    properties: { id: 'west', type: 'meet' },
  },
  {
    type: 'Feature',
    geometry: { type: 'Point', coordinates: [0, 0] },
    properties: { id: 'middle', type: 'host' },
  },
  {
    type: 'Feature',
    geometry: { type: 'Point', coordinates: [179, 20] },
    properties: { id: 'north', type: 'meet' },
  },
];

function moveMap(view: MapView) {
  fireEvent.pointerDown(screen.getByTestId('search-map-canvas'));
  mockMapProps.onMove!(view, mockBounds);
}

function moveEnd() {
  act(() => {
    mockMapProps.onMove!(mapView(), mockBounds);
    mockMapProps.onMoveEnd!(mapView(), mockBounds, false);
  });
}

function flushMapViewport(viewport: MapView) {
  act(() => {
    moveMap(viewport);
  });
  moveEnd();
}

beforeEach(() => {
  mockStopDefaultLocation.mockClear();
  mockDefaultLocation.mockClear();
  mockSetPersistentMapLocation.mockClear();
  mockApproximateLocation = null;
  mockHasSavedLocation = true;
  mockPersistentMapLocation = {
    latitude: 48.6908333333,
    longitude: 9.14055555556,
    zoom: 2,
  };
  analytics.track.mockClear();
  mockAutoLoad = true;
  mockBounds = {
    northEast: { lat: 89.5, lng: 179.5 },
    southWest: { lat: -89.5, lng: -179.5 },
  };
  mockHandle.flyTo.mockImplementation((view: MapView) => moveMap(view));
  mockCluster.expansionZoom.mockResolvedValue(18);
  mockGetOffer.mockResolvedValue(readOffer());
  mockQueryOffers.mockResolvedValue({
    features: [],
    type: 'FeatureCollection',
  });
  vi.clearAllMocks();
});

describe('Search', () => {
  it('uses an approximate initial viewport without persisting it', () => {
    mockHasSavedLocation = false;
    mockApproximateLocation = { latitude: 34, longitude: -17, zoom: 6 };
    renderSearchMap({ location: {} });
    expect(mapView().latitude).toBe(34);
    expect(mapView().longitude).toBe(-17);
    expect(
      screen.getByRole('link', { name: 'Data credits' }),
    ).toBeInTheDocument();
    expect(mockSetPersistentMapLocation).not.toHaveBeenCalled();
  });

  it('keeps recent saved positions ahead of approximate locations', () => {
    mockApproximateLocation = { latitude: 34, longitude: -17, zoom: 6 };
    renderSearchMap();
    expect(mockDefaultLocation).toHaveBeenCalledWith(false);
    expect(mapView().latitude).toBe(mockPersistentMapLocation.latitude);
  });

  it('stops GeoIP and forwards precise and approximate device locations', () => {
    mockHasSavedLocation = false;
    const onDeviceLocationRequest = vi.fn();
    const onDeviceLocation = vi.fn();
    const onApproximateLocation = vi.fn();
    renderSearchMap({
      onDeviceLocationRequest,
      onDeviceLocation,
      onApproximateLocation,
    });
    mockStopDefaultLocation.mockClear();

    fireEvent.click(
      screen.getByRole('button', { name: 'Mock precise location' }),
    );
    fireEvent.click(
      screen.getByRole('button', { name: 'Mock approximate location' }),
    );

    expect(mockDefaultLocation).toHaveBeenCalledWith(true);
    expect(mockStopDefaultLocation).toHaveBeenCalled();
    expect(onDeviceLocationRequest).toHaveBeenCalledTimes(2);
    expect(onDeviceLocation).toHaveBeenCalledWith({ lat: 0, lng: 0 });
    expect(onApproximateLocation).toHaveBeenCalledWith({
      latitude: 12,
      longitude: 23,
      zoom: 5,
    });
  });

  it('does not reapply GeoIP after a member clears a later explicit destination', () => {
    mockHasSavedLocation = false;
    mockApproximateLocation = { latitude: 34, longitude: -17, zoom: 6 };
    const props = {
      filters: '{}',
      isUserPublic: true,
      onOfferClose: vi.fn(),
      onOfferOpen: vi.fn(),
    };
    const { rerender } = render(<SearchMap {...props} location={{}} />);
    expect(mapView().latitude).toBe(34);
    rerender(<SearchMap {...props} location={{ lat: 12, lng: 23 }} />);
    expect(mapView().latitude).toBe(12);
    rerender(<SearchMap {...props} location={{}} />);
    expect(mapView().latitude).toBe(12);
  });

  it('does not persist camera changes the member did not make', () => {
    renderSearchMap();
    act(() =>
      mockMapProps.onMove!(
        { latitude: 34, longitude: -17, zoom: 6 },
        mockBounds,
      ),
    );
    expect(mapView().latitude).toBe(34);
    expect(mockSetPersistentMapLocation).not.toHaveBeenCalled();
    expect(mockStopDefaultLocation).not.toHaveBeenCalled();
  });

  it('fetches visible offers once the map loads', async () => {
    mockPersistentMapLocation.zoom = 8;
    mockAutoLoad = false;
    renderSearchMap();
    expect(mockQueryOffers).not.toHaveBeenCalled();
    await act(async () => mockMapProps.onLoad!(mockMapProps.view, mockBounds));
    expect(mockQueryOffers).toHaveBeenCalled();
  });
  it('fits externally supplied bounds once the map loads', () => {
    const locationBounds = {
      northEast: { lat: 54, lng: 25 },
      southWest: { lat: 50, lng: 20 },
    };
    mockAutoLoad = false;
    renderSearchMap({ locationBounds });
    expect(mockHandle.fitBounds).not.toHaveBeenCalled();
    act(() => mockMapProps.onLoad!(mockMapProps.view, mockBounds));
    expect(mockHandle.fitBounds).toHaveBeenCalledWith(locationBounds, {
      padding: 40,
      animate: false,
    });
  });
  it('Map loads', async () => {
    render(
      <SearchMap
        filters="{}"
        isUserPublic={true}
        onOfferClose={() => {}}
        onOfferOpen={() => {}}
      />,
    );
  });

  it('stores viewport changes and fills the map container', () => {
    renderSearchMap();

    act(() => {
      moveMap({ latitude: 51, longitude: 12, zoom: 9 });
    });

    expect(mockSetPersistentMapLocation).toHaveBeenCalledWith({
      latitude: 51,
      longitude: 12,
      zoom: 9,
    });
    expect(mapView()).toEqual({ latitude: 51, longitude: 12, zoom: 9 });
    expect(mockMapProps.style).toEqual({ width: '100%', height: '100%' });
  });
  it('uses the default map location when persisted coordinates are missing', () => {
    mockPersistentMapLocation = {};

    renderSearchMap();

    expect(mapView().latitude).toBe(48.6908333333);
    expect(mapView().longitude).toBe(9.14055555556);
    expect(mapView().zoom).toBe(6);
  });

  it('accepts missing filters as an empty filter set', () => {
    renderSearchMap({
      filters: undefined,
    });

    expect(mockMapProps.layers!.map(({ id }) => id)).toEqual(['offers']);
  });
  it('queries public offers inside the visible map bounds', async () => {
    mockPersistentMapLocation = {
      ...mockPersistentMapLocation,
      zoom: 6,
    };

    renderSearchMap({
      filters: '{"hosting":"yes"}',
    });

    await waitFor(() => expect(mockQueryOffers).toHaveBeenCalledTimes(1));
    expect(mockQueryOffers).toHaveBeenLastCalledWith({
      filters: '{"hosting":"yes"}',
      view: 'map',
      northEastLat: 90,
      northEastLng: 180,
      southWestLat: -90,
      southWestLng: -180,
    });

    mockQueryOffers.mockClear();
    moveEnd();

    await waitFor(() => expect(mockQueryOffers).toHaveBeenCalledTimes(1));
    expect(layer('offers').points).toEqual([]);
  });

  it('requests the selected sort for the current map area', async () => {
    mockPersistentMapLocation.zoom = 6;
    const props = {
      filters: '{}',
      isUserPublic: true,
      onOfferClose: vi.fn(),
      onOfferOpen: vi.fn(),
    };
    const { rerender } = render(<SearchMap {...props} sort="name" />);
    await waitFor(() =>
      expect(mockQueryOffers).toHaveBeenLastCalledWith(
        expect.objectContaining({ view: 'map', sort: 'name' }),
      ),
    );
    const view = mapView();

    rerender(<SearchMap {...props} sort="experiences" />);
    await waitFor(() =>
      expect(mockQueryOffers).toHaveBeenLastCalledWith(
        expect.objectContaining({ view: 'map', sort: 'experiences' }),
      ),
    );
    expect(mapView()).toEqual(view);
  });

  it('counts each move into an area without offers once, without the place', async () => {
    mockPersistentMapLocation = {
      ...mockPersistentMapLocation,
      zoom: 6.4,
    };

    renderSearchMap({
      filters: '{"tribes":["circle-1"],"types":["meet"],"languages":[]}',
    });

    await waitFor(() =>
      expect(analytics.track).toHaveBeenCalledWith('search_no_results', {
        zoom: 6,
        filters: 2,
      }),
    );

    moveEnd();
    await waitFor(() => expect(mockQueryOffers).toHaveBeenCalledTimes(2));

    mockQueryOffers.mockResolvedValueOnce({
      features: DATELINE_OFFER_FEATURES,
      type: 'FeatureCollection',
    });
    moveEnd();
    await waitFor(() => expect(mockQueryOffers).toHaveBeenCalledTimes(3));
    await waitFor(() =>
      expect(layer('offers').points).toEqual(
        DATELINE_OFFER_FEATURES.map(({ geometry, properties }) =>
          expect.objectContaining({
            longitude: geometry.coordinates[0],
            latitude: geometry.coordinates[1],
            properties,
          }),
        ),
      ),
    );
    expect(analytics.track).toHaveBeenCalledTimes(1);

    moveEnd();
    await waitFor(() => expect(analytics.track).toHaveBeenCalledTimes(2));
  });

  it('keeps a newer offer response when an older viewport request finishes last', async () => {
    const onVisibleOffersChange = vi.fn();
    const requests: Array<(response: OfferSearchResponse) => void> = [];
    mockQueryOffers.mockImplementation(
      () => new Promise<OfferSearchResponse>(resolve => requests.push(resolve)),
    );

    renderSearchMap({ onVisibleOffersChange });
    act(() => moveMap({ latitude: 0, longitude: 0, zoom: 8 }));
    moveEnd();
    await waitFor(() => expect(requests).toHaveLength(1));

    act(() => moveMap({ latitude: 1, longitude: 1, zoom: 9 }));
    moveEnd();
    await waitFor(() => expect(requests).toHaveLength(2));

    await act(async () => {
      requests[1]!({
        features: [
          {
            type: 'Feature',
            geometry: { type: 'Point', coordinates: [13, 52] },
            properties: { id: 'new' },
          },
        ],
        type: 'FeatureCollection',
      });
      await Promise.resolve();
    });
    await waitFor(() =>
      expect(onVisibleOffersChange).toHaveBeenLastCalledWith([{ id: 'new' }]),
    );

    await act(async () => {
      requests[0]!({
        features: [
          {
            type: 'Feature',
            geometry: { type: 'Point', coordinates: [12, 51] },
            properties: { id: 'old' },
          },
        ],
        type: 'FeatureCollection',
      });
      await Promise.resolve();
    });

    expect(layer('offers').points).toEqual([
      {
        id: featureId('new'),
        longitude: 13,
        latitude: 52,
        colour: '#ccc',
        properties: { id: 'new' },
      },
    ]);
    expect(onVisibleOffersChange).toHaveBeenLastCalledWith([{ id: 'new' }]);
  });

  it('restores the offer colour when the owner replies', async () => {
    const host = DATELINE_OFFER_FEATURES[0]!;
    mockQueryOffers.mockResolvedValue({
      type: 'FeatureCollection',
      features: [
        {
          ...host,
          properties: { ...host.properties, awaitingReply: true },
        },
      ],
    });
    renderSearchMap();
    flushMapViewport({ latitude: 0, longitude: 180, zoom: 8 });
    await waitFor(() =>
      expect(layer('offers').points[0]?.colour).toBe('#858585'),
    );

    mockQueryOffers.mockResolvedValue({
      type: 'FeatureCollection',
      features: [host],
    });
    moveEnd();
    await waitFor(() =>
      expect(layer('offers').points[0]?.colour).toBe('#409b64'),
    );
  });

  it('reports only offer pins inside a viewport crossing the dateline', async () => {
    const onVisibleOffersChange = vi.fn();
    const onVisibleMapCountsChange = vi.fn();
    mockBounds = DATELINE_BOUNDS;
    mockQueryOffers.mockResolvedValue({
      features: DATELINE_OFFER_FEATURES,
      type: 'FeatureCollection',
    });

    renderSearchMap({ onVisibleOffersChange, onVisibleMapCountsChange });
    flushMapViewport({ latitude: 0, longitude: 180, zoom: 8 });

    await waitFor(() =>
      expect(onVisibleMapCountsChange).toHaveBeenLastCalledWith({
        host: 1,
        meet: 2,
        volunteering: 1,
      }),
    );
    expect(onVisibleOffersChange).toHaveBeenLastCalledWith([
      DATELINE_OFFER_FEATURES[0]!.properties,
      DATELINE_OFFER_FEATURES[1]!.properties,
    ]);

    mockBounds = WORLD_BOUNDS;
    const refresh = deferred<OfferSearchResponse>();
    mockQueryOffers.mockReturnValueOnce(refresh.promise);
    moveEnd();
    expect(onVisibleMapCountsChange).toHaveBeenLastCalledWith({});

    await act(async () =>
      refresh.resolve({
        features: DATELINE_OFFER_FEATURES,
        type: 'FeatureCollection',
      }),
    );
    expect(onVisibleOffersChange).toHaveBeenLastCalledWith([
      DATELINE_OFFER_FEATURES[0]!.properties,
      DATELINE_OFFER_FEATURES[1]!.properties,
      DATELINE_OFFER_FEATURES[2]!.properties,
      DATELINE_OFFER_FEATURES[3]!.properties,
    ]);
    expect(onVisibleMapCountsChange).toHaveBeenLastCalledWith({
      host: 2,
      meet: 3,
      volunteering: 1,
    });
  });

  it('does not query private member map offers', async () => {
    const onOfferClose = vi.fn();
    mockPersistentMapLocation = {
      ...mockPersistentMapLocation,
      zoom: 6,
    };

    renderSearchMap({
      isUserPublic: false,
      onOfferClose,
    });

    await waitFor(() => expect(mapView().zoom).toBe(6));
    expect(onOfferClose).not.toHaveBeenCalled();
    expect(mockQueryOffers).not.toHaveBeenCalled();
  });

  it('does not query offers before the map loads', async () => {
    mockPersistentMapLocation = {
      ...mockPersistentMapLocation,
      zoom: 6,
    };
    mockAutoLoad = false;

    renderSearchMap();

    await waitFor(() => expect(mapView().zoom).toBe(6));
    expect(mockQueryOffers).not.toHaveBeenCalled();
  });
  it('closes any open offer when the map canvas is clicked', async () => {
    const onOfferClose = vi.fn();
    renderSearchMap({ onOfferClose });

    expect(onOfferClose).not.toHaveBeenCalled();

    act(() => mockMapProps.onClick!([0, 0]));

    expect(onOfferClose).toHaveBeenCalledTimes(1);
  });
  it('clears the pin highlight when search filters change', async () => {
    const onOfferClose = vi.fn();
    const { rerender } = renderSearchMap({ onOfferClose });

    clickOfferPin('offer-id');
    expect(mockHandle.setPointState).toHaveBeenCalledWith(
      'offers',
      featureId('offer-id'),
      { selected: true, viewed: true },
    );

    rerender(
      <SearchMap
        filters='{"hosting":"yes"}'
        isUserPublic={true}
        onOfferClose={onOfferClose}
        onOfferOpen={vi.fn()}
      />,
    );

    await waitFor(() =>
      expect(mockHandle.setPointState).toHaveBeenCalledWith(
        'offers',
        featureId('offer-id'),
        { selected: false },
      ),
    );
    expect(onOfferClose).not.toHaveBeenCalled();
  });

  it('marks clicked offers selected and opens the offer details', async () => {
    const onOfferOpen = vi.fn();
    const offer = readOffer();
    mockGetOffer.mockResolvedValueOnce(offer);

    renderSearchMap({ onOfferOpen });

    clickOfferPin('offer-1');

    expect(mockHandle.setPointState).toHaveBeenCalledWith(
      'offers',
      featureId('offer-1'),
      { selected: true, viewed: true },
    );
    await waitFor(() => expect(onOfferOpen).toHaveBeenCalledWith(offer));
  });

  it('opens the offer named by the pin rather than its numeric map feature id', async () => {
    renderSearchMap();

    clickOfferPin('offer-1');

    await waitFor(() => expect(mockGetOffer).toHaveBeenCalledWith('offer-1'));
    expect(mockGetOffer).not.toHaveBeenCalledWith(String(featureId('offer-1')));
  });

  it('opens the clicked offer with the shared contacts from the fetched feature', async () => {
    const onOfferOpen = vi.fn();
    const offer = readOffer();
    const contactsInCommon = [
      {
        _id: 'shared',
        username: 'shared-member',
        displayName: 'Shared Member',
      },
    ];
    mockGetOffer.mockResolvedValueOnce(offer);
    mockQueryOffers.mockResolvedValue({
      type: 'FeatureCollection',
      features: [
        {
          type: 'Feature',
          geometry: { type: 'Point', coordinates: [13, 52] },
          properties: { id: 'offer-1', contactsInCommon },
        },
      ],
    });
    renderSearchMap({
      filters: JSON.stringify({ relationship: 'extended' }),
      onOfferOpen,
    });
    flushMapViewport({ latitude: 0, longitude: 0, zoom: 8 });
    await waitFor(() => expect(layer('offers').points).toHaveLength(1));
    clickOfferPin('offer-1');
    await waitFor(() =>
      expect(onOfferOpen).toHaveBeenCalledWith({ ...offer, contactsInCommon }),
    );
  });

  it('clears the selected pin and ignores its pending details after device navigation', async () => {
    let resolveOffer!: (offer: Awaited<ReturnType<MockGetOffer>>) => void;
    mockGetOffer.mockReturnValueOnce(
      new Promise(resolve => {
        resolveOffer = resolve;
      }),
    );
    const props = {
      filters: '{}',
      isUserPublic: true,
      onOfferClose: vi.fn(),
      onOfferOpen: vi.fn(),
    };
    const { rerender } = renderSearchMap(props);
    clickOfferPin('offer-1');

    rerender(
      <SearchMap
        {...props}
        location={{ lat: 0, lng: 0, zoom: 13, clearSelection: true }}
      />,
    );

    expect(mockHandle.setPointState).toHaveBeenCalledWith(
      'offers',
      featureId('offer-1'),
      { selected: false },
    );
    await act(async () => resolveOffer(readOffer()));
    expect(props.onOfferOpen).not.toHaveBeenCalled();

    const nextOffer = readOffer();
    mockGetOffer.mockResolvedValueOnce(nextOffer);
    clickOfferPin('offer-2');
    await waitFor(() =>
      expect(props.onOfferOpen).toHaveBeenCalledWith(nextOffer),
    );
  });

  it('ignores unclustered offer clicks that do not include an offer id', () => {
    renderSearchMap();

    clickPoint('offers', {});

    expect(mockGetOffer).not.toHaveBeenCalled();
    expect(mockHandle.setPointState).not.toHaveBeenCalled();
  });
  it('clears the previous selected offer when selecting another one', () => {
    renderSearchMap();

    clickOfferPin('offer-1');
    clickOfferPin('offer-2');

    expect(mockHandle.setPointState).toHaveBeenCalledWith(
      'offers',
      featureId('offer-1'),
      { selected: false },
    );
  });

  it('does not open the sidebar when clicked offer details are unavailable', async () => {
    const onOfferOpen = vi.fn();
    resolveMalformed(mockGetOffer, null);

    renderSearchMap({ onOfferOpen });

    clickOfferPin('missing-offer');

    await waitFor(() =>
      expect(mockGetOffer).toHaveBeenCalledWith('missing-offer'),
    );
    expect(onOfferOpen).not.toHaveBeenCalled();
  });

  it('zooms to clusters using the cluster expansion zoom', async () => {
    mockCluster.expansionZoom.mockResolvedValueOnce(9);
    renderSearchMap();

    clickOfferCluster();
    await flushPromises();
    expect(mapView()).toEqual({ latitude: 60, longitude: 24, zoom: 10 });

    clickOfferCluster();
    await flushPromises();
    expect(mapView().zoom).toBe(12);
  });
  it('stays put when a cluster has no expansion zoom', async () => {
    renderSearchMap();
    mockCluster.expansionZoom.mockRejectedValueOnce(new Error('missing zoom'));

    clickOfferCluster();
    await flushPromises();

    expect(mapView().zoom).toBe(2);
    expect(mockCluster.leaves).not.toHaveBeenCalled();
  });
  it('applies external location bounds and selected location updates', async () => {
    const locationBounds = {
      northEast: { lat: 54, lng: 25 },
      southWest: { lat: 50, lng: 20 },
    };
    renderSearchMap({ location: { lat: 10, lng: 20 }, locationBounds });

    await waitFor(() =>
      expect(mockHandle.fitBounds).toHaveBeenCalledWith(locationBounds, {
        padding: 40,
        animate: false,
      }),
    );
    expect(mockMapProps.view).toEqual({ latitude: 10, longitude: 20, zoom: 6 });
    expect(mapView()).toEqual({ latitude: 10, longitude: 20, zoom: 6 });
  });
  it('only renders the offers layer with a legacy notes preference', () => {
    renderSearchMap({ filters: JSON.stringify({ communityNotes: true }) });
    expect(mockMapProps.layers!.map(layer => layer.id)).toEqual(['offers']);
  });
  it('retries the current area, filters and sort without counting failures as empty', async () => {
    mockPersistentMapLocation.zoom = 8;
    mockBounds = DATELINE_BOUNDS;
    const onVisibleMapCountsChange = vi.fn();
    const filters = '{"types":["meet"]}';
    mockQueryOffers.mockRejectedValueOnce(new Error('offline'));
    renderSearchMap({ filters, sort: 'name', onVisibleMapCountsChange });

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Could not load offers in this area.',
    );
    expect(onVisibleMapCountsChange).toHaveBeenLastCalledWith({});
    expect(analytics.track).not.toHaveBeenCalled();
    expect(mockQueryOffers).toHaveBeenCalledWith({
      view: 'map',
      filters,
      sort: 'name',
      northEastLat: 11.25,
      northEastLng: -168.75,
      southWestLat: -11.25,
      southWestLng: 168.75,
    });

    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(analytics.track).toHaveBeenCalledTimes(1));
    expect(mockQueryOffers).toHaveBeenCalledTimes(2);
    expect(mockQueryOffers.mock.calls[1]).toEqual(
      mockQueryOffers.mock.calls[0],
    );
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(onVisibleMapCountsChange).toHaveBeenLastCalledWith({
      host: 0,
      meet: 0,
      volunteering: 0,
    });
  });

  it('keeps pins after a failed refresh and recovers after another move', async () => {
    mockPersistentMapLocation.zoom = 6;
    mockQueryOffers.mockResolvedValue({
      features: DATELINE_OFFER_FEATURES,
      type: 'FeatureCollection',
    });
    renderSearchMap();
    await waitFor(() => expect(layer('offers').points).toHaveLength(4));
    mockQueryOffers.mockRejectedValueOnce(new Error('network failed'));
    moveEnd();
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(layer('offers').points).toHaveLength(4);
    moveEnd();
    await flushPromises();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(analytics.track).not.toHaveBeenCalled();
  });

  it('ignores a late failure after a newer search succeeds', async () => {
    mockPersistentMapLocation.zoom = 6;
    const pending = deferred<OfferSearchResponse>();
    mockQueryOffers.mockReturnValueOnce(pending.promise);
    renderSearchMap();
    await waitFor(() => expect(mockQueryOffers).toHaveBeenCalledTimes(1));
    flushMapViewport({ latitude: 0, longitude: 0, zoom: 8 });
    await waitFor(() => expect(analytics.track).toHaveBeenCalledTimes(1));
    await act(async () => pending.reject(new Error('late failure')));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('ignores an empty response while the next viewport is still moving', async () => {
    mockPersistentMapLocation.zoom = 6;
    const pending = deferred<OfferSearchResponse>();
    mockQueryOffers.mockReturnValueOnce(pending.promise);
    renderSearchMap();
    await waitFor(() => expect(mockQueryOffers).toHaveBeenCalledTimes(1));
    act(() => moveMap({ latitude: 0, longitude: 0, zoom: 2 }));
    await act(async () =>
      pending.resolve({ features: [], type: 'FeatureCollection' }),
    );
    expect(analytics.track).not.toHaveBeenCalled();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});
