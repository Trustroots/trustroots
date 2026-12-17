import { Input } from '@trustroots/ui/Input';
import React, { useEffect, useRef, useState } from 'react';
import { Button } from '@trustroots/ui/Button';
import { useAnalytics } from '@trustroots/analytics/client';
import useDebouncedCallback from '../hooks/use-debounced-callback';

import {
  fetchLocationSuggestions,
  locatePlace,
  type LocationSuggestion,
} from '../api/location.api';
import {
  getCitySearch,
  type CitySearch,
  type MapBounds,
  type MapPoint,
} from '../utils/location';

interface SearchPlaceInputProps {
  id?: string;
  onClose?: () => void;
  onPlaceQueryChange?: (location?: string) => void;
  onPlaceSearch: (
    data: MapBounds | MapPoint,
    type: 'bounds' | 'center',
    city?: CitySearch,
  ) => void;
  selectedQueryRef?: React.RefObject<string | undefined>;
  searchQuery: string;
  setSearchQuery: (query: string) => void;
}

export default function SearchPlaceInput({
  id = 'search-query',
  onClose,
  onPlaceQueryChange,
  onPlaceSearch,
  selectedQueryRef: sharedSelectedQueryRef,
  searchQuery,
  setSearchQuery,
}: SearchPlaceInputProps) {
  const closeEmptySearch = !searchQuery && onClose;
  const { track } = useAnalytics();
  const [suggestions, setSuggestions] = useState<LocationSuggestion[]>([]);
  const [locationNotFound, setLocationNotFound] = useState<string | false>(
    false,
  );
  const [isOpen, setIsOpen] = useState(false);
  const skipSuggestionsRef = useRef(false);
  const localSelectedQueryRef = useRef<string | undefined>(undefined);
  const selectedQueryRef = sharedSelectedQueryRef ?? localSelectedQueryRef;
  const suggestionRequestRef = useRef(0);
  const containerRef = useRef<HTMLDivElement>(null);

  const loadSuggestions = useDebouncedCallback(async (query: string) => {
    if (!query || query.length < 3) {
      setSuggestions([]);
      setIsOpen(false);
      return;
    }

    const requestId = ++suggestionRequestRef.current;
    const results = await fetchLocationSuggestions(query, {
      includeLocalName: !skipSuggestionsRef.current,
    });
    if (requestId !== suggestionRequestRef.current) {
      return;
    }

    if (skipSuggestionsRef.current) {
      skipSuggestionsRef.current = false;

      if (results.length) {
        handleSelect(results[0], 'query');
      } else {
        setLocationNotFound(query);
      }

      setSuggestions([]);
      setIsOpen(false);
      return;
    }

    setSuggestions(results);
    setIsOpen(results.length > 0);
    setLocationNotFound(false);
  }, 300);

  useEffect(() => {
    // A parent can clear the query after a map location request. Ignore any
    // suggestions that were already in flight for the previous query.
    suggestionRequestRef.current += 1;
    if (searchQuery !== selectedQueryRef.current) {
      selectedQueryRef.current = undefined;
      loadSuggestions(searchQuery);
    }
  }, [loadSuggestions, searchQuery, selectedQueryRef]);

  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (
        containerRef.current &&
        !containerRef.current.contains(event.target as Node | null)
      ) {
        setIsOpen(false);
      }
    }

    document.addEventListener('mousedown', handleClickOutside);

    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  function handleSelect(
    feature: LocationSuggestion,
    source: 'suggestion' | 'query',
  ) {
    loadSuggestions.cancel();
    suggestionRequestRef.current += 1;
    skipSuggestionsRef.current = false;
    const located = locatePlace(feature);

    if (located) {
      track('search_place_selected', { source });
      const city = getCitySearch(feature);
      if (city) onPlaceSearch(located.data, located.type, city);
      else onPlaceSearch(located.data, located.type);
      onPlaceQueryChange?.(feature.trTitle);
    }

    /* istanbul ignore next -- search suggestions always include display titles. */
    selectedQueryRef.current = feature.trTitle || '';
    setSearchQuery(selectedQueryRef.current);
    setSuggestions([]);
    setIsOpen(false);
    setLocationNotFound(false);
  }

  return (
    <div
      className={`form-group search-form-group search-place${
        locationNotFound ? ' has-warning' : ''
      }`}
      ref={containerRef}
    >
      <div data-slot="input-group" className="tw:input-group input-location">
        <label className="sr-only" htmlFor={id}>
          Search places
        </label>
        <Input
          fieldSize="lg"
          id={id}
          onChange={({ target: { value } }) => {
            suggestionRequestRef.current += 1;
            selectedQueryRef.current = undefined;
            skipSuggestionsRef.current = false;
            setLocationNotFound(false);
            setSearchQuery(value);
          }}
          onFocus={() => {
            if (suggestions.length) {
              setIsOpen(true);
            }
          }}
          onKeyDown={event => {
            if (event.key === 'Enter') {
              suggestionRequestRef.current += 1;
              skipSuggestionsRef.current = true;
              event.preventDefault();
              loadSuggestions(searchQuery);
            }
          }}
          placeholder="Search Places"
          tabIndex={0}
          type="text"
          value={searchQuery}
        />
        <span className="input-group-btn">
          <Button
            aria-label={
              closeEmptySearch ? 'Close place search' : 'Clear location search'
            }
            size="lg"
            disabled={!searchQuery && !onClose}
            onClick={() => {
              if (closeEmptySearch) {
                closeEmptySearch();
                return;
              }
              suggestionRequestRef.current += 1;
              skipSuggestionsRef.current = false;
              setSearchQuery('');
              onPlaceQueryChange?.();
              setSuggestions([]);
              setIsOpen(false);
              setLocationNotFound(false);
            }}
            title={closeEmptySearch ? 'Close place search' : 'Clear search'}
            type="button"
          >
            <i className="icon-close"></i>
          </Button>
        </span>
      </div>
      {isOpen && suggestions.length > 0 && (
        <ul
          className="dropdown-menu"
          aria-label="Place suggestions"
          style={{ display: 'block' }}
        >
          {suggestions.map(feature => (
            <li key={feature.id}>
              <button
                className="dropdown-item"
                type="button"
                onClick={() => {
                  handleSelect(feature, 'suggestion');
                }}
              >
                {feature.suggestionLabel ?? feature.trTitle}
              </button>
            </li>
          ))}
        </ul>
      )}
      {locationNotFound && (
        <p className="help-block">
          We could not find <em>{locationNotFound}</em>
          <br />
          <small>Make sure your search is spelled correctly.</small>
        </p>
      )}
    </div>
  );
}
