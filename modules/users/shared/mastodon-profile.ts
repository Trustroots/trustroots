export function normaliseMastodonProfileUrl(
  value: unknown,
): string | undefined {
  if (typeof value !== 'string') return undefined;

  const url = value.trim();
  if (url === '') return url;

  const profilePattern = /^https:\/\/[^/@\\\s?#]+\/@[a-z0-9_]+\/?$/i;
  return profilePattern.test(url) && URL.canParse(url) ? url : undefined;
}
