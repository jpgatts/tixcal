// Server addressing.
//
// Verified live against cloud.tixeo.com on 2026-09-04 and against the TCC
// Tixeo TMMS v18 API, whose `servers`
// block is the bare host — every path already carries the `/meet/services`
// prefix.
//
// The older `/meet/services/json/v1/*` surface from the v17.1.11 snapshot is
// dead on the public cloud: every POST to it answers 500
// HttpRequestMethodNotSupportedException. Do not resurrect it.
//
// A third prefix, `/meet/services/web/*`, belongs to the Vue web client and is
// not called. The calls made here ride on the portal's cookie session and echo
// its `XSRF-TOKEN` cookie (see ./web-session.ts).

export const DEFAULT_SERVER = 'cloud.tixeo.com';

// Valid DNS hostname or IPv4 address (no port, credentials, whitespace, or wildcard).
const HOST_PATTERN = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*$/;

/**
 * Parses a server host (`https://host/meet/`, `Host`...) into a bare lowercase
 * host, or `null` when empty or not a usable HTTPS host (spaces, port,
 * credentials, non-http(s) scheme, malformed host).
 */
export function parseServer(raw: string): string | null {
  const trimmed = raw.trim();
  if (trimmed === '' || /\s/.test(trimmed)) return null;
  let parsed: URL;
  try {
    parsed = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`);
  } catch {
    return null;
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
  // Extension host permissions (`https://<host>/*`) reject explicit ports and credentials.
  if (parsed.port !== '' || parsed.username !== '' || parsed.password !== '') return null;
  const host = parsed.hostname.toLowerCase();
  if (host === '' || host.length > 253 || !HOST_PATTERN.test(host)) return null;
  return host;
}

/** Like `parseServer`, except empty/whitespace input defaults to `DEFAULT_SERVER`. */
export function parseServerOrDefault(raw: string): string | null {
  return raw.trim() === '' ? DEFAULT_SERVER : parseServer(raw);
}

const API_BASE_PATH = '/meet/services';

/**
 * Builds an absolute API URL for a path such as `/meetings`.
 *
 * `server` is a bare host (`cloud.tixeo.com`), not a URL. HTTPS is enforced:
 * the session cookies must never travel in plaintext.
 */
export function apiUrl(server: string, path: string): string {
  const host = parseServer(server);
  if (host === null) throw new Error(`invalid server host: ${server}`);
  if (!path.startsWith('/')) throw new Error(`path must start with "/": ${path}`);
  return `https://${host}${API_BASE_PATH}${path}`;
}
