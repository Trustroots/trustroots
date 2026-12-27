import { MapNavigation } from './SearchNavigation';
import React, { useId } from 'react';
import { Button } from '@trustroots/ui/Button';
import { ToggleGroup, ToggleGroupItem } from '@trustroots/ui/ToggleGroup';
import { useTranslation } from 'react-i18next';
import type { OfferSearchRelationship } from '@/modules/offers/shared/offer';
import { useAnalytics, type SearchFilter } from '@trustroots/analytics/client';

import SearchFilterLanguage from './SearchFilterLanguage.component';
import SearchCirclesToggle from './SearchCirclesToggle.component';
import SearchFilterSwitch from './SearchFilterSwitch.component';
import SearchTypesToggle from './SearchTypesToggle.component';
import type { VisibleMapCounts } from './SearchMap.component';
import { VOLUNTEERING_COLOUR } from './constants';
import type { SearchFilters } from '../utils/search-filters';

interface SearchSidebarFiltersProps {
  showRelationshipFilter?: boolean;
  filters: SearchFilters;
  onCloseSidebar: () => void;
  onFiltersChange: (filters: Partial<SearchFilters>) => void;
  onlineInPast6Months: boolean;
  onOnlineInPast6MonthsChange: () => void;
  visibleMapCounts?: VisibleMapCounts;
}

export default function SearchSidebarFilters({
  showRelationshipFilter,
  filters,
  onCloseSidebar,
  onFiltersChange,
  onlineInPast6Months,
  onOnlineInPast6MonthsChange,
  visibleMapCounts,
}: SearchSidebarFiltersProps) {
  const { track } = useAnalytics();
  const { t } = useTranslation('search');
  const relationshipId = useId();
  const extendedRelationship = filters.relationship === 'extended';
  const volunteering = filters.volunteering === true;

  function changeFilters(
    filter: SearchFilter,
    changes: Partial<SearchFilters>,
  ) {
    track('search_filter_changed', { filter });
    onFiltersChange(changes);
  }

  return (
    <section className="search-sidebar-section search-sidebar-filters tw:max-sm:mt-0!">
      <div className="tw:-mx-2.5 tw:mb-4 tw:sticky tw:top-0 tw:z-10 tw:sm:hidden">
        <MapNavigation onBack={onCloseSidebar} />
      </div>
      <div aria-label="Map content" role="group">
        <h4>Map content</h4>
        {filters.canHost && (
          <div className="tw:mb-3 tw:flex tw:items-center tw:justify-between">
            <span>Can host only</span>
            <Button
              aria-label="Clear Can host only"
              type="button"
              size="sm"
              variant="soft"
              intent="primary"
              onClick={() => onFiltersChange({ canHost: undefined })}
            >
              Clear
            </Button>
          </div>
        )}
        <SearchTypesToggle
          counts={visibleMapCounts}
          onChange={types => changeFilters('types', { types })}
          types={filters.types}
          volunteering={volunteering}
        />
        <div className="form-group">
          <SearchFilterSwitch
            checked={volunteering}
            count={volunteering ? visibleMapCounts?.volunteering : undefined}
            disabled={volunteering && filters.types.length === 0}
            markerColour={VOLUNTEERING_COLOUR}
            onChange={checked =>
              changeFilters('volunteering', { volunteering: checked })
            }
          >
            Offers volunteering
          </SearchFilterSwitch>
        </div>
      </div>

      <hr className="hr-gray hr-tight" />

      {showRelationshipFilter && (
        <>
          <div>
            <h4 id={relationshipId}>{t('Show offers from')}</h4>
            <ToggleGroup
              name={relationshipId}
              value={filters.relationship}
              onValueChange={(relationship: OfferSearchRelationship) =>
                changeFilters(
                  relationship === 'extended' ||
                    (relationship === 'everyone' && extendedRelationship)
                    ? 'contacts_of_contacts_only'
                    : 'connections_only',
                  { relationship },
                )
              }
              aria-labelledby={relationshipId}
              aria-describedby={
                extendedRelationship ? `${relationshipId}-hint` : undefined
              }
              size="compact"
            >
              <ToggleGroupItem value="everyone">
                {t('Everyone')}
              </ToggleGroupItem>
              <ToggleGroupItem value="extended">
                {t('Connections +')}
              </ToggleGroupItem>
              <ToggleGroupItem value="connections">
                {t('Connections')}
              </ToggleGroupItem>
            </ToggleGroup>
            {extendedRelationship && (
              <p
                id={`${relationshipId}-hint`}
                className="tw:mt-2 tw:mb-0 tw:text-sm"
              >
                {t(
                  'Includes your connections and people you share a contact with.',
                )}
              </p>
            )}
          </div>

          <hr className="hr-gray hr-tight" />
        </>
      )}
      <div aria-label="Filter by circles" role="group">
        <div className="tw:grid-row">
          <div className="tw:grid-col-6">
            <h4>Circles</h4>
          </div>
          <div className="tw:grid-col-6 text-right">
            <Button
              className="search-sidebar-filters-clear"
              disabled={!filters.tribes.length}
              onClick={() => onFiltersChange({ tribes: [] })}
              type="button"
            >
              Clear circles
            </Button>
          </div>
        </div>

        <SearchCirclesToggle
          onChange={tribes => changeFilters('circles', { tribes })}
          onMyCirclesChange={tribes => changeFilters('my_circles', { tribes })}
          selectedTribeIds={filters.tribes}
        />
      </div>

      <hr className="hr-gray hr-tight" />

      <div className="form-group">
        <SearchFilterSwitch
          checked={onlineInPast6Months}
          onChange={() => {
            track('search_filter_changed', { filter: 'online_recently' });
            onOnlineInPast6MonthsChange();
          }}
        >
          Online in the past 6 months
        </SearchFilterSwitch>
      </div>

      <hr className="hr-gray hr-tight" />

      <div className="form-group">
        <SearchFilterSwitch
          checked={filters.multipleGuests === true}
          onChange={multipleGuests =>
            changeFilters('multiple_guests', { multipleGuests })
          }
        >
          {t('Hosts who can accommodate 2+ guests')}
        </SearchFilterSwitch>
      </div>

      <hr className="hr-gray hr-tight" />

      <SearchFilterLanguage
        onChangeLanguages={languages =>
          changeFilters('languages', { languages })
        }
        preSelectedLanguages={filters.languages}
      />
    </section>
  );
}
