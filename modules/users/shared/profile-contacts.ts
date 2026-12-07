const MATRIX_USER_ID =
  /^@[a-z0-9._=+/-]+:([A-Za-z0-9.-]+|\[[0-9A-Fa-f:.]+\])(?::([0-9]{1,5}))?$/;
const DNS_LABEL = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?$/;

export function normaliseMatrixUserId(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;

  const id = value.trim();
  if (id === '') return id;
  if (id.length > 255) return undefined;

  const match = MATRIX_USER_ID.exec(id);
  if (!match) return undefined;

  const [, host, port] = match;
  const validHost = host.startsWith('[')
    ? URL.canParse(`https://${host}`)
    : host
        .replace(/\.$/, '')
        .split('.')
        .every(label => DNS_LABEL.test(label));

  return validHost && (port === undefined || Number(port) <= 65535)
    ? id
    : undefined;
}

export function matrixProfileLink(id: string): string {
  return `https://matrix.to/#/${encodeURIComponent(id)}`;
}

export function normaliseSignalUsername(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;

  const username = value.trim();
  return /^(?:[A-Za-z0-9_]+\.[0-9]{2,})?$/.test(username)
    ? username
    : undefined;
}
