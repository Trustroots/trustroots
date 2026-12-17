import React from 'react';

export default function MemberSummaryHeading({
  icon,
  children,
}: {
  icon: 'icon-tribes' | 'icon-globe';
  children: React.ReactNode;
}) {
  return (
    <h4 className="tw:m-0 tw:mb-2 tw:flex tw:items-center tw:gap-1.5 tw:text-[14px] tw:leading-5 tw:font-semibold tw:text-text tw:normal-case">
      <i aria-hidden="true" className={`${icon} tw:text-emerald-800`} />
      {children}
    </h4>
  );
}
