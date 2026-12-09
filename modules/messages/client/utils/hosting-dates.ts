const millisecondsPerDay = 86_400_000;

export function formatHostingDate(isoDate: string): string {
  return isoDate.split('-').reverse().join('-');
}

export function defaultHostingArrival(): string {
  const date = new Date();
  date.setDate(date.getDate() + 2);
  return [
    String(date.getDate()).padStart(2, '0'),
    String(date.getMonth() + 1).padStart(2, '0'),
    String(date.getFullYear()).padStart(4, '0'),
  ].join('-');
}

export function hostingDateRange(arrivalInput: string, daysInput: string) {
  const days = Number(daysInput);
  if (!Number.isSafeInteger(days) || days < 1) return undefined;
  if (!/^\d{2}-\d{2}-\d{4}$/.test(arrivalInput)) return undefined;

  const arrival = formatHostingDate(arrivalInput);
  if (arrival.startsWith('0000-')) return undefined;
  const start = new Date(arrival);
  if (
    !Number.isFinite(start.getTime()) ||
    start.toISOString().slice(0, 10) !== arrival
  )
    return undefined;

  const end = new Date(start.getTime() + days * millisecondsPerDay);
  if (!(end.getUTCFullYear() <= 9999)) return undefined;
  return { arrival, departure: end.toISOString().slice(0, 10) };
}

export function hostingDuration(arrival: string, departure: string): number {
  return (Date.parse(departure) - Date.parse(arrival)) / millisecondsPerDay;
}
