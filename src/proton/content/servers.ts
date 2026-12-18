// Which Tixeo server each meeting seen in this page is on, so that requests
// about it go to that server rather than the main one.

/** Maximum meetings remembered per tab, so a long-lived calendar tab never grows without bound. */
export const MAX_TRACKED_SERVERS = 500;

/** The server each meeting seen in this page is on, by meeting id: the one it was made on, or its link's. */
const serverById = new Map<string, string>();
/** The meetings made from this page: their server is the one asked, whatever host their link names. */
const madeHere = new Set<string>();
/** The servers the user added, as last heard from the background: the only ones a join button opens. */
let addedServers: readonly string[] = [];

export function knownServers(): readonly string[] {
  return addedServers;
}

export function setKnownServers(servers: readonly string[]): void {
  addedServers = [...servers];
}

function rememberServer(key: string, server: string): void {
  serverById.delete(key);
  serverById.set(key, server);
  if (serverById.size > MAX_TRACKED_SERVERS) {
    const oldest = serverById.keys().next().value;
    if (oldest !== undefined) serverById.delete(oldest);
  }
}

function rememberMadeHere(key: string): void {
  madeHere.delete(key);
  madeHere.add(key);
  if (madeHere.size > MAX_TRACKED_SERVERS) {
    const oldest = madeHere.values().next().value;
    if (oldest !== undefined) madeHere.delete(oldest);
  }
}

/** The server a meeting was just created on: it wins over its link's host. */
export function noteServer(id: string | null, server: string | null | undefined): void {
  if (id === null || server === null || server === undefined) return;
  const key = id.toLowerCase();
  rememberServer(key, server);
  rememberMadeHere(key);
}

/**
 * The host of a meeting's join link. It is the meeting's server only when the
 * page does not already know better: a self-hosted server may hand out join
 * links on another host than its API's.
 */
export function noteLinkServer(id: string | null, server: string | null): void {
  if (id === null || server === null) return;
  const key = id.toLowerCase();
  if (madeHere.has(key)) return;
  rememberServer(key, server);
}

export function serverOf(id: string | null): string | undefined {
  return id === null ? undefined : serverById.get(id.toLowerCase());
}

/** The `server` field of a request about meeting `id`: absent when unknown (the main server). */
export function serverField(id: string): { server?: string } {
  const server = serverOf(id);
  return server === undefined ? {} : { server };
}

/** Clears remembered servers (tests). */
export function clearTrackedServers(): void {
  serverById.clear();
  madeHere.clear();
  addedServers = [];
}
