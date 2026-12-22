// External dependencies
import useDebouncedCallback from '@/modules/core/client/hooks/use-debounced-callback';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  countNarrowingFilters,
  type SearchFilters,
} from '../utils/search-filters';
import type { SearchResultOffer } from './SearchSidebarResults.component';
import type {
  OfferSearchFeatureCollection,
  OfferSearchFeatureProperties,
  PlaceHostSort,
} from '@/modules/offers/shared/offer';

// Internal dependencies
import Map from '@/modules/core/client/components/Map/index';
import type {
  MapBounds,
  MapCluster,
  MapHandle,
  MapPoint,
} from '@/modules/core/client/components/Map/types';
import {
  CLUSTER_MAX_ZOOM,
  HOST_COLOUR,
  MEETING_COLOUR,
  VOLUNTEERING_COLOUR,
  MIN_ZOOM,
  SOURCE_OFFERS,
} from './constants';
import { DEFAULT_LOCATION } from '@/modules/core/client/utils/constants';
import useMapDefaultLocation, {
  type MapDefaultLocation,
} from '@/modules/core/client/utils/use-map-default-location';
import MapDefaultAttribution from '@/modules/core/client/components/Map/MapDefaultAttribution';
import DeviceLocationButton from '@/modules/core/client/components/DeviceLocationButton';
import type { DeviceLocation } from '@/modules/core/client/utils/use-device-location';
import { useAnalytics } from '@trustroots/analytics/client';
import SearchMapNoContent from './SearchMapNoContent';
import MapOffersError, { type MapOffersStatus } from './MapOffersError';
import { ensureValidLat, ensureValidLng } from '../utils';
import { featureId } from '../utils/feature-id';
import { getOffer, queryOffers } from '@/modules/offers/client/api/offers.api';
import usePersistentMapLocation from '../hooks/use-persistent-map-location';

interface MapLocation {
  lat: number;
  lng: number;
  zoom?: number;
  clearSelection?: boolean;
}

export interface VisibleMapCounts {
  host?: number;
  meet?: number;
  volunteering?: number;
}

interface SearchMapProps {
  filters: string;
  sort?: PlaceHostSort;
  isUserPublic: boolean;
  location?: Partial<MapLocation> | null;
  locationBounds?: Partial<MapBounds> | null;
  onOfferClose: () => void;
  onOfferOpen: (offer: SearchResultOffer) => void;
  onVisibleOffersChange?: (offers: OfferSearchFeatureProperties[]) => void;
  onVisibleMapCountsChange?: (counts: VisibleMapCounts) => void;
  onOffersStatusChange?: (status: MapOffersStatus) => void;
  onDeviceLocationRequest?: () => void;
  onDeviceLocation?: (location: DeviceLocation) => void;
  onApproximateLocation?: (location: MapDefaultLocation) => void;
}

interface MapViewport {
  latitude: number;
  longitude: number;
  zoom: number;
}

const OFFER_COLOURS: Record<string, string> = {
  'meet-yes': MEETING_COLOUR,
  'host-yes': HOST_COLOUR,
  'host-maybe': '#f2ae43',
};

function offerColour(properties: OfferSearchFeatureProperties) {
  if (properties.awaitingReply) return '#858585';
  if (properties.volunteering) return VOLUNTEERING_COLOUR;
  return OFFER_COLOURS[String(properties.offer)] ?? '#ccc';
}

type MapCorner = { lat: number; lng: number };

function isLongitudeVisible(longitude: number, west: number, east: number) {
  let span = east - west;
  if (span < 0) span += 360;
  if (span >= 360) return true;

  const relativeLongitude = (((longitude - west) % 360) + 360) % 360;
  return relativeLongitude <= span;
}

function isCoordinateInViewport(
  longitude: number,
  latitude: number,
  southWest: MapCorner,
  northEast: MapCorner,
) {
  return (
    latitude >= southWest.lat &&
    latitude <= northEast.lat &&
    isLongitudeVisible(longitude, southWest.lng, northEast.lng)
  );
}

const ignoreVisibleCallback = () => {};
export default function SearchMap({
  filters,
  sort,
  isUserPublic,
  location,
  locationBounds: bounds,
  onOfferClose,
  onOfferOpen,
  onVisibleOffersChange = ignoreVisibleCallback,
  onVisibleMapCountsChange = ignoreVisibleCallback,
  onOffersStatusChange = ignoreVisibleCallback,
  onDeviceLocationRequest,
  onDeviceLocation,
  onApproximateLocation,
}: SearchMapProps) {
  /**
   * Store map location in browser cache
   */
  const [persistentMapLocation, setPersistentMapLocation, hasSavedLocation] =
    usePersistentMapLocation({
      latitude: DEFAULT_LOCATION.lat,
      longitude: DEFAULT_LOCATION.lng,
      zoom: DEFAULT_LOCATION.zoom,
    });
  const hasDestination = Boolean(
    (location &&
      Number.isFinite(location.lat) &&
      Number.isFinite(location.lng)) ||
    (bounds?.northEast && bounds?.southWest),
  );
  const [approximateLocation, stopDefaultLocation] = useMapDefaultLocation(
    !hasDestination && !hasSavedLocation,
  );
  const interactionPending = useRef(false);
  const onInteraction = () => {
    interactionPending.current = true;
    stopDefaultLocation();
  };

  /**
   * Debounce setting persistent map state to avoid performance issues
   */
  const debouncedSetPersistentMapLocation = useDebouncedCallback(
    setPersistentMapLocation,
    // delay in ms
    1000,
    // The maximum time func is allowed to be delayed before it's invoked:
    { maxWait: 3000 },
  );

  const [viewport, setViewport] = useState<MapViewport>(() => ({
    latitude: persistentMapLocation.latitude ?? DEFAULT_LOCATION.lat,
    longitude: persistentMapLocation.longitude ?? DEFAULT_LOCATION.lng,
    zoom: persistentMapLocation.zoom ?? DEFAULT_LOCATION.zoom,
  }));
  // The camera the map moves to; `viewport` follows what the map shows.
  const [targetView, setTargetView] = useState(viewport);
  const boundsRef = useRef<MapBounds | null>(null);
  const mapRef = useRef<MapHandle>(null);
  const [loaded, setLoaded] = useState(false);
  const hasAppliedApproximateLocation = useRef(false);
  useEffect(() => {
    if (
      approximateLocation &&
      !hasDestination &&
      !hasSavedLocation &&
      !hasAppliedApproximateLocation.current
    ) {
      hasAppliedApproximateLocation.current = true;
      setTargetView(approximateLocation);
      setViewport(approximateLocation);
    }
  }, [approximateLocation, hasDestination, hasSavedLocation]);
  const [selectedOffer, setSelectedOffer] = useState<MapPoint | false>(false);
  const offerSelectionGeneration = useRef(0);
  const [offers, setOffers] = useState<OfferSearchFeatureCollection>({
    features: [],
    type: 'FeatureCollection',
  });
  const offersRequestRef = useRef(0);
  const [offersStatus, setOffersStatus] = useState<MapOffersStatus>('ready');
  useEffect(() => {
    onOffersStatusChange(offersStatus);
  }, [offersStatus, onOffersStatusChange]);
  const lastAreaWasEmptyRef = useRef(false);
  const { track } = useAnalytics();
  const parsedFilters: Partial<SearchFilters> = filters
    ? JSON.parse(filters)
    : {};

  /**
   * Hook on map interactions to update features
   */
  const updateOffers = () => {
    // Don't fetch if viewing the whole world
    const zoom = viewport.zoom;
    if (!isUserPublic || zoom <= MIN_ZOOM || !boundsRef.current) {
      setOffersStatus('ready');
      return;
    }

    const { northEast, southWest } = boundsRef.current;
    // Expand bounding box depending on the zoom level slightly to load more offers over the edge of the viewport
    const boundsBuffer = 10 / zoom;
    // Latitudes must be between -90 and 90
    // Longitudes must be between -180 and 180
    fetchOffers(
      {
        northEastLat: ensureValidLat(northEast.lat + boundsBuffer),
        northEastLng: ensureValidLng(northEast.lng + boundsBuffer),
        southWestLat: ensureValidLat(southWest.lat - boundsBuffer),
        southWestLng: ensureValidLng(southWest.lng - boundsBuffer),
      },
      zoom,
    );
  };

  /**
   * Refresh persistent map state when viewport changes
   */
  const onViewPortChange = (viewport: MapViewport, userInitiated = true) => {
    setViewport(viewport);

    const { latitude, longitude, zoom } = viewport;
    if (userInitiated) {
      stopDefaultLocation();
      debouncedSetPersistentMapLocation({ latitude, longitude, zoom });
    }
  };

  /**
   * Debounce getting fresh offers for new map state to avoid performance issues
   */
  const debouncedUpdateOffers = useDebouncedCallback(
    updateOffers,
    // delay in ms
    500,
    // The maximum time func is allowed to be delayed before it's invoked:
    { maxWait: 3500 },
  );

  const clearPreviouslySelectedState = () => {
    if (selectedOffer) {
      mapRef.current?.setPointState(SOURCE_OFFERS, selectedOffer.id, {
        selected: false,
      });
      setSelectedOffer(false);
    }
  };

  const setSelectedState = (offer: MapPoint) => {
    clearPreviouslySelectedState();
    mapRef.current?.setPointState(SOURCE_OFFERS, offer.id, {
      selected: true,
      viewed: true,
    });
    setSelectedOffer(offer);
  };

  const onClusterClick = (_layerId: string, cluster: MapCluster) => {
    clearPreviouslySelectedState();
    // Transition map to show offers in the cluster
    cluster.expansionZoom().then(
      zoom =>
        mapRef.current?.flyTo({
          latitude: cluster.latitude,
          longitude: cluster.longitude,
          zoom: Math.min(zoom + 1, CLUSTER_MAX_ZOOM),
        }),
      () => {},
    );
  };

  const onPointClick = (_layerId: string, point: MapPoint) => {
    clearPreviouslySelectedState();
    if (point.properties.id) {
      setSelectedState(point);
      openOfferById(String(point.properties.id));
    }
  };

  /**
   * Fetch offer data and open it in the search sidebar.
   */
  async function openOfferById(offerId: string) {
    const generation = ++offerSelectionGeneration.current;
    const offer = await getOffer(offerId);

    if (offer && generation === offerSelectionGeneration.current) {
      const contactsInCommon = offers.features.find(
        feature => feature.properties.id === offerId,
      )?.properties.contactsInCommon;
      onOfferOpen(contactsInCommon ? { ...offer, contactsInCommon } : offer);
    }
  }

  /**
   * Fetch offers inside bounding box
   */
  async function fetchOffers(
    boundingBox: Record<string, number>,
    zoom: number,
  ) {
    const requestId = ++offersRequestRef.current;
    setOffersStatus('loading');
    let data: OfferSearchFeatureCollection;
    try {
      data = await queryOffers({
        view: 'map',
        ...(sort && { sort }),
        filters,
        ...boundingBox,
      });
    } catch {
      if (requestId === offersRequestRef.current) {
        setOffersStatus({ retry: updateOffers });
      }
      return;
    }
    if (requestId !== offersRequestRef.current) return;

    setOffers(data);
    setOffersStatus('ready');
    // Count each move into an area without offers once, by zoom and
    // number of narrowing filters only, never by place.
    const isEmpty = data.features.length === 0;
    if (isEmpty && !lastAreaWasEmptyRef.current) {
      track('search_no_results', {
        zoom: Math.round(zoom),
        filters: countNarrowingFilters(parsedFilters),
      });
    }
    lastAreaWasEmptyRef.current = isEmpty;
  }

  // The search request has a small buffer so offers near the edge remain
  // available while panning. Results include only offers within the viewport.
  useEffect(() => {
    const { northEast, southWest } = boundsRef.current ?? {};
    const hasViewport =
      Boolean(northEast && southWest) && viewport.zoom > MIN_ZOOM;

    if (!hasViewport) {
      onVisibleOffersChange([]);
      onVisibleMapCountsChange({});
      return;
    }

    const visibleOffers = offers.features.filter(feature => {
      const [longitude, latitude] = feature.geometry.coordinates;
      return isCoordinateInViewport(
        longitude,
        latitude,
        southWest!,
        northEast!,
      );
    });
    onVisibleOffersChange(visibleOffers.map(feature => feature.properties));
    const offerCounts = { host: 0, meet: 0, volunteering: 0 };
    for (const { properties } of visibleOffers) {
      if (properties.type === 'host') offerCounts.host += 1;
      if (properties.type === 'meet' || properties.meeting)
        offerCounts.meet += 1;
      if (properties.volunteering) offerCounts.volunteering += 1;
    }

    onVisibleMapCountsChange(offersStatus === 'ready' ? offerCounts : {});
  }, [
    loaded,
    offers,
    offersStatus,
    onVisibleMapCountsChange,
    onVisibleOffersChange,
    viewport,
  ]);

  // Apply externally changed bounds object
  // Changed by the search sidebar
  useEffect(() => {
    if (loaded && bounds?.northEast && bounds?.southWest) {
      // Persist the fitted view like a member's own move.
      interactionPending.current = true;
      mapRef.current?.fitBounds(bounds as MapBounds, {
        padding: 40,
        animate: false,
      });
    }
  }, [bounds, loaded]);

  // Clear pins while filtering so offers from the previous search can't open.
  useEffect(() => {
    offerSelectionGeneration.current += 1;
    clearPreviouslySelectedState();
    setOffers({ features: [], type: 'FeatureCollection' });
  }, [filters]);

  useEffect(() => {
    updateOffers();
    return () => {
      offersRequestRef.current += 1;
      debouncedUpdateOffers.cancel();
    };
  }, [filters, sort, isUserPublic]);

  // Apply externally changed location object
  // Changed by the search shell when loading an offer via the URL
  useEffect(() => {
    if (
      location &&
      typeof location.lat === 'number' &&
      Number.isFinite(location.lat) &&
      typeof location.lng === 'number' &&
      Number.isFinite(location.lng)
    ) {
      if (location.clearSelection) {
        offerSelectionGeneration.current += 1;
        clearPreviouslySelectedState();
      }
      const next = {
        latitude: location.lat,
        longitude: location.lng,
        zoom: location.zoom ?? DEFAULT_LOCATION.zoom,
      };
      setTargetView(next);
      onViewPortChange(next);
    }
  }, [location]);

  const layers = useMemo(
    () => [
      {
        id: SOURCE_OFFERS,
        minZoom: MIN_ZOOM,
        clusterMaxZoom: CLUSTER_MAX_ZOOM,
        clusterMinPoints: 3,
        clusterColour: 'rgba(18, 181, 145, 0.7)',
        clusterTextColour: '#111',
        points: offers.features.map(({ geometry, properties }) => ({
          id: featureId(properties.id),
          longitude: geometry.coordinates[0],
          latitude: geometry.coordinates[1],
          colour: offerColour(properties),
          properties: { ...properties },
        })),
      },
    ],
    [offers],
  );

  return (
    <div
      className="search-map"
      data-map-zoom={viewport.zoom}
      data-map-latitude={viewport.latitude}
      data-map-longitude={viewport.longitude}
      style={{ position: 'relative' }}
      onPointerDownCapture={onInteraction}
      onClickCapture={onInteraction}
      onTouchStartCapture={onInteraction}
      onWheelCapture={onInteraction}
      onKeyDownCapture={onInteraction}
    >
      <DeviceLocationButton
        onApproximateLocation={onApproximateLocation}
        onLocation={location => onDeviceLocation?.(location)}
        onRequest={() => {
          stopDefaultLocation();
          onDeviceLocationRequest?.();
        }}
      />
      <Map
        ref={mapRef}
        view={targetView}
        style={{ width: '100%', height: '100%' }}
        layers={layers}
        onPointClick={onPointClick}
        onClusterClick={onClusterClick}
        onClick={() => {
          clearPreviouslySelectedState();
          // Close open offers when clicking on map canvas
          onOfferClose();
        }}
        onLoad={(view, mapBounds) => {
          boundsRef.current = mapBounds;
          setLoaded(true);
          updateOffers();
        }}
        onMove={(view, mapBounds) => {
          // Invalidate the old request before the move-end debounce fires.
          offersRequestRef.current += 1;
          setOffersStatus(
            isUserPublic && view.zoom > MIN_ZOOM ? 'loading' : 'ready',
          );
          boundsRef.current = mapBounds;
          onViewPortChange(view, interactionPending.current);
        }}
        onMoveEnd={() => {
          interactionPending.current = false;
          debouncedUpdateOffers();
        }}
      >
        {viewport.zoom <= MIN_ZOOM && <SearchMapNoContent />}
      </Map>
      {typeof offersStatus === 'object' && (
        <div className="tw:absolute tw:inset-x-3 tw:top-16 tw:z-10 tw:mx-auto tw:w-fit tw:max-w-[90%]">
          <MapOffersError retry={offersStatus.retry} />
        </div>
      )}
      {approximateLocation && (
        <div
          style={{
            position: 'absolute',
            top: 4,
            left: 4,
            maxWidth: '65%',
            zIndex: 1,
          }}
        >
          <MapDefaultAttribution />
        </div>
      )}
    </div>
  );
}
