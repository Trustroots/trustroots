import { Input } from '@trustroots/ui/Input';
import React, { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';

import { useSettings } from '../react-app/app-context';

import {
  fetchLocationSuggestions,
  type LocationSuggestion,
} from '../api/location.api';

type LocationInputProps = {
  id: string;
  value?: string;
  onChange: (value: string, feature?: LocationSuggestion) => void;
  placeholder?: string;
  limitLocationTypes?: boolean;
};

export default function LocationInput({
  id,
  value = '',
  onChange,
  placeholder,
  limitLocationTypes = false,
}: LocationInputProps) {
  const publicKey = useSettings().mapbox?.publicKey;
  const [query, setQuery] = useState(value || '');
  const [isOpen, setIsOpen] = useState(false);

  useEffect(() => {
    setQuery(value || '');
  }, [value]);

  const { data: suggestions = [] } = useQuery({
    queryKey: ['location-suggestions', query, publicKey, limitLocationTypes],
    queryFn: ({ signal }) =>
      fetchLocationSuggestions(query, {
        token: publicKey ?? false,
        includeLocalName: true,
        types: limitLocationTypes
          ? 'country,region,place,locality,neighborhood'
          : undefined,
        signal,
      }),
    enabled: isOpen,
    retry: false,
  });

  const suggestionList = useMemo(
    () =>
      suggestions.map(suggestion => (
        <button
          key={suggestion.id}
          type="button"
          className="list-group-item text-left"
          onMouseDown={event => {
            event.preventDefault();
            onChange(suggestion.trTitle, suggestion);
            setQuery(suggestion.trTitle);
            setIsOpen(false);
          }}
        >
          {suggestion.suggestionLabel ?? suggestion.trTitle}
        </button>
      )),
    [onChange, suggestions],
  );

  return (
    <div className="location-input">
      <Input
        type="text"
        id={id}
        value={query}
        placeholder={placeholder}
        onChange={event => {
          setQuery(event.target.value);
          onChange(event.target.value);
          setIsOpen(true);
        }}
        onFocus={() => setIsOpen(true)}
        onBlur={() => {
          window.setTimeout(() => setIsOpen(false), 150);
        }}
      />
      {isOpen && suggestionList.length > 0 && (
        <div className="list-group location-input-suggestions" role="listbox">
          {suggestionList}
        </div>
      )}
    </div>
  );
}
