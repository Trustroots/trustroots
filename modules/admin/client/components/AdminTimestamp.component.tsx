import React from 'react';
import {
  formatAdminDateTime,
  getAdminDateTimeAttribute,
} from '../utils/admin-date';

export default function AdminTimestamp({
  value,
  fallback = '—',
}: {
  value?: string | number | Date | null;
  fallback?: React.ReactNode;
}) {
  const dateTime = getAdminDateTimeAttribute(value);
  if (!dateTime) return fallback;
  return <time dateTime={dateTime}>{formatAdminDateTime(value)}</time>;
}
