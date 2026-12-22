import {
  memberSearchHref,
  MINIMUM_QUERY_LENGTH,
  MAXIMUM_QUERY_LENGTH,
} from './SearchNavigation';
import React from 'react';
import { Button } from '@trustroots/ui/Button';
import { Tab, Tabs, TabsList, TabsPanel } from '@trustroots/ui/Tabs';

import SearchPlaceInput from '@/modules/core/client/components/SearchPlaceInput.component';
import SearchSidebarFilters from './SearchSidebarFilters.component';
import SearchSidebarResults from './SearchSidebarResults.component';
import type { VisibleMapCounts } from './SearchMap.component';
import type { SearchFilters } from '../utils/search-filters';

type SearchSidebarResultsPassthrough = Pick<
  React.ComponentProps<typeof SearchSidebarResults>,
  | 'cityResults'
  | 'isLoadingOffer'
  | 'isLoadingOffers'
  | 'mapOffersStatus'
  | 'offer'
  | 'offers'
  | 'onBackToOffers'
  | 'onCloseSidebar'
  | 'onOfferSelect'
>;

interface SearchSidebarProps extends SearchSidebarResultsPassthrough {
  activeTab: 'filters' | 'results';
  showRelationshipFilter?: boolean;
  filters: SearchFilters;
  onFiltersChange: (filters: Partial<SearchFilters>) => void;
  onPlaceQueryChange?: (location?: string) => void;
  onPlaceSearch: (
    data:
      | import('@/modules/core/client/utils/location').MapBounds
      | import('@/modules/core/client/utils/location').MapPoint,
    type: 'center' | 'bounds',
    city?: import('@/modules/core/client/utils/location').CitySearch,
  ) => void;
  onTabSelect: (tab: 'filters' | 'results') => void;
  onlineInPast6Months: boolean;
  onOnlineInPast6MonthsChange: () => void;
  selectedQueryRef?: React.RefObject<string | undefined>;
  searchQuery: string;
  setSearchQuery: (query: string) => void;
  visibleMapCounts?: VisibleMapCounts;
}

export default function SearchSidebar({
  activeTab,
  showRelationshipFilter,
  filters,
  onFiltersChange,
  onPlaceQueryChange,
  onPlaceSearch,
  onTabSelect,
  onlineInPast6Months,
  onOnlineInPast6MonthsChange,
  selectedQueryRef,
  searchQuery,
  setSearchQuery,
  visibleMapCounts,
  ...resultsProps
}: SearchSidebarProps) {
  const place = searchQuery.trim();
  const memberQuery =
    place.length >= MINIMUM_QUERY_LENGTH && place.length <= MAXIMUM_QUERY_LENGTH
      ? place
      : undefined;
  const backToResults =
    resultsProps.offer || resultsProps.isLoadingOffer
      ? resultsProps.onBackToOffers
      : undefined;

  return (
    <>
      <div className="search-sidebar-section tw:max-sm:hidden">
        <Button
          className="tw:flex tw:w-full tw:items-center tw:justify-center tw:gap-1.5"
          render={<a href={memberSearchHref(memberQuery)} />}
        >
          <i className="icon-users" aria-hidden="true" />
          <span className="tw:truncate">
            {memberQuery
              ? `Find members matching “${memberQuery}”`
              : 'Find members by name or location'}
          </span>
        </Button>
      </div>
      <div className="search-sidebar-section tw:max-sm:hidden">
        <SearchPlaceInput
          onPlaceQueryChange={onPlaceQueryChange}
          onPlaceSearch={onPlaceSearch}
          selectedQueryRef={selectedQueryRef}
          searchQuery={searchQuery}
          setSearchQuery={setSearchQuery}
        />
      </div>

      <Tabs
        value={activeTab}
        onValueChange={tab => {
          if (tab === 'results') backToResults?.();
          onTabSelect(tab);
        }}
      >
        <TabsList variant="tabs" justified className="search-sidebar-tabs">
          <Tab value="filters">
            <span>
              <i className="icon-sliders"></i> Filters
            </span>
          </Tab>
          <Tab
            value="results"
            onClick={activeTab === 'results' ? backToResults : undefined}
          >
            Results
          </Tab>
        </TabsList>
        <TabsPanel
          aria-label={`Search filters${
            activeTab === 'filters' ? ' (active now)' : ''
          }`}
          value="filters"
        >
          <SearchSidebarFilters
            filters={filters}
            showRelationshipFilter={showRelationshipFilter}
            onCloseSidebar={resultsProps.onCloseSidebar}
            onFiltersChange={onFiltersChange}
            onlineInPast6Months={onlineInPast6Months}
            onOnlineInPast6MonthsChange={onOnlineInPast6MonthsChange}
            visibleMapCounts={visibleMapCounts}
          />
        </TabsPanel>
        <TabsPanel
          aria-label={`Selected search results${
            activeTab === 'results' ? ' (active now)' : ''
          }`}
          value="results"
        >
          <SearchSidebarResults {...resultsProps} />
        </TabsPanel>
      </Tabs>
    </>
  );
}
