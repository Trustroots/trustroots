import React from 'react';
import { HOST_COLOUR, MEETING_COLOUR } from './constants';
import SearchFilterSwitch from './SearchFilterSwitch.component';
import { normalizeTypes } from '../utils/search-filters';

export default function SearchTypesToggle({
  types,
  onChange,
  counts,
  volunteering = false,
}: {
  types: Array<string | { id: string }>;
  onChange: (types: string[]) => void;
  counts?: { host?: number; meet?: number };
  volunteering?: boolean;
}) {
  const selected = normalizeTypes(types, volunteering);
  return (
    <ul className="list-unstyled">
      {(['host', 'meet'] as const).map(type => (
        <li className="form-group" key={type}>
          <SearchFilterSwitch
            checked={selected.includes(type)}
            count={selected.includes(type) ? counts?.[type] : undefined}
            disabled={
              !volunteering && selected.length === 1 && selected.includes(type)
            }
            markerColour={type === 'host' ? HOST_COLOUR : MEETING_COLOUR}
            onChange={checked =>
              onChange(
                normalizeTypes(
                  checked
                    ? [...selected, type]
                    : selected.filter(value => value !== type),
                  volunteering,
                ),
              )
            }
          >
            {type === 'host' ? 'Hosts' : 'Meetings'}
          </SearchFilterSwitch>
        </li>
      ))}
    </ul>
  );
}
