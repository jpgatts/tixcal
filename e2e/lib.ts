// Helpers of the live checks: the Tixeo API from the signed-in Tixeo tab, the
// extension's service worker, the extension's toasts (a closed shadow root,
// read through CDP), screenshots and a log.

import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { BrowserContext, CDPSession, Page, Worker } from '@playwright/test';
import { OUT, PROTON_URL, TIXEO_URL } from './browser.ts';

mkdirSync(OUT, { recursive: true });
const LOG = resolve(OUT, 'live.log');

export function log(...parts: unknown[]): void {
  const line = `${new Date().toISOString().slice(11, 23)} ${parts.map((p) => (typeof p === 'string' ? p : JSON.stringify(p))).join(' ')}`;
  console.log(line);
  appendFileSync(LOG, `${line}\n`);
}

export function writeOut(name: string, content: string): string {
  const path = resolve(OUT, name);
  writeFileSync(path, content);
  return path;
}

export async function shot(page: Page, name: string): Promise<string> {
  const path = resolve(OUT, `${name}.png`);
  await page.screenshot({ path }).catch(() => undefined);
  return path;
}

export const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));

export async function waitFor<T>(what: string, probe: () => Promise<T | null | undefined | false>, timeoutMs: number, everyMs = 250): Promise<T> {
  const until = Date.now() + timeoutMs;
  for (;;) {
    const value = await probe().catch(() => null);
    if (value !== null && value !== undefined && value !== false) return value as T;
    if (Date.now() > until) throw new Error(`Timeout (${timeoutMs} ms): ${what}`);
    await sleep(everyMs);
  }
}

// ---- Pages --------------------------------------------------------------------

export async function protonPage(context: BrowserContext): Promise<Page> {
  const found = context.pages().find((page) => page.url().startsWith(PROTON_URL));
  if (found !== undefined) return found;
  const page = await context.newPage();
  await page.goto(PROTON_URL);
  return page;
}

export async function tixeoPage(context: BrowserContext): Promise<Page> {
  const found = context.pages().find((page) => page.url().startsWith('https://cloud.tixeo.com/'));
  if (found !== undefined) return found;
  const page = await context.newPage();
  await page.goto(TIXEO_URL);
  return page;
}

// ---- Tixeo API (from the Tixeo tab, with its session) ---------------------------

export interface ApiAnswer {
  status: number;
  body: unknown;
}

/** One call to https://cloud.tixeo.com/meet/services<path>, with the session's XSRF double-submit. */
export async function tixeoApi(context: BrowserContext, method: string, path: string): Promise<ApiAnswer> {
  const page = await tixeoPage(context);
  const cookies = await context.cookies('https://cloud.tixeo.com');
  const xsrf = cookies.find((cookie) => cookie.name === 'XSRF-TOKEN')?.value ?? '';
  return page.evaluate(
    async ({ method, path, xsrf }) => {
      const response = await fetch(`/meet/services${path}`, {
        method,
        headers: { Accept: 'application/json', 'X-XSRF-TOKEN': decodeURIComponent(xsrf) },
        credentials: 'include',
      });
      const text = await response.text();
      let body: unknown = text;
      try {
        body = JSON.parse(text);
      } catch {}
      return { status: response.status, body };
    },
    { method, path, xsrf },
  );
}

export async function tixeoSignedIn(context: BrowserContext): Promise<boolean> {
  const answer = await tixeoApi(context, 'GET', '/users/me').catch(() => null);
  return answer?.status === 200;
}

/** The meeting, or null when Tixeo says it does not exist (404). */
export async function getMeeting(context: BrowserContext, id: string): Promise<Record<string, unknown> | null> {
  const answer = await tixeoApi(context, 'GET', `/meetings/${encodeURIComponent(id)}`);
  if (answer.status === 404) return null;
  if (answer.status !== 200) throw new Error(`GET /meetings/${id}: ${answer.status} ${JSON.stringify(answer.body).slice(0, 200)}`);
  return answer.body as Record<string, unknown>;
}

export interface Occurrence {
  id?: string;
  subject?: string;
  startDateTime?: string;
  duration?: number;
  [key: string]: unknown;
}

/** The upcoming occurrences still attached to a series (as the extension lists them). */
export async function listOccurrences(context: BrowserContext, seriesId: string): Promise<Occurrence[]> {
  const answer = await tixeoApi(
    context,
    'GET',
    `/meetings/actual?showNextRecurring=true&id=${encodeURIComponent(seriesId)}&page=1&perPage=100`,
  );
  if (answer.status !== 200) throw new Error(`occurrences ${seriesId}: ${answer.status}`);
  return ((answer.body as { items?: Occurrence[] }).items ?? []) as Occurrence[];
}

/** Every meeting occurrence between two ISO instants. */
export async function listBetween(context: BrowserContext, after: string, before: string): Promise<Occurrence[]> {
  const query = `showNextRecurring=true&afterDate=${encodeURIComponent(after)}&beforeDate=${encodeURIComponent(before)}&page=1&perPage=100`;
  const answer = await tixeoApi(context, 'GET', `/meetings/actual?${query}`);
  if (answer.status !== 200) throw new Error(`list: ${answer.status}`);
  return ((answer.body as { items?: Occurrence[] }).items ?? []) as Occurrence[];
}

/** Cleanup only. */
export async function deleteMeeting(context: BrowserContext, id: string, all = true): Promise<number> {
  const answer = await tixeoApi(context, 'DELETE', `/meetings/${encodeURIComponent(id)}?sendEmail=false&updateAllAfter=${all}`);
  return answer.status;
}

/** The `umi` of a join link (the API id). */
export function umiOf(text: string | null | undefined): string | null {
  return /[?&]umi=([0-9a-zA-Z]+)/.exec(text ?? '')?.[1] ?? null;
}

// ---- The extension's service worker --------------------------------------------

/** The extension API, as far as the worker-side snippets below use it (they run in the worker, not here). */
declare const chrome: {
  storage: { session: { get(keys: string[]): Promise<Record<string, unknown>> } };
  tabs: {
    query(filter: { url: string }): Promise<{ id?: number; active: boolean }[]>;
    sendMessage(tab: number, message: unknown): Promise<unknown>;
  };
};

export async function serviceWorker(context: BrowserContext): Promise<Worker> {
  const found = context.serviceWorkers().find((worker) => worker.url().startsWith('chrome-extension://'));
  if (found !== undefined) return found;
  return context.waitForEvent('serviceworker', { timeout: 15_000 });
}

export async function sessionStorage(context: BrowserContext, keys: string[]): Promise<Record<string, unknown>> {
  const worker = await serviceWorker(context);
  return worker.evaluate(async (keys) => (await chrome.storage.session.get(keys)) as Record<string, unknown>, keys);
}

/** As the `focus-message` command does: `{type:'focusMessage'}` to the Proton tab in front. */
export async function sendFocusMessage(context: BrowserContext): Promise<string> {
  const worker = await serviceWorker(context);
  return worker.evaluate(async () => {
    const tabs = await chrome.tabs.query({ url: 'https://calendar.proton.me/*' });
    const tab = tabs.find((t) => t.active) ?? tabs[0];
    if (tab?.id === undefined) return 'no tab';
    try {
      await chrome.tabs.sendMessage(tab.id, { type: 'focusMessage' });
      return 'sent';
    } catch (error) {
      return `failed: ${String(error)}`;
    }
  });
}

// ---- The extension's toasts (closed shadow root) --------------------------------

export interface ToastButton {
  text: string;
  x: number;
  y: number;
}

export interface ToastState {
  text: string;
  buttons: ToastButton[];
  /** The focused element inside the shadow root, if any. */
  focused: string | null;
}

const sessions = new WeakMap<Page, CDPSession>();

async function cdp(page: Page): Promise<CDPSession> {
  let session = sessions.get(page);
  if (session === undefined) {
    session = await page.context().newCDPSession(page);
    await session.send('DOM.enable');
    sessions.set(page, session);
  }
  return session;
}

/** Runs `fn` (a function source, `this` = the shadow root) on the closed shadow root of the first match of `selector`. */
export async function inClosedShadow<T>(page: Page, selector: string, fn: string, index = 0): Promise<T | null> {
  const session = await cdp(page);
  const { result } = await session.send('Runtime.evaluate', {
    expression: `document.querySelectorAll(${JSON.stringify(selector)})[${index}] ?? null`,
  });
  if (result.objectId === undefined) return null;
  const { node } = await session.send('DOM.describeNode', { objectId: result.objectId, depth: 1, pierce: true });
  await session.send('Runtime.releaseObject', { objectId: result.objectId });
  const root = node.shadowRoots?.[0];
  if (root === undefined) return null;
  const { object } = await session.send('DOM.resolveNode', { backendNodeId: root.backendNodeId });
  if (object.objectId === undefined) return null;
  const answer = await session.send('Runtime.callFunctionOn', {
    objectId: object.objectId,
    functionDeclaration: fn,
    returnByValue: true,
  });
  await session.send('Runtime.releaseObject', { objectId: object.objectId });
  return (answer.result.value ?? null) as T | null;
}

const READ_TOAST = `function () {
  const parts = [...this.children].filter((e) => e.tagName !== 'STYLE');
  const text = parts.map((e) => e.innerText ?? e.textContent ?? '').join('\\n').replace(/\\s+\\n/g, '\\n').trim();
  const buttons = [...this.querySelectorAll('button')].map((b) => {
    const r = b.getBoundingClientRect();
    return { text: (b.innerText || b.getAttribute('aria-label') || b.title || '').trim(), x: r.x + r.width / 2, y: r.y + r.height / 2 };
  });
  const a = this.activeElement;
  const focused = a ? (a.innerText || a.getAttribute('aria-label') || a.tagName).trim() : null;
  return { text, buttons, focused };
}`;

export async function readToast(page: Page): Promise<ToastState | null> {
  return inClosedShadow<ToastState>(page, '#tixcal-toast-host', READ_TOAST);
}

export async function clickToastButton(page: Page, label: string): Promise<boolean> {
  const toast = await readToast(page);
  const button = toast?.buttons.find((b) => b.text.includes(label));
  if (button === undefined) return false;
  await page.mouse.click(button.x, button.y);
  return true;
}

/** Records every distinct toast text seen, with when, while running. */
export class ToastWatch {
  readonly seen: { at: number; text: string }[] = [];
  private timer: ReturnType<typeof setInterval> | undefined;
  private last = '';
  private busy = false;
  private readonly page: Page;
  constructor(page: Page) {
    this.page = page;
  }
  start(): this {
    this.timer = setInterval(() => {
      if (this.busy) return;
      this.busy = true;
      readToast(this.page)
        .then((toast) => {
          const text = toast?.text ?? '';
          if (text !== this.last) {
            this.last = text;
            if (text !== '') {
              this.seen.push({ at: Date.now(), text });
              log(`  [toast] ${text.replace(/\n/g, ' | ')}`);
            }
          }
        })
        .catch(() => undefined)
        .finally(() => {
          this.busy = false;
        });
    }, 200);
    return this;
  }
  stop(): void {
    if (this.timer !== undefined) clearInterval(this.timer);
  }
  since(at: number): { at: number; text: string }[] {
    return this.seen.filter((entry) => entry.at >= at);
  }
  /** The first toast containing `text` since `at`. */
  find(text: string, at = 0): { at: number; text: string } | undefined {
    return this.seen.find((entry) => entry.at >= at && entry.text.includes(text));
  }
}

// ---- Sign-in -------------------------------------------------------------------

/** Where each sign-in stands, without opening any tab. */
export async function signInStatus(context: BrowserContext): Promise<{ proton: boolean; tixeo: boolean }> {
  const calendar = context.pages().find((page) => page.url().startsWith(PROTON_URL));
  const proton =
    calendar === undefined
      ? false
      : await calendar
          .evaluate(
            () =>
              document.querySelector('input[type=password]') === null &&
              document.querySelector('[data-testid="calendar-view"], .calendar-time-grid, .calendar-row-heading, .calendar-eventcell, main') !== null &&
              /\/u\/\d+/.test(location.pathname),
          )
          .catch(() => false);
  const tixeoTab = context.pages().find((page) => page.url().startsWith('https://cloud.tixeo.com/'));
  const tixeo = tixeoTab === undefined ? false : await tixeoSignedIn(context).catch(() => false);
  return { proton, tixeo };
}

/** Polls every 5 s, up to `timeoutMs`, until both are signed in. */
export async function waitForSignIn(context: BrowserContext, timeoutMs = 15 * 60_000): Promise<void> {
  const until = Date.now() + timeoutMs;
  let last = '';
  for (;;) {
    const status = await signInStatus(context);
    const line = `sign-in: Proton ${status.proton ? 'ok' : 'waiting'}, Tixeo ${status.tixeo ? 'ok' : 'waiting'}`;
    if (line !== last) log(line);
    last = line;
    if (status.proton && status.tixeo) return;
    if (Date.now() > until) throw new Error('Not signed in to both Proton and Tixeo after 15 minutes');
    await sleep(5000);
  }
}
