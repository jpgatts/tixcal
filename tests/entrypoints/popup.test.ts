// @vitest-environment happy-dom

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AccountStatus, ProfileSummary, Request } from '../../src/shared/messages';
import type { AccessKey } from '../../src/tixeo/profile-options';

const POPUP_HTML = readFileSync(resolve(import.meta.dirname, '../../entrypoints/popup/index.html'), 'utf8');
const POPUP_BODY = /<body[^>]*>([\s\S]*)<\/body>/i.exec(POPUP_HTML)?.[1]?.replace(/<script[\s\S]*?<\/script>/gi, '') ?? '';

type MessageListener = (message: unknown, sender: { id?: string; url?: string; tab?: unknown }) => unknown;
type TabUpdatedListener = (tabId: number, change: { status?: string; url?: string }) => void;
type TabRemovedListener = () => void;

const env = vi.hoisted(() => {
  const extId = 'tixcal-test-id';
  const extOrigin = `chrome-extension://${extId}/`;
  const state = {
    sendHandler: null as ((request: Request) => Promise<unknown>) | null,
    addServerHandler: null as ((raw: string, lang: string, existing: readonly string[]) => Promise<unknown>) | null,
    onMessage: null as MessageListener | null,
    onTabUpdated: null as TabUpdatedListener | null,
    onTabRemoved: null as TabRemovedListener | null,
    sent: [] as Request[],
  };
  return {
    state,
    browser: {
      runtime: {
        id: extId,
        getURL: (path: string) => `${extOrigin}${path.replace(/^\//, '')}`,
        getManifest: () => ({ version: '0.1.8' }),
        sendMessage: vi.fn(async (request: Request) => {
          state.sent.push(request);
          if (state.sendHandler !== null) return state.sendHandler(request);
          return { ok: true };
        }),
        onMessage: {
          addListener: vi.fn((listener: MessageListener) => {
            state.onMessage = listener;
          }),
        },
      },
      tabs: {
        create: vi.fn(async () => ({})),
        onUpdated: {
          addListener: vi.fn((listener: TabUpdatedListener) => {
            state.onTabUpdated = listener;
          }),
        },
        onRemoved: {
          addListener: vi.fn((listener: TabRemovedListener) => {
            state.onTabRemoved = listener;
          }),
        },
      },
    },
    addServerFromPage: vi.fn(async (raw: string, lang: string, existing: readonly string[]) => {
      if (state.addServerHandler !== null) return state.addServerHandler(raw, lang, existing);
      return { ok: false, message: 'failed' };
    }),
  };
});

vi.mock('wxt/browser', () => ({ browser: env.browser }));
vi.mock('../../src/shared/server-access', () => ({ addServerFromPage: env.addServerFromPage }));

const KEYS: readonly AccessKey[] = ['pinCode', 'web', 'pstn', 'sip', 'waitingRoomAutoApprove'];

function makeProfile(id: string, selected: readonly AccessKey[], available: readonly AccessKey[] = KEYS): ProfileSummary {
  return Object.freeze({
    id,
    name: 'Default',
    isDefault: true,
    options: Object.freeze(KEYS.map((key) => Object.freeze({ key, available: available.includes(key) }))),
    selected: Object.freeze([...selected]),
  });
}

function makeAccount(server: string, selected: readonly AccessKey[] = ['web', 'pstn']): AccountStatus {
  return Object.freeze({
    signedIn: true,
    server,
    version: '18.2.1',
    username: `user@${server}`,
    fullName: 'Camille Morel',
    profiles: Object.freeze([makeProfile('p1', selected)]),
  });
}

function deferred<T>() {
  let resolvePromise!: (value: T) => void;
  let rejectPromise!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolvePromise = res;
    rejectPromise = rej;
  });
  return { promise, resolve: resolvePromise, reject: rejectPromise };
}

async function flush(): Promise<void> {
  await new Promise((resolvePromise) => setTimeout(resolvePromise, 0));
}

async function loadPopup(handler: (request: Request) => Promise<unknown>): Promise<void> {
  vi.resetModules();
  document.documentElement.lang = 'fr';
  document.body.innerHTML = POPUP_BODY;
  Object.defineProperty(navigator, 'language', { value: 'fr-FR', configurable: true });
  env.state.sent = [];
  env.state.onMessage = null;
  env.state.onTabUpdated = null;
  env.state.onTabRemoved = null;
  env.state.sendHandler = handler;
  env.state.addServerHandler = null;
  await import('../../entrypoints/popup/main');
  await flush();
}

beforeEach(() => {
  vi.clearAllMocks();
});

afterEach(() => {
  vi.useRealTimers();
  document.body.innerHTML = '';
});

describe('popup/main', () => {
  it('does not send duplicate calendarTab or protonHealth requests on startup', async () => {
    const account = makeAccount('cloud.tixeo.com');
    await loadPopup(async (request) => {
      switch (request.type) {
        case 'lastAccounts':
          return { ok: true, accounts: [account] };
        case 'accounts':
          return { ok: true, accounts: [account] };
        case 'calendarTab':
          return { ok: true, tab: 'open' };
        case 'protonHealth':
          return { ok: true, failing: [] };
        case 'activity':
          return { ok: true, entries: [] };
        case 'serverRefused':
          return { ok: true, refused: null };
        default:
          return { ok: true };
      }
    });

    const types = env.state.sent.map((r) => r.type);
    expect(types.filter((t) => t === 'calendarTab')).toHaveLength(1);
    expect(types.filter((t) => t === 'protonHealth')).toHaveLength(1);
    expect(types.filter((t) => t === 'accounts')).toHaveLength(1);
    expect(types.filter((t) => t === 'lastAccounts')).toHaveLength(1);
  });

  it('shows a Retry button when all servers fail and when initial accounts check fails with an empty list', async () => {
    const failedA: AccountStatus = { signedIn: false, server: 'a.tixeo.com', error: 'Serveur A injoignable.' };
    const failedB: AccountStatus = { signedIn: false, server: 'b.tixeo.com', error: 'Serveur B trop ancien.' };
    await loadPopup(async (request) => {
      switch (request.type) {
        case 'lastAccounts':
          return { ok: true, accounts: null };
        case 'accounts':
          return { ok: true, accounts: [failedA, failedB] };
        case 'calendarTab':
          return { ok: true, tab: 'open' };
        case 'protonHealth':
          return { ok: true, failing: [] };
        case 'activity':
          return { ok: true, entries: [] };
        case 'serverRefused':
          return { ok: true, refused: null };
        default:
          return { ok: true };
      }
    });

    const bandAction = document.getElementById('band-action') as HTMLButtonElement;
    expect(bandAction.hidden).toBe(false);
    expect(bandAction.textContent).toBe('Réessayer');
    expect((document.getElementById('recheck') as HTMLButtonElement).hidden).toBe(true);

    // Also verify initial `accounts` error (accounts falls back to []): shows error state + Retry, not "0 accounts / sessions active".
    await loadPopup(async (request) => {
      switch (request.type) {
        case 'lastAccounts':
          return { ok: true, accounts: null };
        case 'accounts':
          return { ok: false, reason: 'error', message: 'Extension indisponible.' };
        case 'calendarTab':
          return { ok: true, tab: 'open' };
        case 'protonHealth':
          return { ok: true, failing: [] };
        case 'activity':
          return { ok: true, entries: [] };
        case 'serverRefused':
          return { ok: true, refused: null };
        default:
          return { ok: true };
      }
    });

    expect(document.getElementById('tixeo-name')?.textContent).toBe('Tixeo');
    expect(document.getElementById('tixeo-state')?.textContent).toBe('serveur indisponible');
    expect(document.getElementById('tixeo-state')?.classList.contains('warn')).toBe(true);
    expect((document.getElementById('band-action') as HTMLButtonElement).hidden).toBe(false);
    expect(document.getElementById('band-action')?.textContent).toBe('Réessayer');
    expect(document.getElementById('error')?.hidden).toBe(false);
  });

  it('keeps checkbox focus in place, never mutates profile.selected, isolates rejections, and reconciles with refresh()', async () => {
    const initial = makeAccount('cloud.tixeo.com', ['web']);
    const firstSave = deferred<{ ok: true } | { ok: false; reason: 'error'; message: string }>();
    const secondSave = deferred<{ ok: true }>();
    const staleRefresh = deferred<{ ok: true; accounts: readonly AccountStatus[] }>();
    let saveCalls = 0;
    let accountsCalls = 0;

    await loadPopup(async (request) => {
      switch (request.type) {
        case 'lastAccounts':
          return { ok: true, accounts: [initial] };
        case 'accounts':
          accountsCalls += 1;
          if (accountsCalls === 1) return { ok: true, accounts: [initial] };
          return staleRefresh.promise;
        case 'saveOptions':
          saveCalls += 1;
          if (saveCalls === 1) return firstSave.promise;
          return secondSave.promise;
        case 'calendarTab':
          return { ok: true, tab: 'open' };
        case 'protonHealth':
          return { ok: true, failing: [] };
        case 'activity':
          return { ok: true, entries: [] };
        case 'serverRefused':
          return { ok: true, refused: null };
        default:
          return { ok: true };
      }
    });

    const pinBox = document.querySelector<HTMLInputElement>('#options-list input[value="pinCode"]') as HTMLInputElement;
    const pstnBox = document.querySelector<HTMLInputElement>('#options-list input[value="pstn"]') as HTMLInputElement;
    expect(pinBox).not.toBeNull();
    pinBox.focus();
    expect(document.activeElement).toBe(pinBox);

    // 1. Toggle pinCode: must not throw on frozen `profile.selected`, must keep exact same focused DOM node.
    pinBox.checked = true;
    pinBox.dispatchEvent(new Event('change'));
    expect(document.activeElement).toBe(pinBox);
    expect(document.querySelector('#options-list input[value="pinCode"]')).toBe(pinBox);
    expect(initial.profiles?.[0]?.selected).toEqual(['web']);

    // 2. While first save is still in flight, start a refresh() (reads stale storage) and also toggle pstn.
    const webBox = document.querySelector<HTMLInputElement>('#options-list input[value="web"]') as HTMLInputElement;
    expect(webBox.disabled).toBe(true); // PIN forces web immediately
    (document.getElementById('recheck') as HTMLButtonElement).click(); // Note: hidden, click invokes refresh via listener!
    pstnBox.focus();
    pstnBox.checked = true;
    pstnBox.dispatchEvent(new Event('change'));
    expect(document.activeElement).toBe(pstnBox);

    // First save rejects (e.g. unexpected failure): serial() must still run the second save!
    firstSave.reject(new Error('boom'));
    await flush();
    expect(saveCalls).toBe(2);

    // Second save succeeds.
    secondSave.resolve({ ok: true });
    await flush();
    expect(document.activeElement).toBe(pstnBox);
    expect(pinBox.checked).toBe(true);
    expect(pstnBox.checked).toBe(true);

    // Now the stale refresh (started before save 2 completed) resolves with OLD `['web']`:
    // it must NOT clobber the user's saved selection!
    staleRefresh.resolve({ ok: true, accounts: [makeAccount('cloud.tixeo.com', ['web'])] });
    await flush();
    expect(pinBox.checked).toBe(true);
    expect(pstnBox.checked).toBe(true);
    expect(document.activeElement).toBe(pstnBox);

    // An accountsChanged broadcast arriving while pstnBox is focused preserves focus on pstnBox.
    env.state.onMessage?.(
      { type: 'accountsChanged', accounts: [makeAccount('cloud.tixeo.com', ['web', 'pinCode', 'pstn'])] },
      { id: 'tixcal-test-id', url: 'chrome-extension://tixcal-test-id/background.js' },
    );
    expect(document.activeElement).toBe(pstnBox);
    expect(pinBox.checked).toBe(true);
    expect(pstnBox.checked).toBe(true);
  });

  it('reverts a failed save to the last confirmed selection and keeps focus', async () => {
    const initial = makeAccount('cloud.tixeo.com', ['web']);
    await loadPopup(async (request) => {
      switch (request.type) {
        case 'lastAccounts':
          return { ok: true, accounts: [initial] };
        case 'accounts':
          return { ok: true, accounts: [initial] };
        case 'saveOptions':
          return { ok: false, reason: 'error', message: 'Quota dépassé.' };
        case 'calendarTab':
          return { ok: true, tab: 'open' };
        case 'protonHealth':
          return { ok: true, failing: [] };
        case 'activity':
          return { ok: true, entries: [] };
        case 'serverRefused':
          return { ok: true, refused: null };
        default:
          return { ok: true };
      }
    });

    const pstnBox = document.querySelector<HTMLInputElement>('#options-list input[value="pstn"]') as HTMLInputElement;
    pstnBox.focus();
    pstnBox.checked = true;
    pstnBox.dispatchEvent(new Event('change'));
    await flush();

    expect(pstnBox.checked).toBe(false);
    expect(document.activeElement).toBe(pstnBox);
    expect(document.getElementById('error')?.hidden).toBe(false);
    expect(document.getElementById('error')?.textContent).toContain('Quota dépassé.');
  });

  it('only re-renders the band on tabs.onUpdated / tabs.onRemoved, preserving account list nodes', async () => {
    vi.useFakeTimers();
    let currentTab: 'absent' | 'open' = 'absent';
    const accountA = makeAccount('cloud.tixeo.com');
    const accountB = makeAccount('test.tixeo.com');

    vi.resetModules();
    document.documentElement.lang = 'fr';
    document.body.innerHTML = POPUP_BODY;
    Object.defineProperty(navigator, 'language', { value: 'fr-FR', configurable: true });
    env.state.sent = [];
    env.state.sendHandler = async (request) => {
      switch (request.type) {
        case 'lastAccounts':
          return { ok: true, accounts: [accountA, accountB] };
        case 'accounts':
          return { ok: true, accounts: [accountA, accountB] };
        case 'calendarTab':
          return { ok: true, tab: currentTab };
        case 'protonHealth':
          return { ok: true, failing: [] };
        case 'activity':
          return { ok: true, entries: [] };
        case 'serverRefused':
          return { ok: true, refused: null };
        default:
          return { ok: true };
      }
    };
    await import('../../entrypoints/popup/main');
    await vi.runAllTimersAsync();

    const firstRow = document.querySelector('#account-list > li');
    expect(firstRow).not.toBeNull();
    expect(document.getElementById('proton-state')?.textContent).toBe('onglet fermé');

    currentTab = 'open';
    env.state.onTabUpdated?.(1, { status: 'complete' });
    await vi.advanceTimersByTimeAsync(350);

    expect(document.getElementById('proton-state')?.textContent).toBe('onglet ouvert');
    // Same DOM node in account-list: not recreated (so an open Popover menu stays open).
    expect(document.querySelector('#account-list > li')).toBe(firstRow);

    currentTab = 'absent';
    env.state.onTabRemoved?.();
    await vi.advanceTimersByTimeAsync(350);

    expect(document.getElementById('proton-state')?.textContent).toBe('onglet fermé');
    expect(document.querySelector('#account-list > li')).toBe(firstRow);
  });

  it('blocks Escape from hiding the server form while addServer is in flight', async () => {
    const account = makeAccount('cloud.tixeo.com');
    const pendingAdd = deferred<{ ok: true; accounts: readonly AccountStatus[] } | { ok: false; message: string }>();

    await loadPopup(async (request) => {
      switch (request.type) {
        case 'lastAccounts':
          return { ok: true, accounts: [account] };
        case 'accounts':
          return { ok: true, accounts: [account] };
        case 'calendarTab':
          return { ok: true, tab: 'open' };
        case 'protonHealth':
          return { ok: true, failing: [] };
        case 'activity':
          return { ok: true, entries: [] };
        case 'serverRefused':
          return { ok: true, refused: null };
        default:
          return { ok: true };
      }
    });
    env.state.addServerHandler = () => pendingAdd.promise;

    const serverToggle = document.getElementById('server-toggle') as HTMLButtonElement;
    const serverPanel = document.getElementById('server-panel') as HTMLElement;
    const serverForm = document.getElementById('server-form') as HTMLFormElement;
    const serverInput = document.getElementById('server') as HTMLInputElement;
    const serverError = document.getElementById('server-error') as HTMLElement;

    serverToggle.click();
    expect(serverPanel.hidden).toBe(false);
    serverInput.value = 'bad.example.com';
    serverForm.dispatchEvent(new Event('submit', { cancelable: true }));

    // Pressing Escape while request is pending must NOT hide the panel.
    serverPanel.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    expect(serverPanel.hidden).toBe(false);

    // Once the request finishes with an error, the error is shown inside the still-open panel.
    pendingAdd.resolve({ ok: false, message: 'Cette adresse ne mène pas à un serveur Tixeo.' });
    await flush();
    expect(serverPanel.hidden).toBe(false);
    expect(serverError.hidden).toBe(false);
    expect(serverError.textContent).toBe('Cette adresse ne mène pas à un serveur Tixeo.');

    // Now Escape closes the panel again.
    serverPanel.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    expect(serverPanel.hidden).toBe(true);
  });

  it('displays « Suppression partielle » for a partial deletion and « Réunion non supprimée » for a skipped deletion', async () => {
    const account = makeAccount('cloud.tixeo.com');
    await loadPopup(async (request) => {
      switch (request.type) {
        case 'lastAccounts':
          return { ok: true, accounts: [account] };
        case 'accounts':
          return { ok: true, accounts: [account] };
        case 'calendarTab':
          return { ok: true, tab: 'open' };
        case 'protonHealth':
          return { ok: true, failing: [] };
        case 'activity':
          return {
            ok: true,
            entries: [
              {
                at: Date.now() - 120_000,
                operation: 'delete',
                outcome: 'partial',
                server: 'cloud.tixeo.com',
                subject: 'Hebdo',
                message: 'Réunion Tixeo en cours conservée\nLes suivantes ont été supprimées.',
              },
              {
                at: Date.now() - 240_000,
                operation: 'delete',
                outcome: 'skipped',
                server: 'cloud.tixeo.com',
                subject: 'Revue mensuelle',
                message: 'Réunion Tixeo non supprimée\nElle est en cours.',
              },
            ],
          };
        case 'serverRefused':
          return { ok: true, refused: null };
        default:
          return { ok: true };
      }
    });

    expect(document.querySelector('#activity-last .last-label')?.textContent).toBe('Suppression partielle');
    expect(document.querySelector('#activity-last .entry-dot')?.getAttribute('data-outcome')).toBe('partial');
    const items = document.querySelectorAll('#activity-list .entry');
    expect(items[0]?.querySelector('.entry-dot')?.getAttribute('data-outcome')).toBe('partial');
    expect(items[0]?.querySelector('.entry-head b')?.textContent).toBe('Suppression partielle');
    expect(items[0]?.querySelector('.entry-time')?.textContent).toContain('2');
    expect(items[0]?.querySelector('.entry-message')?.textContent).toBe('Les suivantes ont été supprimées.');
    expect(items[1]?.querySelector('.entry-dot')?.getAttribute('data-outcome')).toBe('skipped');
    expect(items[1]?.querySelector('.entry-head b')?.textContent).toBe('Réunion non supprimée');
  });

  it('marks forced and locked access options with pills and lock icon while keeping native checkboxes', async () => {
    const account: AccountStatus = Object.freeze({
      signedIn: true,
      server: 'cloud.tixeo.com',
      version: '18.2.1',
      username: 'user@cloud.tixeo.com',
      fullName: 'Camille Morel',
      profiles: Object.freeze([makeProfile('p1', ['pinCode', 'web', 'pstn'], ['pinCode', 'web', 'pstn', 'sip'])]),
    });
    await loadPopup(async (request) => {
      switch (request.type) {
        case 'lastAccounts':
        case 'accounts':
          return { ok: true, accounts: [account] };
        case 'calendarTab':
          return { ok: true, tab: 'open' };
        case 'protonHealth':
          return { ok: true, failing: [] };
        case 'activity':
          return { ok: true, entries: [] };
        case 'serverRefused':
          return { ok: true, refused: null };
        default:
          return { ok: true };
      }
    });

    const webRow = document.querySelector<HTMLLIElement>('#options-list li[data-key="web"]');
    expect(webRow?.classList.contains('forced')).toBe(true);
    expect(webRow?.querySelector('.option-text')?.textContent).toContain('Inclus avec le code PIN');
    expect(webRow?.querySelector<HTMLInputElement>('input')?.disabled).toBe(true);

    const waitingRow = document.querySelector<HTMLLIElement>('#options-list li[data-key="waitingRoomAutoApprove"]');
    expect(waitingRow?.classList.contains('locked')).toBe(true);
    expect(waitingRow?.querySelector('.option-lock svg')).not.toBeNull();
    expect(waitingRow?.querySelector<HTMLInputElement>('input')?.disabled).toBe(true);
  });

  it('offers « Signaler le problème » (GitHub Issues) and mentions independence when Proton changes', async () => {
    const account = makeAccount('cloud.tixeo.com');
    await loadPopup(async (request) => {
      switch (request.type) {
        case 'lastAccounts':
        case 'accounts':
          return { ok: true, accounts: [account] };
        case 'calendarTab':
          return { ok: true, tab: 'open' };
        case 'protonHealth':
          return { ok: true, failing: [{ id: 'menu', since: '2026-12-20T10:00:00.000Z' }] };
        case 'activity':
          return { ok: true, entries: [] };
        case 'serverRefused':
          return { ok: true, refused: null };
        default:
          return { ok: true };
      }
    });

    expect(document.getElementById('say-next')?.textContent).toContain('projet indépendant');
    const reportBtn = document.getElementById('band-secondary') as HTMLButtonElement;
    expect(reportBtn.hidden).toBe(false);
    expect(reportBtn.textContent).toBe('Signaler le problème');
    reportBtn.click();
    await flush();
    expect(env.browser.tabs.create).toHaveBeenCalledWith({
      url: expect.stringContaining('https://github.com/jpgatts/tixcal/issues/new?'),
    });
  });

  it('navigates the account menu with keyboard and confirms server removal inline before calling removeServer', async () => {
    const accountA = makeAccount('cloud.tixeo.com');
    const accountB = makeAccount('test.tixeo.com');
    await loadPopup(async (request) => {
      switch (request.type) {
        case 'lastAccounts':
        case 'accounts':
          return { ok: true, accounts: [accountA, accountB] };
        case 'removeServer':
          return { ok: true, accounts: [accountA] };
        case 'calendarTab':
          return { ok: true, tab: 'open' };
        case 'protonHealth':
          return { ok: true, failing: [] };
        case 'activity':
          return { ok: true, entries: [] };
        case 'serverRefused':
          return { ok: true, refused: null };
        default:
          return { ok: true };
      }
    });

    const rows = document.querySelectorAll<HTMLLIElement>('#account-list > li');
    const secondRow = rows[1] as HTMLLIElement;
    const moreBtn = secondRow.querySelector<HTMLButtonElement>('.more') as HTMLButtonElement;
    const menu = secondRow.querySelector<HTMLDivElement>('.menu') as HTMLDivElement;
    const menuItems = menu.querySelectorAll<HTMLButtonElement>('[role="menuitem"]');
    expect(menuItems).toHaveLength(2);

    // Arrow navigation inside role="menu".
    menuItems[0]?.focus();
    menu.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }));
    expect(document.activeElement).toBe(menuItems[1]);
    menu.dispatchEvent(new KeyboardEvent('keydown', { key: 'Home', bubbles: true, cancelable: true }));
    expect(document.activeElement).toBe(menuItems[0]);
    menu.dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true, cancelable: true }));
    expect(document.activeElement).toBe(menuItems[1]);
    menu.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    expect(document.activeElement).toBe(moreBtn);

    // Clicking Remove opens an inline confirmation instead of calling removeServer immediately.
    menuItems[1]?.click();
    expect(env.state.sent.some((r) => r.type === 'removeServer')).toBe(false);
    const confirmBox = secondRow.querySelector('.account-confirm');
    expect(confirmBox).not.toBeNull();
    expect(confirmBox?.textContent).toContain('test.tixeo.com');

    // Cancel closes the confirmation without removing.
    const cancelBtn = confirmBox?.querySelector<HTMLButtonElement>('.btn.secondary');
    cancelBtn?.click();
    expect(secondRow.querySelector('.account-confirm')).toBeNull();
    expect(env.state.sent.some((r) => r.type === 'removeServer')).toBe(false);

    // Confirming removal calls removeServer.
    menuItems[1]?.click();
    const confirmBtn = secondRow.querySelector<HTMLButtonElement>('.account-confirm .btn.danger');
    confirmBtn?.click();
    await flush();
    expect(env.state.sent.some((r) => r.type === 'removeServer' && r.server === 'test.tixeo.com')).toBe(true);
  });

  it('aligns popup language with Proton Calendar when calendarTab reports another locale', async () => {
    const account = makeAccount('cloud.tixeo.com');
    await loadPopup(async (request) => {
      switch (request.type) {
        case 'lastAccounts':
        case 'accounts':
          return { ok: true, accounts: [account] };
        case 'calendarTab':
          return { ok: true, tab: 'open', lang: 'en-US' };
        case 'protonHealth':
          return { ok: true, failing: [] };
        case 'activity':
          return { ok: true, entries: [] };
        case 'serverRefused':
          return { ok: true, refused: null };
        default:
          return { ok: true };
      }
    });

    expect(document.documentElement.lang).toBe('en');
    expect(document.getElementById('say-title')?.textContent).toBe('Ready to create meetings');
    expect(document.getElementById('options-title')?.textContent).toBe('Access to new meetings');
    expect(document.getElementById('band-action')?.textContent).toBe('Go to Proton Calendar');
  });
});
