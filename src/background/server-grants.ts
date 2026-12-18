// Coordinating optional host-permission grants (`permissions.onAdded`) with
// `addServer`, `serverAsked`, and one-shot `serverRefused` notices.

import { browser } from 'wxt/browser';
import type { AccountStatus, ResponseMap } from '@/src/shared/messages';
import { DEFAULT_SERVER } from '@/src/tixeo/config';
import { addGrantedServer, serverAskedKey } from '@/src/tixeo/granted-servers';
import { addAccount } from '@/src/tixeo/service';
import { isKnownServer } from '@/src/tixeo/web-session';
import { inTurn, readSession, writeSession } from './session-store';

/** storage.session: a server refused after the popup that asked for it closed (src/tixeo/granted-servers.ts). */
export const SERVER_REFUSED_KEY = 'serverRefused';
/** storage.session: the servers a page asked the access of, and when (ms), for `permissions.onAdded`. */
export const SERVER_ASKED_KEY = 'serverAsked';
/** How long an access asked stays expected: the user may take a while over the prompt. */
const SERVER_ASKED_MS = 10 * 60_000;
const MAX_ASKED_SKEW_MS = 60_000;

export interface AskedRecord {
  readonly at: number;
  readonly lang?: string;
}

function parseAskedEntry(value: unknown): AskedRecord | null {
  if (typeof value === 'number' && Number.isFinite(value)) return { at: value };
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  if (typeof record.at !== 'number' || !Number.isFinite(record.at)) return null;
  return typeof record.lang === 'string' ? { at: record.at, lang: record.lang } : { at: record.at };
}

function isFreshAsked(entry: AskedRecord | null, now: number): entry is AskedRecord {
  return entry !== null && entry.at - now <= MAX_ASKED_SKEW_MS && now - entry.at < SERVER_ASKED_MS;
}

async function readDirectAsked(server: string): Promise<AskedRecord | null> {
  const area = browser.storage.session;
  if (area === undefined) return null;
  const key = serverAskedKey(server);
  try {
    const stored = (await area.get(key)) as Record<string, unknown>;
    return parseAskedEntry(stored[key]);
  } catch {
    return null;
  }
}

async function clearDirectAsked(server: string): Promise<void> {
  const area = browser.storage.session;
  if (area === undefined) return;
  const key = serverAskedKey(server);
  if (typeof area.remove === 'function') await area.remove(key).catch(() => {});
  else await area.set({ [key]: null }).catch(() => {});
}

/** A page is about to ask for a server's access (`serverAsked`). In the `servers` turn, like `addGranted`. */
export function noteAsked(server: string, lang: string | undefined): Promise<void> {
  return inTurn('servers', async () => {
    const entry: AskedRecord = { at: Date.now(), ...(lang === undefined ? {} : { lang }) };
    const area = browser.storage.session;
    if (area !== undefined) {
      await area.set({ [serverAskedKey(server)]: entry });
      return;
    }
    const asked = await readSession(SERVER_ASKED_KEY).catch(() => ({}) as Record<string, unknown>);
    await writeSession(SERVER_ASKED_KEY, { ...asked, [server]: entry });
  });
}

/** Removes any pending `serverAsked` mark for `server`. Only from a task in the `servers` turn. */
export async function clearAsked(server: string): Promise<void> {
  await clearDirectAsked(server);
  const asked = await readSession(SERVER_ASKED_KEY).catch(() => ({}) as Record<string, unknown>);
  if (!(server in asked)) return;
  const now = Date.now();
  const kept = Object.fromEntries(
    Object.entries(asked).filter(([host, raw]) => host !== server && isFreshAsked(parseAskedEntry(raw), now)),
  );
  await writeSession(SERVER_ASKED_KEY, kept).catch(() => {});
}

/** Whether a page asked for this server's access lately, forgetting it. Only from a task in the `servers` turn. */
export async function takeAsked(server: string): Promise<AskedRecord | null> {
  const direct = await readDirectAsked(server);
  const asked = await readSession(SERVER_ASKED_KEY).catch(() => ({}) as Record<string, unknown>);
  const fromMap = parseAskedEntry(asked[server]);
  const now = Date.now();
  await clearDirectAsked(server);
  if (Object.keys(asked).length > 0) {
    const kept = Object.fromEntries(
      Object.entries(asked).filter(([host, raw]) => host !== server && isFreshAsked(parseAskedEntry(raw), now)),
    );
    await writeSession(SERVER_ASKED_KEY, kept).catch(() => {});
  }
  const best = direct !== null && (fromMap === null || direct.at >= fromMap.at) ? direct : fromMap;
  return isFreshAsked(best, now) ? best : null;
}

export async function forgetRefusal(server: string): Promise<void> {
  const stored = await readSession(SERVER_REFUSED_KEY).catch(() => ({}) as Record<string, unknown>);
  if (stored.server === server) await writeSession(SERVER_REFUSED_KEY, {}).catch(() => {});
}

/** The refusal kept for the next popup, given once. */
export async function takeRefusal(): Promise<{ server: string; message: string } | null> {
  return inTurn('servers', async () => {
    const { server, message } = await readSession(SERVER_REFUSED_KEY).catch(() => ({}) as Record<string, unknown>);
    if (typeof server !== 'string' || typeof message !== 'string') return null;
    await writeSession(SERVER_REFUSED_KEY, {});
    return { server, message };
  });
}

/** Takes a refusal matching `server` (only from inside the `servers` turn). */
export async function takeRefusalFor(server: string): Promise<{ server: string; message: string } | null> {
  const stored = await readSession(SERVER_REFUSED_KEY).catch(() => ({}) as Record<string, unknown>);
  if (stored.server !== server || typeof stored.message !== 'string') return null;
  await writeSession(SERVER_REFUSED_KEY, {}).catch(() => {});
  return { server, message: stored.message };
}

/** Checks a server and adds it. Only from a task already in the `servers` turn. */
export async function addServerNow(
  server: string,
  lang: string | undefined,
  onAccountsUpdated: (list: readonly AccountStatus[]) => Promise<void>,
): Promise<ResponseMap['addServer']> {
  const answer = await addAccount(server, lang);
  if (answer.ok) {
    // An earlier refusal of this server is no longer news.
    await forgetRefusal(server);
    await onAccountsUpdated(answer.accounts);
  } else if (server !== DEFAULT_SERVER && !(await isKnownServer(server))) {
    // Refused (too old, not Tixeo…): the access just obtained for it goes too.
    await browser.permissions.remove({ origins: [`https://${server}/*`] }).catch(() => false);
  }
  return answer;
}

export async function addGranted(
  server: string,
  onAccountsUpdated: (list: readonly AccountStatus[]) => Promise<void>,
): Promise<void> {
  try {
    // In the same turn as the page's `addServer`: whichever runs second sees what the first did.
    await inTurn('servers', async () => {
      let askedLang: string | undefined;
      await addGrantedServer(server, {
        asked: async (host) => {
          const asked = await takeAsked(host);
          if (asked === null) return false;
          askedLang = asked.lang;
          return true;
        },
        isKnown: isKnownServer,
        stillGranted: (host) => browser.permissions.contains({ origins: [`https://${host}/*`] }),
        // The asking page's language when recorded, else the browser's.
        add: (host) => addServerNow(host, askedLang ?? navigator.language, onAccountsUpdated),
        refused: (host, message) => writeSession(SERVER_REFUSED_KEY, { server: host, message }),
      });
    });
  } catch (error) {
    console.error(`[tixeo] adding ${server} after its access was granted failed:`, error);
  }
}
