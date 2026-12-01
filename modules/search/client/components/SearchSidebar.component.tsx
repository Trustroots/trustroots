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
  | 'communityNote'
  | 'communityNoteThreads'
  | 'isLoadingOffer'
  | 'isLoadingOffers'
  | 'offer'
  | 'offers'
  | 'onBackToOffers'
  | 'onCloseSidebar'
  | 'onCommunityNoteSelect'
  | 'onOfferSelect'
>;

interface SearchSidebarProps extends SearchSidebarResultsPassthrough {
  activeTab: 'filters' | 'results';
  communityNotesEnabled: boolean;
  filters: SearchFilters;
  onCommunityNotesToggle: () => void;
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
  communityNotesEnabled,
  filters,
  onCommunityNotesToggle,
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
  const backToResults =
    resultsProps.offer ||
    resultsProps.isLoadingOffer ||
    resultsProps.communityNote
      ? resultsProps.onBackToOffers
      : undefined;

  return (
    <>
      <div className="search-sidebar-section">
        <Button
          className="tw:block tw:w-full"
          render={<a href="/search/members" />}
        >
          <i className="icon-users" aria-hidden="true" /> Find members by name
          or location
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
            communityNotesEnabled={communityNotesEnabled}
            filters={filters}
            onCloseSidebar={resultsProps.onCloseSidebar}
            onCommunityNotesToggle={onCommunityNotesToggle}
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
