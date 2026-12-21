// Proton Calendar tabs: opening/focusing, detecting stale content scripts,
// re-injecting on extension update, and forwarding the keyboard shortcut.

import { browser } from 'wxt/browser';
import type { CalendarTab, FocusMessage, Ping } from '@/src/shared/messages';
import { PROTON_CALENDAR_PATTERN, PROTON_CALENDAR_URL } from './validators';

/** The content script as built (entrypoints/proton.content.ts), injected again into tabs opened before it. */
const CONTENT_SCRIPT_FILE = '/content-scripts/proton.js';
/** The page-world React reader (entrypoints/proton-bridge.ts), injected in Chrome MV3 via `world: 'MAIN'`. */
const BRIDGE_SCRIPT_FILE = '/proton-bridge.js';

interface TabLike {
  readonly id?: number | undefined;
  readonly status?: string | undefined;
  readonly discarded?: boolean | undefined;
}

/** Asks the Proton tab in front, if it is one, to move the focus to the extension's message. */
export async function focusMessageInFront(): Promise<void> {
  try {
    const [tab] = await browser.tabs.query({ active: true, currentWindow: true, url: PROTON_CALENDAR_PATTERN });
    if (tab?.id === undefined) return;
    const message: FocusMessage = { type: 'focusMessage' };
    await browser.tabs.sendMessage(tab.id, message);
  } catch {
    // A tab with no script of this version: nothing to focus.
  }
}

export async function openOrFocusCalendar(): Promise<void> {
  try {
    const existing = await browser.tabs.query({ url: PROTON_CALENDAR_PATTERN });
    const tab = existing.find((candidate) => candidate.id !== undefined);
    if (tab?.id !== undefined) {
      await browser.tabs.update(tab.id, { active: true });
      if (tab.windowId !== undefined && browser.windows !== undefined) {
        await browser.windows.update(tab.windowId, { focused: true });
      }
      return;
    }
  } catch {
    // Fall back to opening a fresh tab if querying tabs is unavailable.
  }
  await browser.tabs.create({ url: PROTON_CALENDAR_URL });
}

async function calendarTabs(): Promise<TabLike[]> {
  const tabs = await browser.tabs.query({ url: PROTON_CALENDAR_PATTERN });
  return tabs.filter((tab) => tab.id !== undefined);
}

/** Whether this version's content script answers in the tab, and the language Proton uses there. */
async function pingTab(tab: TabLike): Promise<{ readonly running: boolean; readonly lang?: string }> {
  // Still loading, or put to sleep by the browser: the script starts with the page.
  if (tab.id === undefined || tab.status === 'loading' || tab.discarded === true) return { running: true };
  try {
    const ping: Ping = { type: 'ping' };
    const answer = (await browser.tabs.sendMessage(tab.id, ping)) as { ok?: unknown; lang?: unknown } | undefined;
    if (answer?.ok !== true) return { running: false };
    return typeof answer.lang === 'string' && answer.lang !== '' ? { running: true, lang: answer.lang } : { running: true };
  } catch {
    // "Receiving end does not exist": no script, or one orphaned by an update.
    return { running: false };
  }
}

async function scriptRuns(tab: TabLike): Promise<boolean> {
  return (await pingTab(tab)).running;
}

export async function calendarTabInfo(): Promise<{ readonly tab: CalendarTab; readonly lang?: string }> {
  let tabs: TabLike[];
  try {
    tabs = await calendarTabs();
  } catch {
    return { tab: 'unknown' };
  }
  if (tabs.length === 0) return { tab: 'absent' };
  const results = await Promise.all(tabs.map(pingTab));
  const lang = results.find((result) => result.lang !== undefined)?.lang;
  return {
    tab: results.some((result) => result.running) ? 'open' : 'stale',
    ...(lang === undefined ? {} : { lang }),
  };
}

export async function calendarTab(): Promise<CalendarTab> {
  return (await calendarTabInfo()).tab;
}

/**
 * Runs this version's content script in a tab where none answers. The old one,
 * if any, stops itself when the new one starts (WXT's ContentScriptContext
 * announces each start; the older context is invalidated and its listeners
 * removed in entrypoints/proton.content.ts).
 */
async function injectContentScript(tabId: number): Promise<boolean> {
  try {
    if (browser.scripting !== undefined) {
      await browser.scripting.executeScript({ target: { tabId }, files: [CONTENT_SCRIPT_FILE] });
    } else {
      // Firefox, MV2.
      await browser.tabs.executeScript(tabId, { file: CONTENT_SCRIPT_FILE });
    }
    return true;
  } catch {
    // A tab showing an error page, or one the browser will not script.
    return false;
  }
}

/** The Proton tabs where no script of this version answers, which are given one. */
export async function injectIntoStaleCalendarTabs(): Promise<void> {
  try {
    for (const tab of await calendarTabs()) {
      if (tab.id !== undefined && !(await scriptRuns(tab))) await injectContentScript(tab.id);
    }
  } catch {
    // Tabs unreadable: the popup still offers to reload them.
  }
}

/** "Reload tab": the script is injected again, and the tab is reloaded only if that fails. */
export async function reloadStaleCalendarTabs(): Promise<void> {
  try {
    for (const tab of await calendarTabs()) {
      if (tab.id === undefined || (await scriptRuns(tab))) continue;
      if ((await injectContentScript(tab.id)) && (await scriptRuns(tab))) continue;
      await browser.tabs.reload(tab.id);
    }
  } catch {
    // Nothing to reload, or tabs unreadable: showing the calendar is what is left.
  }
}

/**
 * Injects the page-world React reader into a Proton Calendar tab/frame via
 * `scripting.executeScript({ world: 'MAIN' })`, avoiding any
 * `web_accessible_resources` exposure in the Chrome manifest or DOM `<script>`
 * injection.
 */
export async function injectProtonBridge(
  tabId: number,
  frameId: number | undefined,
  token: string,
): Promise<boolean> {
  if (browser.scripting === undefined) return false;
  const target = { tabId, ...(frameId === undefined ? {} : { frameIds: [frameId] }) };
  try {
    await browser.scripting.executeScript({ target, world: 'MAIN', files: [BRIDGE_SCRIPT_FILE] });
    // Self-contained function serialized by Chrome into `world: 'MAIN'`: pops
    // and deletes the one-shot registrar planted by `/proton-bridge.js`, then
    // installs the bridge with the per-injection nonce without touching the DOM.
    await browser.scripting.executeScript({
      target,
      world: 'MAIN',
      args: [token],
      func: (nonce: string) => {
        const key = Symbol.for('tixcal.protonBridgeInit');
        const store = globalThis as Record<symbol, unknown>;
        const init = store[key];
        delete store[key];
        if (typeof init === 'function') (init as (value: string) => void)(nonce);
      },
    });
    return true;
  } catch {
    return false;
  }
}
