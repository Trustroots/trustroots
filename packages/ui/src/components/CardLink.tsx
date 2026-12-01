import React, { type ComponentProps } from 'react';
import { cn } from '#lib/cn';

export function CardLink({
  children,
  className,
  ...props
}: ComponentProps<'a'>) {
  return (
    <a
      {...props}
      data-slot="card"
      className={cn(
        'tw:block tw:min-w-0 tw:wrap-anywhere tw:rounded-xl tw:border tw:border-solid tw:border-(--tr-control-border) tw:bg-(--tr-surface-bg) tw:p-4',
        'tw:text-text tw:no-underline tw:hover:text-text tw:hover:no-underline tw:hover:border-(--tr-success-border-subtle)',
        'tw:focus-visible:outline-2 tw:focus-visible:-outline-offset-2 tw:focus-visible:outline-brand-primary tw:motion-safe:transition-colors',
        className,
      )}
    >
      {children}
    </a>
  );
}
