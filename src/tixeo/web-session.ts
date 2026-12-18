// The browser's Tixeo web session, as used by the extension.
//
// Since TMMS 18.2 a browser does not get bearer tokens any more: whatever the
// sign-in route or `deviceInfo.type`, the answer carries `sessionToken: null`
// and the session lives in cookies, with a double-submit CSRF token. Measured on
// cloud.tixeo.com 18.2.1, 2026-12-10: from a signed-in portal tab, `GET
// /users/me`, `/users/me/profiles` and `/meetings/actual` answer 403 · 1066
// without `X-XSRF-TOKEN` and 200 with it.
//
// So the extension does not sign in at all. The user signs in to the Tixeo
// portal as usual — password, e-mailed code, SSO, CAPTCHA, all handled by
// Tixeo — and the extension's calls ride on that session (the `cookies`
// permission is what lets it read the `XSRF-TOKEN` cookie to echo it).

import { browser } from 'wxt/browser';
import { serial } from '../shared/serial';
import type { WebSession } from './client';
import { ApiError } from './client';
import { DEFAULT_SERVER, parseServer } from './config';

/** The servers the user added, main one first (src/tixeo/accounts: one account per server). */
const SERVERS_KEY = 'servers';
/** Before several accounts: the one server chosen. Read once, then replaced by SERVERS_KEY. */
const LEGACY_SERVER_KEY = 'server';
const XSRF_COOKIE = 'XSRF-TOKEN';
const PORTAL_TIMEOUT_MS = 10_000;
const inTurn = serial();

async function readServers(): Promise<string[]> {
  const stored = (await browser.storage.local.get([SERVERS_KEY, LEGACY_SERVER_KEY])) as Record<string, unknown>;
  const list = stored[SERVERS_KEY];
  const raw = Array.isArray(list) ? list : typeof stored[LEGACY_SERVER_KEY] === 'string' ? [stored[LEGACY_SERVER_KEY]] : [];
  const servers: string[] = [];
  for (const item of raw) {
    const parsed = typeof item === 'string' ? parseServer(item) : null;
    if (parsed !== null && !servers.includes(parsed)) servers.push(parsed);
  }
  return servers.length > 0 ? servers : [DEFAULT_SERVER];
}

/**
 * The servers the user added, main one first; never empty (cloud.tixeo.com
 * when nothing was chosen). One account per server: the browser holds one web
 * session per host, so two e-mails on the same server need two browser profiles.
 */
export function listServers(): Promise<string[]> {
  return inTurn(SERVERS_KEY, readServers);
}

/** The main server: the first one added. */
export async function currentServer(): Promise<string> {
  return (await listServers())[0] ?? DEFAULT_SERVER;
}

/** Whether `server` is one the user added: the only ones the extension talks to. */
export async function isKnownServer(server: string): Promise<boolean> {
  return (await listServers()).includes(server);
}

async function saveServers(servers: readonly string[]): Promise<void> {
  await browser.storage.local.set({ [SERVERS_KEY]: [...servers] });
  await browser.storage.local.remove(LEGACY_SERVER_KEY);
}

/** Adds a server at the end of the list (no change if it is already there). */
export function addServer(server: string): Promise<string[]> {
  return inTurn(SERVERS_KEY, async () => {
    const servers = await readServers();
    const host = parseServer(server);
    if (host !== null && !servers.includes(host)) servers.push(host);
    await saveServers(servers);
    return servers;
  });
}

/** Removes a server; the last one left cannot go (the list falls back to cloud.tixeo.com otherwise). */
export function removeServer(server: string): Promise<string[]> {
  return inTurn(SERVERS_KEY, async () => {
    const host = parseServer(server);
    const servers = (await readServers()).filter((item) => item !== host);
    const next = servers.length > 0 ? servers : [DEFAULT_SERVER];
    await saveServers(next);
    return next;
  });
}

export function portalUrl(server: string): string {
  return `https://${server}/meet/`;
}

/**
 * The CSRF token of the server's web session, fetching the portal once to have
 * it set when the cookie is not there yet. Null when the server answered but
 * the browser holds no token; throws `ApiError('network')` if the portal could
 * not be reached or timed out.
 */
export async function webSession(server: string): Promise<WebSession | null> {
  const existing = await readXsrf(server);
  if (existing !== null) return { xsrf: existing };
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), PORTAL_TIMEOUT_MS);
  try {
    // The portal's HTML response sets XSRF-TOKEN; nothing else is read from it.
    // A redirect is refused rather than followed with the session's cookies.
    const response = await fetch(portalUrl(server), {
      credentials: 'include',
      redirect: 'error',
      signal: controller.signal,
    });
    await response.body?.cancel().catch(() => {});
  } catch (cause) {
    const detail = controller.signal.aborted
      ? `/meet/ — no answer in ${PORTAL_TIMEOUT_MS / 1000}s`
      : `/meet/ — ${cause instanceof Error ? `${cause.name}: ${cause.message}` : String(cause)}`;
    throw new ApiError({ kind: 'network', endpoint: '/meet/', detail });
  } finally {
    clearTimeout(timer);
  }
  const fresh = await readXsrf(server);
  return fresh === null ? null : { xsrf: fresh };
}

async function readXsrf(server: string): Promise<string | null> {
  try {
    const cookie = await browser.cookies.get({ url: portalUrl(server), name: XSRF_COOKIE });
    return cookie?.value !== undefined && cookie.value !== '' ? cookie.value : null;
  } catch {
    return null;
  }
}
