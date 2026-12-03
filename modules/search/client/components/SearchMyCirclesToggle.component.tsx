import React from 'react';

import SearchFilterSwitch from './SearchFilterSwitch.component';

interface SearchMyCirclesToggleProps {
  selectedTribeIds: string[];
  userTribeIds: string[];
  onChange: (tribeIds: string[]) => void;
}

export default function SearchMyCirclesToggle({
  selectedTribeIds,
  userTribeIds,
  onChange,
}: SearchMyCirclesToggleProps) {
  if (!userTribeIds.length) {
    return (
      <p className="help-block">
        <span className="icon-right"></span>
        <a className="text-muted" href="/circles">
          Join circles to find similar members
        </a>
      </p>
    );
  }

  const isEnabled =
    selectedTribeIds.length === userTribeIds.length &&
    userTribeIds.every(id => selectedTribeIds.includes(id));
  const label =
    userTribeIds.length === 1
      ? 'Show only members from my circle'
      : 'Show only members from my circles';

  return (
    <div className="form-group">
      <SearchFilterSwitch
        checked={isEnabled}
        onChange={checked => onChange(checked ? userTribeIds : [])}
      >
        {label}
      </SearchFilterSwitch>
    </div>
  );
}
