import { MapNavigation, memberSearchHref } from './SearchNavigation';
import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useNavigate, useSearch } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { Button } from '@trustroots/ui/Button';

import { useAnalytics } from '@trustroots/analytics/client';
import { matchesMediaQuery } from '@/modules/core/client/hooks/use-media-query';
import type { MapDefaultLocation } from '@/modules/core/client/utils/use-map-default-location';
import { hasSearchConnections } from '@/modules/users/client/api/search-users.api';
import { getOffer } from '@/modules/offers/client/api/offers.api';
import type {
  OfferSearchFeatureProperties,
  PlaceHostResult,
  PlaceHostSort,
} from '@/modules/offers/shared/offer';
import {
  getCitySearch,
  type CitySearch,
} from '@/modules/core/client/utils/location';
import useCityHosts from '../hooks/use-city-hosts';
import type { SearchResultOffer } from './SearchSidebarResults.component';
import { get as getCircle } from '@/modules/tribes/client/api/tribes.api';
import {
  fetchLocationSuggestions,
  locatePlace,
} from '@/modules/core/client/api/location.api';
import lazyMap from '@/modules/core/client/components/lazyMap';
import type { VisibleMapCounts } from './SearchMap.component';
import type { MapOffersStatus } from './MapOffersError';
import SearchPlaceInput from '@/modules/core/client/components/SearchPlaceInput.component';
import SearchSidebar from './SearchSidebar.component';
import {
  getSearchFilters,
  readSearchFiltersParam,
  setSearchFilters,
  type SearchFilters,
} from '../utils/search-filters';

const SearchMap = lazyMap(() => import('./SearchMap.component'));

interface SearchUser {
  _id?: string;
  public?: boolean;
}

interface SearchRouteParams {
  filters?: string;
  location?: string;
  offer?: string;
  tribe?: string;
}

interface SearchMapLocation {
  lat: number;
  lng: number;
  zoom?: number;
  clearSelection?: boolean;
}

interface SearchMapBounds {
  northEast: { lat: number; lng: number };
  southWest: { lat: number; lng: number };
}

function parseLocationQuery(locationParam?: string): string {
  if (!locationParam) {
    return '';
  }

  return locationParam.replace(/_/g, ' ').replace(/\+/g, ' ');
}

export default function SearchPage({ user }: { user?: SearchUser | null }) {
  const { track } = useAnalytics();
  const routeParams: SearchRouteParams = useSearch({ strict: false });
  const navigate = useNavigate();
  const updateSearchParams = useCallback(
    (params: Partial<SearchRouteParams>, replace = true) =>
      void navigate({
        hash: true,
        replace,
        search: (search: Record<string, string>) => ({ ...search, ...params }),
        to: '/search',
      }),
    [navigate],
  );
  const isUserPublic = Boolean(user?.public);
  const [initialFilters] = useState(() => getSearchFilters(user?._id));
  const urlFilters = useMemo(
    () => readSearchFiltersParam(routeParams.filters),
    [routeParams.filters],
  );
  const legacyTribeSlug = urlFilters ? undefined : routeParams.tribe;
  const { data: legacyTribe } = useQuery({
    queryKey: ['search-legacy-tribe', legacyTribeSlug],
    queryFn: async () => {
      const tribe = await getCircle(legacyTribeSlug!);
      return tribe?._id ? { slug: legacyTribeSlug!, id: tribe._id } : null;
    },
    enabled: Boolean(legacyTribeSlug),
    retry: false,
  });
  const { data: hasConnections, isError: connectionsError } = useQuery({
    queryKey: ['search-connections', user?._id],
    queryFn: hasSearchConnections,
    enabled: Boolean(user?._id),
    retry: false,
  });
  const selectedFilters =
    urlFilters ??
    (legacyTribe
      ? { ...initialFilters, tribes: [legacyTribe.id] }
      : initialFilters);
  const filters =
    hasConnections === false && selectedFilters.relationship !== 'everyone'
      ? { ...selectedFilters, relationship: 'everyone' as const }
      : selectedFilters;
  // Keep the previous layer selection so clearing Can host only restores it.
  // The switches and the map request must agree while it is active.
  const mapFilters =
    filters.canHost && filters.types.includes('meet')
      ? { ...filters, types: ['host'] }
      : filters;
  const [bounds, setBounds] = useState<Partial<SearchMapBounds>>({});
  const [city, setCity] = useState<CitySearch>();
  const [showCityResults, setShowCityResults] = useState(false);
  const [hostSort, setHostSort] = useState<PlaceHostSort>('name');
  const [placeOfferError, setPlaceOfferError] = useState(false);
  const placeOfferRequest = useRef(0);
  const [location, setLocation] = useState<Partial<SearchMapLocation>>({});
  const placeSearchGenerationRef = useRef(0);
  const locallySelectedPlaceRef = useRef<string | undefined>(undefined);
  const locationNavigationGenerationRef = useRef(0);
  const [offer, setOffer] = useState<SearchResultOffer | null>(null);
  const locallyPreviewedOfferIdRef = React.useRef<string | null>(null);
  const [visibleOfferIds, setVisibleOfferIds] = useState<string[]>([]);
  const [visibleMapCounts, setVisibleMapCounts] = useState<VisibleMapCounts>();
  const [mapOffersStatus, setMapOffersStatus] =
    useState<MapOffersStatus>('ready');
  const visibleOfferProperties = useRef<OfferSearchFeatureProperties[]>([]);
  const [visibleOffers, setVisibleOffers] = useState<SearchResultOffer[]>([]);
  const [isLoadingVisibleOffers, setIsLoadingVisibleOffers] = useState(false);
  const offerCache = useRef(new Map<string, SearchResultOffer>());
  const offerRequests = useRef(
    new Map<string, Promise<SearchResultOffer | null>>(),
  );
  const [isLoadingOffer, setIsLoadingOffer] = useState(false);
  const [sidebarTab, setSidebarTab] = useState<'filters' | 'results'>(
    'filters',
  );
  const [isSidebarOpen, setIsSidebarOpen] = useState(
    Boolean(routeParams.offer) ||
      (isUserPublic && matchesMediaQuery('(min-width: 768px)')),
  );
  const [isPlaceSearchVisible, setIsPlaceSearchVisible] = useState(false);
  const selectedQueryRef = useRef<string | undefined>(undefined);
  const [searchQuery, setSearchQuery] = useState(
    parseLocationQuery(routeParams.location),
  );
  const onlineInPast6Months = filters.seen?.months === 6;

  const cityFilters = JSON.stringify({
    tribes: filters.tribes,
    languages: filters.languages,
    seen: filters.seen,
    volunteering:
      filters.volunteering === true && !filters.types.includes('host'),
    relationship: filters.relationship,
    multipleGuests: filters.multipleGuests,
  });
  const cityHosts = useCityHosts({
    viewer: user?._id,
    bounds: city?.bounds,
    filters: cityFilters,
    sort: hostSort,
    canHost: filters.canHost === true,
    gender: filters.gender ?? '',
    enabled:
      isUserPublic &&
      isSidebarOpen &&
      sidebarTab === 'results' &&
      showCityResults,
  });

  const requestDeviceLocation = useCallback(() => {
    placeSearchGenerationRef.current += 1;
  }, []);

  const clearSelection = useCallback(
    ({ clearOfferParam = true }: { clearOfferParam?: boolean } = {}) => {
      placeOfferRequest.current += 1;
      setPlaceOfferError(false);
      locallyPreviewedOfferIdRef.current = null;
      setOffer(null);
      setIsLoadingOffer(false);
      if (clearOfferParam) {
        updateSearchParams({ offer: undefined });
      }
    },
    [updateSearchParams],
  );

  const handleDeviceLocation = useCallback(
    ({ lat, lng, zoom = 13 }: { lat: number; lng: number; zoom?: number }) => {
      locationNavigationGenerationRef.current += 1;
      clearSelection({ clearOfferParam: false });
      setBounds({});
      setLocation({ lat, lng, zoom, clearSelection: true });
      setSearchQuery('');
      setCity(undefined);
      setShowCityResults(false);
      setIsPlaceSearchVisible(false);
      updateSearchParams({ location: undefined, offer: undefined });
    },
    [clearSelection, updateSearchParams],
  );

  const handleApproximateLocation = useCallback(
    ({ latitude, longitude, zoom }: MapDefaultLocation) => {
      handleDeviceLocation({ lat: latitude, lng: longitude, zoom });
    },
    [handleDeviceLocation],
  );

  const updateFilters = useCallback(
    (partialFilters: Partial<SearchFilters>, { replace = false } = {}) => {
      const nextFilters = setSearchFilters(user?._id, partialFilters, filters);
      visibleOfferProperties.current = [];
      clearSelection({ clearOfferParam: false });
      updateSearchParams(
        {
          filters: JSON.stringify(nextFilters),
          offer: undefined,
          ...(partialFilters.tribes ? { tribe: undefined } : {}),
        },
        replace,
      );
    },
    [clearSelection, filters, updateSearchParams, user?._id],
  );

  const openSidebar = useCallback((tab?: 'filters' | 'results') => {
    setIsSidebarOpen(true);

    if (tab) {
      setSidebarTab(tab);
    }
  }, []);

  const updateVisibleOfferIds = useCallback(
    (properties: OfferSearchFeatureProperties[]) => {
      visibleOfferProperties.current = properties;
      const offerIds = properties.map(({ id }) => id);
      setVisibleOfferIds(previous =>
        previous.length === offerIds.length &&
        previous.every((id, index) => id === offerIds[index])
          ? previous
          : offerIds,
      );
    },
    [],
  );

  const closeSidebar = useCallback(() => {
    setIsSidebarOpen(false);
    clearSelection();
  }, [clearSelection]);

  const toggleSidebar = useCallback(
    (tab?: 'filters' | 'results') => {
      if (isSidebarOpen) {
        closeSidebar();
      } else {
        openSidebar(tab);
      }
    },
    [closeSidebar, isSidebarOpen, openSidebar],
  );

  const previewOffer = useCallback(
    (nextOffer: SearchResultOffer, reCenterMap = false) => {
      if (!nextOffer?.location) {
        return;
      }

      placeOfferRequest.current += 1;
      setPlaceOfferError(false);
      locallyPreviewedOfferIdRef.current = reCenterMap
        ? null
        : nextOffer._id || null;
      setOffer(nextOffer);
      setIsLoadingOffer(false);
      updateSearchParams({ offer: nextOffer._id });
      openSidebar('results');

      if (reCenterMap) {
        setBounds({});
        setLocation({
          lat: nextOffer.location[0],
          lng: nextOffer.location[1],
          zoom: 13,
        });
      }

      track('search_offer_previewed');
    },
    [openSidebar, track, updateSearchParams],
  );

  async function previewCityHost(host: PlaceHostResult) {
    const request = ++placeOfferRequest.current;
    setPlaceOfferError(false);
    setIsLoadingOffer(true);

    try {
      const loaded = await getOffer(host._id);
      if (placeOfferRequest.current === request) {
        previewOffer({ ...loaded, contactsInCommon: host.contactsInCommon });
      }
    } catch {
      if (placeOfferRequest.current === request) {
        setIsLoadingOffer(false);
        setPlaceOfferError(true);
      }
    }
  }

  const closeOffer = useCallback(() => {
    clearSelection();
  }, [clearSelection]);

  useEffect(() => {
    if (
      !isSidebarOpen ||
      sidebarTab !== 'results' ||
      showCityResults ||
      offer
    ) {
      return undefined;
    }

    let isMounted = true;

    async function loadVisibleOffers() {
      const cachedOffers = visibleOfferIds
        .map(id => offerCache.current.get(id))
        .filter((item): item is SearchResultOffer => Boolean(item));
      setVisibleOffers(cachedOffers);

      const missingIds = visibleOfferIds.filter(
        id => !offerCache.current.has(id),
      );
      setIsLoadingVisibleOffers(missingIds.length > 0);
      const loadedOffers: (SearchResultOffer | null)[] = [];
      for (let index = 0; index < missingIds.length; index += 8) {
        if (!isMounted) return;
        const batch = missingIds.slice(index, index + 8);
        loadedOffers.push(
          ...(await Promise.all(
            batch.map(id => {
              let request = offerRequests.current.get(id);
              if (!request) {
                request = getOffer(id)
                  .then(loaded => {
                    if (!loaded) return null;
                    const result = loaded as unknown as SearchResultOffer;
                    const offer = { ...result, _id: id };
                    offerCache.current.delete(id);
                    offerCache.current.set(id, offer);
                    while (offerCache.current.size > 250) {
                      const oldestId = offerCache.current.keys().next()
                        .value as string;
                      offerCache.current.delete(oldestId);
                    }
                    return offer;
                  })
                  .catch(() => null)
                  .finally(() => offerRequests.current.delete(id));
                offerRequests.current.set(id, request);
              }
              return request;
            }),
          )),
        );
      }

      if (!isMounted) return;

      const completedOffers = loadedOffers.filter(
        (item): item is SearchResultOffer => Boolean(item),
      );
      const loadedById = new Map<string, SearchResultOffer>(
        [...cachedOffers, ...completedOffers].map(item => [item._id!, item]),
      );
      setVisibleOffers(
        visibleOfferIds
          .map(id => loadedById.get(id))
          .filter((item): item is SearchResultOffer => Boolean(item)),
      );
      setIsLoadingVisibleOffers(false);
    }

    loadVisibleOffers();

    return () => {
      isMounted = false;
    };
  }, [isSidebarOpen, offer, showCityResults, sidebarTab, visibleOfferIds]);

  const onPlaceSearch = useCallback(
    (
      data: SearchMapLocation | SearchMapBounds,
      type: 'center' | 'bounds',
      nextCity?: CitySearch,
      preserveOffer = false,
    ) => {
      placeSearchGenerationRef.current += 1;
      setIsPlaceSearchVisible(false);
      setCity(nextCity);
      setShowCityResults(Boolean(nextCity));

      if (nextCity) {
        if (!preserveOffer) {
          locationNavigationGenerationRef.current += 1;
          clearSelection({ clearOfferParam: false });
          setLocation({});
          setBounds(nextCity.bounds);
        }
        openSidebar('results');
        return;
      }

      /* istanbul ignore else -- callers only emit centre or bounds results. */
      if (data && type === 'center') {
        setBounds({});
        setLocation(data as SearchMapLocation);
      } else if (data && type === 'bounds') {
        setLocation({});
        setBounds(data as SearchMapBounds);
      }
    },
    [clearSelection, openSidebar],
  );

  const updatePlaceQuery = useCallback(
    (location?: string) => {
      placeSearchGenerationRef.current += 1;
      if (!location) {
        updateSearchParams({ location: undefined }, false);
        return;
      }

      locationNavigationGenerationRef.current += 1;
      locallySelectedPlaceRef.current = location;
      clearSelection({ clearOfferParam: false });
      const hasPendingLegacyTribe =
        routeParams.tribe &&
        !urlFilters &&
        legacyTribe?.slug !== routeParams.tribe;
      updateSearchParams(
        {
          location,
          offer: undefined,
          ...(hasPendingLegacyTribe
            ? {}
            : { filters: JSON.stringify(filters) }),
        },
        false,
      );
    },
    [
      clearSelection,
      filters,
      legacyTribe,
      routeParams.tribe,
      updateSearchParams,
      urlFilters,
    ],
  );

  useEffect(() => {
    const locallySelected = locallySelectedPlaceRef.current;
    locallySelectedPlaceRef.current = undefined;
    if (routeParams.location && locallySelected === routeParams.location)
      return;

    const placeQuery = parseLocationQuery(routeParams.location);
    setSearchQuery(placeQuery);
    if (!placeQuery) {
      setCity(undefined);
      setShowCityResults(false);
      // Device location can also remove the URL parameter and supplies its own camera position.
      setBounds({});
      return;
    }

    const requestGeneration = placeSearchGenerationRef.current;
    let isMounted = true;
    async function restorePlace() {
      const [suggestion] = await fetchLocationSuggestions(placeQuery);
      if (
        isMounted &&
        requestGeneration === placeSearchGenerationRef.current &&
        suggestion
      ) {
        const located = locatePlace(suggestion);
        if (located) {
          const linkedCity = getCitySearch(suggestion);
          // An offer deep link takes priority over the place's viewport.
          if (linkedCity || !routeParams.offer) {
            onPlaceSearch(
              located.data,
              located.type,
              linkedCity,
              Boolean(routeParams.offer),
            );
          }
          setSearchQuery(suggestion.trTitle);
        }
      }
    }
    void restorePlace();

    return () => {
      isMounted = false;
    };
  }, [routeParams.location]);

  useEffect(() => {
    // A pin click already supplies the offer and must preserve the viewport.
    if (
      routeParams.offer &&
      (routeParams.offer === offer?._id ||
        routeParams.offer === locallyPreviewedOfferIdRef.current)
    ) {
      return;
    }
    let isMounted = true;
    const locationNavigationGeneration =
      locationNavigationGenerationRef.current;
    clearSelection({ clearOfferParam: false });

    async function loadOfferFromUrl() {
      if (routeParams.offer && routeParams.offer.length === 24) {
        setIsLoadingOffer(true);
        openSidebar('results');

        try {
          const loadedOffer = await getOffer(routeParams.offer);

          if (
            isMounted &&
            locationNavigationGeneration ===
              locationNavigationGenerationRef.current
          ) {
            // Search results include the profile fields used by the sidebar.
            previewOffer(loadedOffer as unknown as SearchResultOffer, true);
          }
        } catch {
          if (
            isMounted &&
            locationNavigationGeneration ===
              locationNavigationGenerationRef.current
          ) {
            clearSelection({ clearOfferParam: false });
            track('search_offer_not_found');
          }
        }
      }
    }

    loadOfferFromUrl();

    return () => {
      isMounted = false;
    };
  }, [routeParams.offer]);

  const toggleRecentActivity = () =>
    updateFilters({ seen: { months: onlineInPast6Months ? 24 : 6 } });

  const toolbarAction =
    'tw:inline-flex! tw:min-w-0 tw:items-center tw:justify-center tw:gap-1.5 tw:rounded-none! tw:border-0! tw:px-1! tw:py-0! tw:font-medium tw:text-[#087562]! tw:hover:bg-[#effaf6]! tw:focus-visible:ring-inset tw:max-[380px]:text-[13px]! tw:[&_i::before]:m-0';
  const closePlaceSearch = () => setIsPlaceSearchVisible(false);

  return (
    <section className={`search${isSidebarOpen ? ' is-sidebar-open' : ''}`}>
      <div className="tw:block tw:sm:hidden panel panel-default search-map-meta">
        <div
          aria-label="Search settings"
          role="group"
          className="tw:grid tw:h-full tw:grid-cols-3 tw:items-stretch tw:bg-white tw:divide-x tw:divide-[#e2ece9]"
        >
          <Button
            className={toolbarAction}
            onClick={() => {
              setIsPlaceSearchVisible(true);
              closeSidebar();
              window.setTimeout(() => {
                document.getElementById('search-query')?.focus();
              }, 0);
            }}
            type="button"
          >
            <i className="icon-search" aria-hidden="true" />
            Search places
          </Button>
          <Button
            className={toolbarAction}
            onClick={() => openSidebar('filters')}
            type="button"
          >
            <i className="icon-sliders" aria-hidden="true" />
            Filters
          </Button>
          {city ? (
            <Button
              className={toolbarAction}
              onClick={() => {
                setShowCityResults(true);
                openSidebar('results');
              }}
              type="button"
            >
              <i className="icon-home" aria-hidden="true" /> Hosts
            </Button>
          ) : (
            <Button
              className={toolbarAction}
              render={<a href={memberSearchHref()} />}
            >
              <i className="icon-users" aria-hidden="true" /> Members
            </Button>
          )}
        </div>
      </div>

      {isPlaceSearchVisible && (
        <div className="tw:block tw:sm:hidden panel panel-default search-map-place">
          <MapNavigation onBack={closePlaceSearch} />
          <SearchPlaceInput
            onClose={closePlaceSearch}
            onPlaceQueryChange={updatePlaceQuery}
            onPlaceSearch={onPlaceSearch}
            selectedQueryRef={selectedQueryRef}
            searchQuery={searchQuery}
            setSearchQuery={setSearchQuery}
          />
        </div>
      )}

      {isUserPublic && (
        <div className="search-sidebar-toggle tw:max-sm:hidden">
          <Button
            aria-label={
              isSidebarOpen ? 'Hide search filters' : 'Open search filters'
            }
            variant="link"
            onClick={() => toggleSidebar()}
            title={isSidebarOpen ? 'Collapse side panel' : 'Open side panel'}
            type="button"
          >
            <i
              className={`tw:max-sm:hidden ${
                isSidebarOpen ? 'icon-left' : 'icon-right'
              }`}
            ></i>
          </Button>
        </div>
      )}

      {isUserPublic && isSidebarOpen && (
        <aside
          className={`tw:max-sm:pt-0! search-sidebar-container${
            offer || isLoadingOffer ? ' is-offer-open' : ''
          }`}
        >
          <SearchSidebar
            activeTab={sidebarTab}
            cityResults={{
              city,
              active: showCityResults,
              onViewChange: setShowCityResults,
              sort: hostSort,
              onSortChange: setHostSort,
              canHost: filters.canHost === true,
              gender: filters.gender ?? '',
              onGenderChange: gender =>
                updateFilters(
                  { gender: gender || undefined },
                  { replace: true },
                ),
              onCanHostChange: canHost =>
                updateFilters(
                  { canHost: canHost || undefined },
                  { replace: true },
                ),
              onlyRecent: onlineInPast6Months,
              onToggleRecent: toggleRecentActivity,
              query: cityHosts,
              onSelectHost: previewCityHost,
              offerError: placeOfferError,
            }}
            showRelationshipFilter={hasConnections ?? connectionsError}
            filters={mapFilters}
            isLoadingOffer={isLoadingOffer}
            offer={offer}
            offers={visibleOffers}
            onOfferSelect={selectedOffer => {
              const properties = visibleOfferProperties.current.find(
                ({ id }) => id === selectedOffer._id,
              );
              previewOffer({
                ...selectedOffer,
                contactsInCommon: properties?.contactsInCommon,
              });
            }}
            onBackToOffers={closeOffer}
            isLoadingOffers={isLoadingVisibleOffers}
            mapOffersStatus={mapOffersStatus}
            onCloseSidebar={() => toggleSidebar()}
            onFiltersChange={updateFilters}
            onOnlineInPast6MonthsChange={toggleRecentActivity}
            onPlaceQueryChange={updatePlaceQuery}
            onPlaceSearch={onPlaceSearch}
            onTabSelect={setSidebarTab}
            onlineInPast6Months={onlineInPast6Months}
            selectedQueryRef={selectedQueryRef}
            searchQuery={searchQuery}
            setSearchQuery={setSearchQuery}
            visibleMapCounts={visibleMapCounts}
          />
        </aside>
      )}

      <div className="search-map-container">
        {!isUserPublic && (
          <div
            aria-labelledby="activate-profile-message"
            className="search-message search-message-solid"
            role="alertdialog"
          >
            <div role="document">
              <h4 id="activate-profile-message">
                Sorry, you need to first activate your profile before you can
                browse others.
              </h4>
              <p className="lead">
                If you did not receive the confirmation message, check your spam
                folder or resend it via{' '}
                <a href="/profile/edit/account">email settings</a>.
              </p>
            </div>
          </div>
        )}

        <SearchMap
          filters={JSON.stringify(mapFilters)}
          sort={hostSort}
          isUserPublic={isUserPublic}
          location={location}
          locationBounds={bounds}
          onApproximateLocation={handleApproximateLocation}
          onDeviceLocation={handleDeviceLocation}
          onDeviceLocationRequest={requestDeviceLocation}
          onOfferClose={closeOffer}
          onOfferOpen={previewOffer}
          onVisibleMapCountsChange={setVisibleMapCounts}
          onOffersStatusChange={setMapOffersStatus}
          onVisibleOffersChange={updateVisibleOfferIds}
        />
      </div>
    </section>
  );
}
