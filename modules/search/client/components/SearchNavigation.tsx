import React from 'react';
import { cn } from '@trustroots/ui/cn';
import { Button } from '@trustroots/ui/Button';

const action =
  'tw:inline-flex tw:min-h-11 tw:items-center tw:gap-1.5 tw:rounded-none tw:border-0 tw:bg-transparent tw:px-3 tw:text-sm tw:font-medium tw:text-[#087562]! tw:hover:bg-[#effaf6]';
const bar =
  'tw:flex tw:items-center tw:justify-between tw:border-0 tw:border-b tw:border-solid tw:border-[#e2ece9] tw:bg-white';

// Keep map parameters separate from the member directory's own filters.
export function memberSearchHref() {
  const params = new URLSearchParams(window.location.search);
  const map = new URLSearchParams();
  for (const key of ['location', 'filters', 'tribe', 'offer']) {
    const value = params.get(key);
    if (value && (key !== 'offer' || value.length === 24)) map.set(key, value);
  }
  return map.size
    ? '/search/members?' + new URLSearchParams({ mapQuery: map.toString() })
    : '/search/members';
}

export function MapNavigation({ onBack }: { onBack: () => void }) {
  return (
    <div className={cn(bar, 'tw:sticky tw:top-0 tw:z-10 tw:sm:hidden')}>
      <Button className={action} onClick={onBack} type="button">
        <i className="icon-left tw:rtl:rotate-180" aria-hidden="true" /> Back to
        map
      </Button>
      <Button className={action} render={<a href={memberSearchHref()} />}>
        <i className="icon-users" aria-hidden="true" /> Members
      </Button>
    </div>
  );
}

export function MemberNavigation({ mapQuery }: { mapQuery: unknown }) {
  const href =
    typeof mapQuery === 'string'
      ? '/search?' + new URLSearchParams(mapQuery)
      : '/search';
  return (
    <div className={cn(bar, 'tw:max-sm:-mx-3')}>
      <Button className={action} render={<a href={href} />}>
        <i className="icon-left tw:rtl:rotate-180" aria-hidden="true" /> Back to
        map
      </Button>
    </div>
  );
}
