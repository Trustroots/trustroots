import React, { useEffect, useState } from 'react';

import {
  listMemberships,
  read as readCircles,
} from '@/modules/tribes/client/api/tribes.api';
import SearchMyCirclesToggle from './SearchMyCirclesToggle.component';

interface SearchCircle {
  _id: string;
  label: string;
}

interface SearchCirclesToggleProps {
  selectedTribeIds: string[];
  onChange: (tribeIds: string[]) => void;
  onMyCirclesChange?: (tribeIds: string[]) => void;
}

async function loadJoinedCircles(): Promise<SearchCircle[]> {
  const memberships = await listMemberships();
  return (memberships || []).flatMap(({ tribe }) =>
    tribe?._id ? [tribe] : [],
  );
}

export default function SearchCirclesToggle({
  selectedTribeIds,
  onChange,
  onMyCirclesChange,
}: SearchCirclesToggleProps) {
  const [circles, setCircles] = useState<SearchCircle[] | null>(null);
  const loadCircles = onMyCirclesChange ? loadJoinedCircles : readCircles;

  useEffect(() => {
    let isMounted = true;

    loadCircles()
      .then(result => {
        if (isMounted) {
          setCircles(result || []);
        }
      })
      .catch(() => {
        // Keep circle choices hidden when loading fails.
      });

    return () => {
      isMounted = false;
    };
  }, [loadCircles]);

  if (!circles) {
    return null;
  }

  const circleIds = circles.map(circle => circle._id);
  function handleToggle(tribeId: string, isActive: boolean) {
    const selection = onMyCirclesChange
      ? selectedTribeIds.filter(id => circleIds.includes(id))
      : selectedTribeIds;
    onChange(
      isActive
        ? [...selection, tribeId]
        : selection.filter(id => id !== tribeId),
    );
  }

  return (
    <>
      {onMyCirclesChange && (
        <SearchMyCirclesToggle
          onChange={onMyCirclesChange}
          selectedTribeIds={selectedTribeIds}
          userTribeIds={circleIds}
        />
      )}
      {circles.length > 0 && (
        <ul className="list-unstyled tw:grid-row">
          {circles.map(circle => (
            <li
              className="form-group tw:grid-col-12 tw:sm:grid-col-6 tw:md:grid-col-4"
              key={circle._id}
            >
              <label className="tr-switch tr-switch-side-left tr-switch-sm">
                <input
                  checked={selectedTribeIds.includes(circle._id)}
                  onChange={({ target: { checked } }) =>
                    handleToggle(circle._id, checked)
                  }
                  type="checkbox"
                />
                <div className="toggle"></div>
                {circle.label}
              </label>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
