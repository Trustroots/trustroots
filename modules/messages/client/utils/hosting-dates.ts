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

function parseHostingDay(input: string) {
  if (!/^\d{2}-\d{2}-\d{4}$/.test(input)) return undefined;
  const iso = formatHostingDate(input);
  if (iso.startsWith('0000-') || iso.startsWith('9999-')) return undefined;
  const day = new Date(iso);
  if (!Number.isFinite(day.getTime()) || day.toISOString().slice(0, 10) !== iso)
    return undefined;
  return day;
}

export function hostingDateRange(arrivalInput: string, daysInput: string) {
  const days = Number(daysInput);
  if (!Number.isSafeInteger(days) || days < 1) return undefined;
  const start = parseHostingDay(arrivalInput);
  if (!start) return undefined;
  const end = new Date(start.getTime() + days * millisecondsPerDay);
  if (!(end.getUTCFullYear() <= 9998)) return undefined;
  return {
    arrival: start.toISOString().slice(0, 10),
    departure: end.toISOString().slice(0, 10),
  };
}

export function stayLength(arrival: string, departure: string) {
  const start = parseHostingDay(arrival);
  const end = parseHostingDay(departure);
  if (!start || !end || end <= start) return '';
  return String((end.getTime() - start.getTime()) / millisecondsPerDay);
}

export function hostingDuration(arrival: string, departure: string): number {
  return (Date.parse(departure) - Date.parse(arrival)) / millisecondsPerDay;
}
