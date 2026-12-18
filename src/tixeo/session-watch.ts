// Notices a sign-in or sign-out on the Tixeo portal without being asked.
//
// Measured on cloud.tixeo.com and test.tixeo.com (2026-12-11): a portal that
// nobody is signed in to sets only `XSRF-TOKEN`; signing in adds the session's
// own cookies. So the session is followed by the server's other cookies: when
// their names or values change, the status is checked again. `XSRF-TOKEN` is
// left out, since the extension's own portal fetch sets it.

import { serial } from '../shared/serial';

const XSRF_COOKIE = 'XSRF-TOKEN';

export interface CookieLike {
  readonly name: string;
  readonly value: string;
  readonly domain: string;
  readonly hostOnly?: boolean;
  readonly secure?: boolean;
  readonly storeId?: string;
}

/** Whether `storeId` is the browser's default cookie store (not Incognito/Private or a Firefox Container). */
export function isDefaultCookieStore(storeId: string | undefined): boolean {
  return storeId === undefined || storeId === '0' || storeId === 'firefox-default';
}

/** Whether a cookie set for `domain` (`.tixeo.com`, `cloud.tixeo.com`) is sent to `server`. */
export function cookieReachesServer(domain: string, server: string, hostOnly = false): boolean {
  const bare = domain.replace(/^\./, '').toLowerCase();
  if (bare === '') return false;
  const host = server.toLowerCase();
  if (hostOnly) return host === bare;
  return host === bare || host.endsWith(`.${bare}`);
}

/** SHA-256 of `text`, in hex. */
export async function sha256(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

/** The server's session cookies, as one comparable string (hashed before it is kept). */
export function sessionFingerprint(cookies: readonly CookieLike[], server: string): string {
  return cookies
    .filter(
      (cookie) =>
        cookie.name !== XSRF_COOKIE &&
        cookie.secure !== false &&
        isDefaultCookieStore(cookie.storeId) &&
        cookieReachesServer(cookie.domain, server, cookie.hostOnly === true),
    )
    .map((cookie) => `${cookie.name}=${cookie.value}`)
    .sort()
    .join('; ');
}

/** The last session seen on each server, by host: kept outside the worker, which the browser stops and restarts. */
export type SeenSessions = Readonly<Record<string, string>>;

export interface SessionMemory {
  readonly get: () => Promise<SeenSessions>;
  readonly set: (seen: SeenSessions) => Promise<void>;
}

export function memoryInWorker(): SessionMemory {
  let seen: SeenSessions = {};
  return {
    get: async () => seen,
    set: async (next) => {
      seen = next;
    },
  };
}

export interface SessionWatchDeps {
  /** The servers the user added. */
  readonly servers: () => Promise<readonly string[]>;
  readonly readCookies: (server: string) => Promise<readonly CookieLike[]>;
  /** Checks the account on `server` again, once a burst of changes has settled. */
  readonly onSessionChange: (server: string) => Promise<void>;
  readonly memory?: SessionMemory;
  readonly debounceMs?: number;
  /** How the fingerprint is hashed before it is kept: SHA-256 unless told otherwise (tests). */
  readonly hash?: (text: string) => Promise<string>;
}

export interface SessionWatcher {
  /** The listener to give `cookies.onChanged`. */
  readonly onCookieChanged: (cookie: CookieLike) => void;
  /** After a status check: remember the session it saw, so it is not checked again for nothing. */
  readonly remember: (server: string) => Promise<void>;
  /** A removed server: its session is no longer followed. */
  readonly forget: (server: string) => Promise<void>;
  /** Clears the cached server list when `storage.local` changes. */
  readonly invalidateServers: () => void;
}

/**
 * Waits for the burst of changes a sign-in makes to settle, then calls
 * `onSessionChange` for each added server whose session cookies differ from
 * the last ones seen. Once the server list is cached, cookies of other sites
 * are dropped synchronously without waking a timer.
 */
export function watchSession(deps: SessionWatchDeps): SessionWatcher {
  const debounceMs = deps.debounceMs ?? 1500;
  const memory = deps.memory ?? memoryInWorker();
  const inTurn = serial();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let cachedServers: readonly string[] | null = null;
  let serversVersion = 0;
  // Pending changes, keyed by `hostOnly|domain`.
  const pending = new Map<string, { readonly domain: string; readonly hostOnly: boolean }>();

  const invalidateServers = (): void => {
    serversVersion += 1;
    cachedServers = null;
  };

  const getServers = async (): Promise<readonly string[]> => {
    if (cachedServers !== null) return cachedServers;
    const version = serversVersion;
    const list = await deps.servers();
    if (version === serversVersion) cachedServers = list;
    return list;
  };

  // Each change reads what was seen then writes it whole, and a status check
  // (remember) may run during a settle: changes go one after the other, or one
  // is lost and the session checked again for nothing.
  const change = <T>(
    apply: (seen: SeenSessions) => Promise<{ next?: SeenSessions; result: T }> | { next?: SeenSessions; result: T },
  ): Promise<T> =>
    inTurn('seen', async () => {
      const { next, result } = await apply(await memory.get());
      if (next !== undefined) await memory.set(next);
      return result;
    });

  // Hashed: the cookies' values are the session itself, and are not kept.
  const fingerprintOf = async (server: string): Promise<string> =>
    (deps.hash ?? sha256)(sessionFingerprint(await deps.readCookies(server), server));

  const settle = async (): Promise<void> => {
    // Snapshot and clear before awaiting so changes arriving mid-settle are kept for the next tick.
    const batch = [...pending.values()];
    pending.clear();
    if (batch.length === 0) return;
    const servers = await getServers();
    const touched = servers.filter((server) =>
      batch.some(({ domain, hostOnly }) => cookieReachesServer(domain, server, hostOnly)),
    );
    for (const server of touched) {
      const changed = await change(async (seen) => {
        const fresh = await fingerprintOf(server);
        return seen[server] === fresh ? { result: false } : { next: { ...seen, [server]: fresh }, result: true };
      });
      // Outside the queue: the check it starts remembers the session in turn.
      if (changed) await deps.onSessionChange(server);
    }
  };

  const onCookieChanged = (cookie: CookieLike): void => {
    if (cookie.name === XSRF_COOKIE) return;
    if (cookie.secure === false) return;
    if (!isDefaultCookieStore(cookie.storeId)) return;
    const hostOnly = cookie.hostOnly === true;
    if (cachedServers !== null && !cachedServers.some((server) => cookieReachesServer(cookie.domain, server, hostOnly))) {
      return;
    }
    pending.set(`${hostOnly ? '1' : '0'}|${cookie.domain.toLowerCase()}`, { domain: cookie.domain, hostOnly });
    if (timer !== undefined) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = undefined;
      settle().catch(() => {
        // Best effort: the popup and the menu still check on their own.
      });
    }, debounceMs);
  };

  const remember = (server: string): Promise<void> =>
    change(async (seen) => ({ next: { ...seen, [server]: await fingerprintOf(server) }, result: undefined }));

  const forget = (server: string): Promise<void> =>
    change((seen) => {
      const next = { ...seen };
      delete next[server];
      return { next, result: undefined };
    });

  return { onCookieChanged, remember, forget, invalidateServers };
}
