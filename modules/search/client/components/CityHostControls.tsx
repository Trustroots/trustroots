import React, { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@trustroots/ui/Button';
import { Select } from '@trustroots/ui/Select';
import type {
  PlaceHostResult,
  PlaceHostSort,
} from '@/modules/offers/shared/offer';
import { profileGenders } from '@/modules/users/shared/profile-genders';
import type useCityHosts from '../hooks/use-city-hosts';
import type { CitySearch } from '@/modules/core/client/utils/location';

const genderLabels = {
  female: 'Female',
  male: 'Male',
  'non-binary': 'Non-binary',
  other: 'Other gender',
} as const satisfies Record<(typeof profileGenders)[number], string>;

export interface CityResults {
  city: CitySearch;
  active: boolean;
  onViewChange: (active: boolean) => void;
  sort: PlaceHostSort;
  onSortChange: (sort: PlaceHostSort) => void;
  gender: string;
  onGenderChange: (gender: string) => void;
  canHost: boolean;
  onCanHostChange: (canHost: boolean) => void;
  onlyRecent: boolean;
  onToggleRecent: () => void;
  query: ReturnType<typeof useCityHosts>;
  onSelectHost: (host: PlaceHostResult) => void;
  offerError: boolean;
}

export default function CityHostControls({
  city,
  active,
  onViewChange,
  sort,
  onSortChange,
  canHost,
  onCanHostChange,
  gender,
  onGenderChange,
  onlyRecent,
  onToggleRecent,
}: CityResults) {
  const sortId = useId();
  const genderId = useId();
  const { t } = useTranslation('search');
  const { t: translateGender } = useTranslation('users');
  return (
    <div
      className="member-card-surface tw:mx-2.5 tw:mb-3 tw:grid tw:gap-2"
      data-compact
    >
      {active && (
        <h2 className="tw:m-0 tw:text-lg tw:font-semibold">
          Hosts in {city.name}
        </h2>
      )}
      <Button
        type="button"
        intent="primary"
        variant="soft"
        size="sm"
        onClick={() => onViewChange(!active)}
        className="tw:justify-self-start"
      >
        {active ? 'Results in this map area' : `Hosts in ${city.name}`}
      </Button>
      {active && (
        <>
          <label className="tw:grid tw:gap-1 tw:text-text!" htmlFor={sortId}>
            Sort hosts
            <Select
              id={sortId}
              value={sort}
              onChange={event =>
                onSortChange(event.target.value as PlaceHostSort)
              }
            >
              <option value="name">Name</option>
              <option value="activity">Most recently active</option>
              <option value="experiences">Most public Experiences</option>
            </Select>
          </label>
          <label className="tw:grid tw:gap-1 tw:text-text!" htmlFor={genderId}>
            {t('Self-described gender')}
            <Select
              id={genderId}
              value={gender}
              onChange={event => onGenderChange(event.target.value)}
            >
              <option value="">{t('All genders')}</option>
              {profileGenders.map(value => (
                <option key={value} value={value}>
                  {translateGender(genderLabels[value])}
                </option>
              ))}
            </Select>
          </label>
          <label className="tw:flex tw:items-center tw:gap-2 tw:text-text!">
            <input
              type="checkbox"
              checked={canHost}
              onChange={event => onCanHostChange(event.target.checked)}
            />
            Can host only
          </label>
          <label className="tw:flex tw:items-center tw:gap-2 tw:text-text!">
            <input
              type="checkbox"
              checked={onlyRecent}
              onChange={onToggleRecent}
            />
            Active in the past six months
          </label>
        </>
      )}
    </div>
  );
}
