import React from 'react';

export interface TableSort<Key extends string> {
  key: Key;
  direction: 'ascending' | 'descending';
}

interface SortableHeadProps<Key extends string> {
  columns: readonly { key: Key; label: string }[];
  sort: TableSort<Key>;
  onSort: (sort: TableSort<Key>) => void;
  buttonClassName?: string;
}

const arrows = { ascending: ' ↑', descending: ' ↓', none: ' ↕' };

export default function SortableHead<Key extends string>({
  columns,
  sort,
  onSort,
  buttonClassName,
}: SortableHeadProps<Key>) {
  return (
    <thead>
      <tr>
        {columns.map(({ key, label }) => {
          const direction = sort.key === key ? sort.direction : 'none';
          const nextDirection =
            direction === 'ascending' ? 'descending' : 'ascending';
          return (
            <th key={key} scope="col" aria-sort={direction}>
              <button
                type="button"
                className={buttonClassName}
                onClick={() => onSort({ key, direction: nextDirection })}
              >
                {label}
                <span aria-hidden="true">{arrows[direction]}</span>
              </button>
            </th>
          );
        })}
      </tr>
    </thead>
  );
}
