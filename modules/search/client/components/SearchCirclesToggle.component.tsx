import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@trustroots/ui/Button';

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
  const { t } = useTranslation('search');
  const [circles, setCircles] = useState<SearchCircle[] | null>(null);
  const [catalogue, setCatalogue] = useState<SearchCircle[]>([]);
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

  const circleIds = circles?.map(circle => circle._id) ?? [];
  const unjoinedSelection =
    onMyCirclesChange && circles
      ? selectedTribeIds.filter(id => !circleIds.includes(id))
      : [];
  const hasUnjoinedSelection = unjoinedSelection.length > 0;

  useEffect(() => {
    if (!hasUnjoinedSelection) return;

    let isMounted = true;
    readCircles({ limit: 0 })
      .then(result => {
        if (isMounted) setCatalogue(result || []);
      })
      .catch(() => {
        // The active filter remains removable when its name is unavailable.
      });

    return () => {
      isMounted = false;
    };
  }, [hasUnjoinedSelection]);

  if (!circles) {
    return null;
  }

  function handleToggle(tribeId: string, isActive: boolean) {
    onChange(
      isActive
        ? [...selectedTribeIds, tribeId]
        : selectedTribeIds.filter(id => id !== tribeId),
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
      {hasUnjoinedSelection && (
        <ul className="list-unstyled">
          {unjoinedSelection.map(id => (
            <li key={id}>
              <Button
                type="button"
                variant="link"
                onClick={() => handleToggle(id, false)}
              >
                {t('Remove circle filter for {{circle}}', {
                  circle:
                    catalogue.find(circle => circle._id === id)?.label ??
                    t('an unavailable circle'),
                })}
              </Button>
            </li>
          ))}
        </ul>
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
