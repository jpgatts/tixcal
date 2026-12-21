import { browser } from 'wxt/browser';
import { syncActionBadge } from '@/src/background/badge';
import {
  calendarTabInfo,
  focusMessageInFront,
  injectIntoStaleCalendarTabs,
  injectProtonBridge,
  openOrFocusCalendar,
  reloadStaleCalendarTabs,
} from '@/src/background/calendar-tabs';
import {
  addGranted,
  addServerNow,
  clearAsked,
  forgetRefusal,
  noteAsked,
  takeAsked,
  takeRefusal,
  takeRefusalFor,
} from '@/src/background/server-grants';
import { inTurn, readSession, sessionBucket, updateSession, writeSession } from '@/src/background/session-store';
import { fromExtensionPage, fromProtonCalendar, isRequest, PAGES_ONLY } from '@/src/background/validators';
import { PROBE_IDS, type ProbeId } from '@/src/proton/probes';
import { type ActivityOperation, type Answer, entryFor, readJournal, withEntry } from '@/src/shared/activity';
import { type Messages, messagesFor } from '@/src/shared/i18n';
import type {
  AccountStatus,
  AccountsChanged,
  Failure,
  KnownAccount,
  Request,
  ResponseMap,
} from '@/src/shared/messages';
import { DEFAULT_SERVER, parseServer } from '@/src/tixeo/config';
import { type CreatedMeetings, createdMeetings } from '@/src/tixeo/created-meetings';
import { serverOfOrigin } from '@/src/tixeo/granted-servers';
import {
  accounts,
  createFromDraft,
  deleteById,
  deleteForDeletedEvent,
  portal,
  removeAccount,
  saveOptions,
  updateFromDraft,
} from '@/src/tixeo/service';
import { type SeenSessions, type SessionWatcher, watchSession } from '@/src/tixeo/session-watch';
import { currentServer, isKnownServer, listServers } from '@/src/tixeo/web-session';

const WELCOME_PATH = '/welcome.html';
/** storage.session: each server's session cookies as last seen (src/tixeo/session-watch.ts). */
const SEEN_SESSIONS_KEY = 'seenSessions';
/** storage.session: whether each server's account was signed in, as last checked. */
const SIGNED_IN_KEY = 'signedIn';
/** storage.session: each account's profiles as last read (id and name), for Proton's menu. */
const PROFILES_KEY = 'profiles';
/** storage.session: every account as last checked, for the popup's first paint. */
const LAST_ACCOUNTS_KEY = 'lastAccounts';
/** storage.session: the meetings this extension created (src/tixeo/created-meetings.ts). */
const CREATED_KEY = 'createdMeetings';
/** storage.session: the probes of Proton's page now failing, and since when (src/proton/probes.ts). */
const PROTON_HEALTH_KEY = 'protonHealth';
/** storage.session: the last Tixeo operations, for the popup (src/shared/activity.ts). */
const ACTIVITY_KEY = 'activity';
/** storage.session: the language last seen on a Proton Calendar tab, so the popup aligns with it. */
const PROTON_LANG_KEY = 'protonLang';

// Follows sign-ins and sign-outs on the Tixeo web clients (src/tixeo/session-watch.ts),
// so the badge, the popup and the welcome page change without a click.
// Made in main: WXT runs this module's top level at build time, without a browser.
let sessionWatcher: SessionWatcher;

function makeSessionWatcher(): SessionWatcher {
  return watchSession({
    servers: listServers,
    readCookies: async (server) => {
      try {
        return await browser.cookies.getAll({ url: `https://${server}/meet/` });
      } catch {
        return [];
      }
    },
    onSessionChange: async () => {
      // Nobody asked: the browser's language.
      const all = await accounts(navigator.language);
      await publishAccounts(all.accounts);
    },
    memory: sessionBucket<SeenSessions>(SEEN_SESSIONS_KEY),
  });
}

export default defineBackground(() => {
  sessionWatcher = makeSessionWatcher();

  browser.runtime.onInstalled.addListener(({ reason }) => {
    if (reason === 'install') void browser.tabs.create({ url: browser.runtime.getURL(WELCOME_PATH) });
    // Installed, updated or reloaded: the Proton tabs already open keep the old
    // script, cut from the extension, until reloaded. Give them this one.
    if (reason === 'install' || reason === 'update') void injectIntoStaleCalendarTabs();
  });

  // The keyboard shortcut (manifest `commands`): to the message in the Proton tab in front.
  browser.commands?.onCommand.addListener((command) => {
    if (command === 'focus-message') void focusMessageInFront();
  });

  browser.cookies.onChanged.addListener(({ cookie }) => {
    sessionWatcher.onCookieChanged(cookie);
  });

  browser.storage.onChanged?.addListener((changes, areaName) => {
    if (areaName === 'local' && ('servers' in changes || 'server' in changes)) {
      sessionWatcher.invalidateServers();
    }
  });

  // A server's access granted from the popup: the prompt closed the popup
  // before it could ask for the server to be added. Added here instead, if a
  // page asked for it (`serverAsked`): not a site granted elsewhere.
  browser.permissions.onAdded.addListener(({ origins }) => {
    for (const origin of origins ?? []) {
      const server = serverOfOrigin(origin);
      if (server !== null) void addGranted(server, publishAccounts);
    }
  });

  // sendResponse + `return true` rather than returning a promise: that is the
  // form both Chrome and Firefox accept for an asynchronous answer.
  browser.runtime.onMessage.addListener((message: unknown, sender, sendResponse) => {
    if (!isRequest(message)) return false;
    // Only our own pages and content scripts talk to the background.
    if (sender.id !== browser.runtime.id) return false;
    const extensionOrigin = browser.runtime.getURL('/');
    // Adding or removing a Tixeo server, and reading who is signed in, are only
    // allowed from extension pages (popup, welcome page), never from a content
    // script inside a web page. Everything else only from our own pages or
    // Proton Calendar itself.
    const allowed = PAGES_ONLY.has(message.type)
      ? fromExtensionPage(sender, extensionOrigin)
      : fromExtensionPage(sender, extensionOrigin) || fromProtonCalendar(sender);
    if (!allowed) {
      sendResponse({
        ok: false,
        reason: 'error',
        message: textsFor(message).background.notAllowed,
      });
      return false;
    }
    handle(message, sender).then(sendResponse, (error: unknown) => {
      console.error(`[tixeo] ${message.type} failed:`, error);
      sendResponse({
        ok: false,
        reason: 'error',
        message: textsFor(message).background.unexpected,
        retryable: true,
      });
    });
    return true;
  });
});

/** The language to answer in: the sender's, else the worker's. */
function textsFor(request: Request): Messages {
  return messagesFor(request.lang ?? navigator.language);
}

/**
 * The server a request is for: the main one when it names none, else the one
 * it names, if the user added it. A meeting's server is read from a link in
 * the event's description, which anyone who can write to the event controls:
 * the extension never follows it to a server the user did not add.
 */
async function serverFor(request: Request & { readonly server?: string }): Promise<string | Failure> {
  if (request.server === undefined) return currentServer();
  if (await isKnownServer(request.server)) return request.server;
  return { ok: false, reason: 'error', message: textsFor(request).background.unknownServer(request.server) };
}

interface MessageSender {
  readonly url?: string | undefined;
  readonly tab?: { readonly id?: number | undefined } | undefined;
  readonly frameId?: number | undefined;
}

async function handle(request: Request, sender: MessageSender): Promise<ResponseMap[Request['type']]> {
  const { lang } = request;
  if (fromProtonCalendar(sender) && typeof lang === 'string' && lang !== '') {
    void writeSession(PROTON_LANG_KEY, { lang }).catch(() => {});
  }
  switch (request.type) {
    case 'accounts': {
      const answer = await accounts(lang);
      await noteAccounts(answer.accounts);
      return answer;
    }
    case 'lastAccounts':
      return { ok: true, accounts: await lastAccounts() };
    case 'knownAccounts':
      return { ok: true, accounts: await knownAccounts() };
    case 'addServer': {
      const server = parseServer(request.server);
      if (server === null) return { ok: false, reason: 'error', message: textsFor(request).service.invalidServer };
      return inTurn('servers', async () => {
        const asked = await takeAsked(server);
        // If `permissions.onAdded` already ran for this attempt (consuming `serverAsked`),
        // reuse its outcome instead of re-fetching or failing after permission revocation.
        if (asked === null) {
          const refused = await takeRefusalFor(server);
          if (refused !== null) return { ok: false, reason: 'error', message: refused.message };
          if (await isKnownServer(server)) {
            const cached = await lastAccounts();
            if (cached !== null) return { ok: true, accounts: cached };
            const fresh = await accounts(lang);
            await noteAccounts(fresh.accounts);
            return fresh;
          }
        }
        const answer = await addServerNow(server, lang, publishAccounts);
        await forgetRefusal(server);
        return answer;
      });
    }
    case 'serverRefused':
      return { ok: true, refused: await takeRefusal() };
    case 'serverAsked': {
      const server = parseServer(request.server);
      if (server !== null && server !== DEFAULT_SERVER) {
        if (request.cancel === true) await inTurn('servers', () => clearAsked(server));
        // Queued at once, before the access it announces can be granted.
        else await noteAsked(server, lang);
      }
      return { ok: true };
    }
    case 'protonChecks':
      await updateSession(PROTON_HEALTH_KEY, (stored) => healthAfter(stored, request.checks, new Date().toISOString()));
      for (const check of request.checks) {
        if (!check.ok) console.warn(`[tixeo] Proton has changed: probe « ${check.id} » failing`);
      }
      return { ok: true };
    case 'protonHealth': {
      const stored = await readSession(PROTON_HEALTH_KEY).catch(() => ({}) as Record<string, unknown>);
      const failing = PROBE_IDS.flatMap((id) => {
        const since = stored[id];
        return typeof since === 'string' ? [{ id, since }] : [];
      });
      return { ok: true, failing };
    }
    case 'removeServer': {
      // As the list keeps it (`https://Host/meet/` → `host`); an empty or
      // malformed address names no server, rather than the default one.
      const server = parseServer(request.server);
      if (server === null) return { ok: false, reason: 'error', message: textsFor(request).service.invalidServer };
      return inTurn('servers', async () => {
        const answer = await removeAccount(server, lang);
        // Its host permission goes with it (cloud.tixeo.com's is not optional).
        if (server !== DEFAULT_SERVER) {
          await browser.permissions.remove({ origins: [`https://${server}/*`] }).catch(() => false);
        }
        await forgetRefusal(server);
        await clearAsked(server);
        await forgetSession(server);
        await created.forgetServer(server).catch(() => {});
        await publishAccounts(answer.accounts);
        return answer;
      });
    }
    case 'saveOptions': {
      const server = await serverFor(request);
      if (typeof server !== 'string') return server;
      return saveOptions(server, request.profileId, request.options);
    }
    case 'createMeeting': {
      const server = await serverFor(request);
      if (typeof server !== 'string') return server;
      const answer = await createFromDraft(request.draft, lang, server, request.profileId);
      if (answer.ok && answer.meeting.id !== undefined) await created.note(server, answer.meeting.id).catch(() => {});
      await record('create', answer, server, answer.ok ? answer.meeting.id : undefined, request.draft.subject);
      return await afterCall(server, answer);
    }
    case 'updateMeeting': {
      const server = await serverFor(request);
      if (typeof server !== 'string') return server;
      const answer = await updateFromDraft(request.id, request.draft, request.recurring, lang, server, request.expectedStart);
      await record('update', answer, server, request.id, request.draft.subject);
      return await afterCall(server, answer);
    }
    case 'deleteMeeting': {
      const server = await serverFor(request);
      if (typeof server !== 'string') return server;
      // Only a meeting this extension created: the script's word is not enough.
      if (!(await created.has(server, request.id).catch(() => false))) {
        console.warn(`[tixeo] deleteMeeting refused: ${request.id} was not created by the extension`);
        const refused: Failure = { ok: false, reason: 'error', message: textsFor(request).background.notCreatedHere };
        await record('delete', refused, server, request.id);
        return refused;
      }
      const answer = await deleteById(request.id, request.series === true, lang, server);
      if (answer.ok) await created.forget(server, request.id).catch(() => {});
      await record('delete', answer, server, request.id);
      return await afterCall(server, answer);
    }
    case 'eventDeleted': {
      const server = await serverFor(request);
      if (typeof server !== 'string') return server;
      const answer = await deleteForDeletedEvent(request.id, request.recurring, lang, server, request.eventStart);
      await record('delete', answer, server, request.id);
      return await afterCall(server, answer);
    }
    case 'openSignIn': {
      const server = await serverFor(request);
      if (typeof server !== 'string') return server;
      await browser.tabs.create({ url: await portal(server) });
      return { ok: true };
    }
    case 'openCalendar':
      await openOrFocusCalendar();
      return { ok: true };
    case 'calendarTab': {
      const info = await calendarTabInfo();
      if (info.lang !== undefined) {
        await writeSession(PROTON_LANG_KEY, { lang: info.lang }).catch(() => {});
        return { ok: true, tab: info.tab, lang: info.lang };
      }
      const stored = await readSession(PROTON_LANG_KEY).catch(() => ({}) as Record<string, unknown>);
      const remembered = typeof stored.lang === 'string' && stored.lang !== '' ? stored.lang : undefined;
      return { ok: true, tab: info.tab, ...(remembered === undefined ? {} : { lang: remembered }) };
    }
    case 'reloadCalendar':
      await reloadStaleCalendarTabs();
      await openOrFocusCalendar();
      return { ok: true };
    case 'activity':
      return { ok: true, entries: readJournal((await readSession(ACTIVITY_KEY).catch(() => ({}) as Record<string, unknown>)).list) };
    case 'injectBridge': {
      if (!fromProtonCalendar(sender) || sender.tab?.id === undefined) {
        return { ok: false, reason: 'error', message: textsFor(request).background.notAllowed };
      }
      await injectProtonBridge(sender.tab.id, sender.frameId, request.token);
      return { ok: true };
    }
    default: {
      const unreachable: never = request;
      return {
        ok: false,
        reason: 'error',
        message: textsFor(request).background.unknownRequest(String(unreachable)),
      };
    }
  }
}

/** The failing probes after these checks: a failing one keeps its first date, a working one goes. */
function healthAfter(
  stored: Record<string, unknown>,
  checks: readonly { readonly id: ProbeId; readonly ok: boolean }[],
  now: string,
): Record<string, unknown> {
  const next = { ...stored };
  for (const { id, ok } of checks) {
    if (ok) delete next[id];
    else if (typeof next[id] !== 'string') next[id] = now;
  }
  return next;
}

/** What a Tixeo call says of the account it ran on: signed in if it went through, out if refused so. */
async function afterCall<T extends { ok: boolean; reason?: string }>(server: string, answer: T): Promise<T> {
  if (answer.ok) await noteSignedIn(server, true);
  else if (answer.reason === 'signed-out') await noteSignedIn(server, false);
  return answer;
}

function broadcast(list: readonly AccountStatus[]): void {
  const message: AccountsChanged = { type: 'accountsChanged', accounts: list };
  // Rejects when no extension page is open to hear it: nothing to do then.
  browser.runtime.sendMessage(message).catch(() => {});
}

async function publishAccounts(list: readonly AccountStatus[]): Promise<void> {
  await noteAccounts(list);
  broadcast(list);
}

// ---- What is known of each account ---------------------------------------

async function noteSignedIn(server: string, signedIn: boolean): Promise<void> {
  try {
    await updateSession<Record<string, boolean>>(SIGNED_IN_KEY, (all) => ({ ...all, [server]: signedIn }));
    await syncActionBadge(knownAccounts);
  } catch {
    // Best effort: only the badge and the menu's hint depend on it.
  }
}

async function noteAccount(account: AccountStatus): Promise<void> {
  if (account.server === undefined) return;
  // Not checked (unreachable, too old): it says nothing of the session, the last known state stays.
  if (account.error === undefined) await noteSignedIn(account.server, account.signedIn);
  if (account.profiles !== undefined) {
    const profiles = account.profiles.map(({ id, name }) => ({ id, name }));
    const server = account.server;
    await updateSession(PROFILES_KEY, (all) => ({ ...all, [server]: profiles })).catch(() => {});
  }
  await sessionWatcher.remember(account.server).catch(() => {});
}

async function noteAccounts(list: readonly AccountStatus[]): Promise<void> {
  for (const account of list) await noteAccount(account);
  await writeSession(LAST_ACCOUNTS_KEY, { list }).catch(() => {});
}

async function lastAccounts(): Promise<AccountStatus[] | null> {
  const stored = await readSession(LAST_ACCOUNTS_KEY).catch(() => ({}) as Record<string, unknown>);
  const servers = await listServers();
  const list = stored.list;
  if (!Array.isArray(list)) return null;
  // Only if it still describes the added servers, in their order.
  const known = list as AccountStatus[];
  const same = known.length === servers.length && known.every((account, index) => account.server === servers[index]);
  return same ? known : null;
}

async function knownAccounts(): Promise<KnownAccount[]> {
  const signedIn = await readSession<Record<string, boolean>>(SIGNED_IN_KEY).catch(() => ({}) as Record<string, boolean>);
  const profiles = (await readSession(PROFILES_KEY).catch(() => ({}))) as Record<string, KnownAccount['profiles']>;
  return (await listServers()).map((server) => ({
    server,
    ...(signedIn[server] === undefined ? {} : { signedIn: signedIn[server] }),
    ...(profiles[server] === undefined ? {} : { profiles: profiles[server] }),
  }));
}

/** A removed server: what storage.session still says of it goes too. */
async function forgetSession(server: string): Promise<void> {
  try {
    await updateSession<Record<string, boolean>>(SIGNED_IN_KEY, (all) => {
      const next = { ...all };
      delete next[server];
      return next;
    });
    await updateSession(PROFILES_KEY, (all) => {
      const profiles = { ...all };
      delete profiles[server];
      return profiles;
    });
    await updateSession(ACTIVITY_KEY, (stored) => ({
      list: readJournal(stored.list).filter((entry) => entry.server !== server),
    }));
    await sessionWatcher.forget(server);
    await writeSession(LAST_ACCOUNTS_KEY, {});
    await syncActionBadge(knownAccounts);
  } catch {
    // Best effort: gone with the browser session anyway.
  }
}

/**
 * Notes an operation in the popup's journal (src/shared/activity.ts). Best
 * effort: the operation's answer does not wait on it failing.
 */
async function record(
  operation: ActivityOperation,
  answer: Answer,
  server: string,
  meetingId?: string,
  subject?: string,
): Promise<void> {
  const entry = entryFor(operation, answer, {
    at: Date.now(),
    server,
    ...(meetingId === undefined ? {} : { meetingId }),
    ...(subject === undefined ? {} : { subject }),
  });
  if (entry === null) return;
  try {
    await updateSession(ACTIVITY_KEY, (stored) => ({ list: withEntry(readJournal(stored.list), entry) }));
  } catch {
    // Only the popup's journal depends on it.
  }
}

/** The meetings this extension created, the only ones `deleteMeeting` may cancel. */
const created = createdMeetings(sessionBucket<CreatedMeetings>(CREATED_KEY));
