import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fr } from '../../src/shared/i18n';
import { serverAskedKey } from '../../src/tixeo/granted-servers';

type MessageListener = (
  message: unknown,
  sender: { id?: string; url?: string; tab?: unknown },
  sendResponse: (response: unknown) => void,
) => boolean | undefined;

type PermissionsAddedListener = (permissions: { origins?: string[] }) => void;
type CookieChangedListener = (changeInfo: { cookie: { name: string; value: string; domain: string; secure?: boolean; storeId?: string } }) => void;
type StorageChangedListener = (changes: Record<string, unknown>, areaName: string) => void;

const EXT_ID = 'tixcal-test-id';
const EXT_ORIGIN = `chrome-extension://${EXT_ID}/`;

const runtime = vi.hoisted(() => {
  const sessionStore = new Map<string, unknown>();
  const state = {
    onMessage: null as MessageListener | null,
    onPermissionsAdded: null as PermissionsAddedListener | null,
    onCookieChanged: null as CookieChangedListener | null,
    onStorageChanged: null as StorageChangedListener | null,
    sessionStore,
    knownServers: ['cloud.tixeo.com'] as string[],
  };
  return {
    state,
    browser: {
      runtime: {
        id: 'tixcal-test-id',
        getURL: (path: string) => `chrome-extension://tixcal-test-id${path.startsWith('/') ? path : `/${path}`}`,
        onInstalled: { addListener: vi.fn() },
        onMessage: {
          addListener: vi.fn((listener: MessageListener) => {
            state.onMessage = listener;
          }),
        },
        sendMessage: vi.fn(async () => undefined),
      },
      commands: { onCommand: { addListener: vi.fn() } },
      cookies: {
        onChanged: {
          addListener: vi.fn((listener: CookieChangedListener) => {
            state.onCookieChanged = listener;
          }),
        },
        getAll: vi.fn(async () => [] as unknown[]),
      },
      permissions: {
        onAdded: {
          addListener: vi.fn((listener: PermissionsAddedListener) => {
            state.onPermissionsAdded = listener;
          }),
        },
        contains: vi.fn(async () => true),
        remove: vi.fn(async () => true),
      },
      storage: {
        onChanged: {
          addListener: vi.fn((listener: StorageChangedListener) => {
            state.onStorageChanged = listener;
          }),
        },
        session: {
          get: vi.fn(async (key: string) => (sessionStore.has(key) ? { [key]: structuredClone(sessionStore.get(key)) } : {})),
          set: vi.fn(async (items: Record<string, unknown>) => {
            for (const [key, value] of Object.entries(items)) sessionStore.set(key, structuredClone(value));
          }),
          remove: vi.fn(async (key: string) => {
            sessionStore.delete(key);
          }),
        },
        local: {
          get: vi.fn(async () => ({})),
          set: vi.fn(async () => undefined),
          remove: vi.fn(async () => undefined),
        },
      },
      tabs: {
        query: vi.fn(async () => []),
        create: vi.fn(async () => ({})),
        update: vi.fn(async () => ({})),
        sendMessage: vi.fn(async () => undefined),
        reload: vi.fn(async () => undefined),
      },
      scripting: {
        executeScript: vi.fn(async (_injection: unknown) => []),
      },
      action: {
        setBadgeText: vi.fn(async () => undefined),
        setBadgeBackgroundColor: vi.fn(async () => undefined),
        setBadgeTextColor: vi.fn(async () => undefined),
        setTitle: vi.fn(async () => undefined),
      },
    },
  };
});

const serviceMocks = vi.hoisted(() => ({
  accounts: vi.fn(async () => ({ ok: true as const, accounts: [] as unknown[] })),
  addAccount: vi.fn(),
  createFromDraft: vi.fn(),
  deleteById: vi.fn(),
  deleteForDeletedEvent: vi.fn(),
  portal: vi.fn(),
  removeAccount: vi.fn(),
  saveOptions: vi.fn(),
  status: vi.fn(),
  updateFromDraft: vi.fn(),
}));

const webSessionMocks = vi.hoisted(() => ({
  currentServer: vi.fn(async () => runtime.state.knownServers[0] ?? 'cloud.tixeo.com'),
  isKnownServer: vi.fn(async (server: string) => runtime.state.knownServers.includes(server)),
  listServers: vi.fn(async () => [...runtime.state.knownServers]),
}));

vi.mock('wxt/browser', () => ({ browser: runtime.browser }));
vi.mock('@/src/tixeo/service', () => serviceMocks);
vi.mock('@/src/tixeo/web-session', () => webSessionMocks);

vi.stubGlobal('defineBackground', (main: () => void) => main);
vi.stubGlobal('navigator', { language: 'fr-FR' });

const { default: startBackground } = await import('../../entrypoints/background');
(startBackground as unknown as () => void)();

function dispatchMessage(
  message: unknown,
  sender: { id?: string; url?: string; tab?: unknown },
): { keptOpen: boolean | undefined; reply: Promise<unknown>; respondedSync: boolean } {
  const listener = runtime.state.onMessage;
  if (listener === null) throw new Error('onMessage listener not registered');
  let respondedSync = false;
  let resolveReply!: (value: unknown) => void;
  const reply = new Promise<unknown>((resolve) => {
    resolveReply = resolve;
  });
  const keptOpen = listener(message, sender, (response) => {
    respondedSync = true;
    resolveReply(response);
  });
  return { keptOpen, reply, respondedSync };
}

beforeEach(() => {
  vi.clearAllMocks();
  runtime.state.sessionStore.clear();
  runtime.state.knownServers = ['cloud.tixeo.com'];
  runtime.browser.permissions.contains.mockResolvedValue(true);
  runtime.browser.permissions.remove.mockResolvedValue(true);
  serviceMocks.accounts.mockResolvedValue({ ok: true as const, accounts: [] });
});

describe('background message trust boundaries', () => {
  const protonSender = { id: EXT_ID, url: 'https://calendar.proton.me/u/0/r', tab: { id: 1 } };
  const popupSender = { id: EXT_ID, url: `${EXT_ORIGIN}popup.html` };
  const welcomeSender = { id: EXT_ID, url: `${EXT_ORIGIN}welcome.html`, tab: { id: 2 } };

  it('refuses accounts and openCalendar from a content script with notAllowed', async () => {
    for (const message of [
      { type: 'accounts', lang: 'fr' },
      { type: 'openCalendar', lang: 'fr' },
    ]) {
      const { keptOpen, reply, respondedSync } = dispatchMessage(message, protonSender);
      expect(keptOpen).toBe(false);
      expect(respondedSync).toBe(true);
      await expect(reply).resolves.toEqual({
        ok: false,
        reason: 'error',
        message: fr.background.notAllowed,
      });
    }
    expect(serviceMocks.accounts).not.toHaveBeenCalled();
    expect(runtime.browser.tabs.create).not.toHaveBeenCalled();
  });

  it('allows accounts and openCalendar from extension pages (popup and welcome)', async () => {
    const fromPopup = dispatchMessage({ type: 'accounts', lang: 'fr' }, popupSender);
    expect(fromPopup.keptOpen).toBe(true);
    await expect(fromPopup.reply).resolves.toEqual({ ok: true, accounts: [] });

    const fromWelcome = dispatchMessage({ type: 'openCalendar', lang: 'fr' }, welcomeSender);
    expect(fromWelcome.keptOpen).toBe(true);
    await expect(fromWelcome.reply).resolves.toEqual({ ok: true });
  });

  it('refuses non-PAGES_ONLY requests from third-party origins or missing sender.url', async () => {
    const untrustedSenders = [
      { id: EXT_ID, url: 'https://evil.example/calendar', tab: { id: 3 } },
      { id: EXT_ID, url: 'https://calendar.proton.me.evil.example/u/0/r', tab: { id: 4 } },
      { id: EXT_ID, url: 'http://calendar.proton.me/u/0/r', tab: { id: 5 } },
      { id: EXT_ID },
    ];
    for (const sender of untrustedSenders) {
      const { keptOpen, reply, respondedSync } = dispatchMessage({ type: 'knownAccounts', lang: 'fr' }, sender);
      expect(keptOpen).toBe(false);
      expect(respondedSync).toBe(true);
      await expect(reply).resolves.toEqual({
        ok: false,
        reason: 'error',
        message: fr.background.notAllowed,
      });
    }
  });

  it('allows Proton Calendar content script on content-script messages', async () => {
    const { keptOpen, reply } = dispatchMessage({ type: 'knownAccounts', lang: 'fr' }, protonSender);
    expect(keptOpen).toBe(true);
    await expect(reply).resolves.toEqual({ ok: true, accounts: [{ server: 'cloud.tixeo.com' }] });
  });

  it('ignores messages from another extension id', () => {
    const { keptOpen, respondedSync } = dispatchMessage(
      { type: 'knownAccounts', lang: 'fr' },
      { id: 'other-extension', url: 'https://calendar.proton.me/u/0/r' },
    );
    expect(keptOpen).toBe(false);
    expect(respondedSync).toBe(false);
  });

  it('rejects path-traversal and malformed meeting ids in isRequest', () => {
    const draft = {
      subject: 'Sync',
      startDate: '2026-12-16T10:00:00.000Z',
      durationMinutes: 30,
      timeZone: 'Europe/Paris',
      attendeesEmails: [],
    };
    for (const badId of ['', '.', '..', '../users/me', 'a/b?c', 'id\nnewline']) {
      for (const message of [
        { type: 'deleteMeeting', id: badId },
        { type: 'eventDeleted', id: badId },
        { type: 'updateMeeting', id: badId, draft },
      ]) {
        const { keptOpen, respondedSync } = dispatchMessage(message, protonSender);
        expect(keptOpen, JSON.stringify(message)).toBe(false);
        expect(respondedSync, JSON.stringify(message)).toBe(false);
      }
    }
  });

  it('rejects drafts with an unparseable startDate in isRequest', () => {
    const badDraft = {
      subject: 'Sync',
      startDate: 'not-a-date',
      durationMinutes: 30,
      timeZone: 'Europe/Paris',
      attendeesEmails: [],
    };
    for (const message of [
      { type: 'createMeeting', draft: badDraft },
      { type: 'updateMeeting', id: '00000000000000000000000000000001', draft: badDraft },
    ]) {
      const { keptOpen, respondedSync } = dispatchMessage(message, protonSender);
      expect(keptOpen).toBe(false);
      expect(respondedSync).toBe(false);
    }
  });
});

describe('background server serialization, permissions.onAdded sync, and MV3 hardening', () => {
  const popupSender = { id: EXT_ID, url: `${EXT_ORIGIN}popup.html` };
  const protonSender = { id: EXT_ID, url: 'https://calendar.proton.me/u/0/r', tab: { id: 1 } };

  it('normalizes request.server in addServer before addAccount and permissions.remove', async () => {
    serviceMocks.addAccount.mockResolvedValueOnce({ ok: false, reason: 'error', message: fr.service.noApi });
    const { reply } = dispatchMessage({ type: 'addServer', server: 'https://Bad.Host.Example/meet/', lang: 'fr' }, popupSender);
    await expect(reply).resolves.toEqual({ ok: false, reason: 'error', message: fr.service.noApi });
    expect(serviceMocks.addAccount).toHaveBeenCalledWith('bad.host.example', 'fr');
    expect(runtime.browser.permissions.remove).toHaveBeenCalledWith({ origins: ['https://bad.host.example/*'] });
  });

  it('serializes removeServer with addServer inside the servers turn', async () => {
    const order: string[] = [];
    let releaseAdd!: () => void;
    serviceMocks.addAccount.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          order.push('add:start');
          releaseAdd = () => {
            runtime.state.knownServers = ['cloud.tixeo.com', 'race.tixeo.example'];
            order.push('add:end');
            resolve({
              ok: true,
              accounts: [
                { signedIn: true, server: 'cloud.tixeo.com' },
                { signedIn: false, server: 'race.tixeo.example' },
              ],
            });
          };
        }),
    );
    serviceMocks.removeAccount.mockImplementationOnce(async () => {
      order.push('remove:start');
      runtime.state.knownServers = ['cloud.tixeo.com'];
      order.push('remove:end');
      return { ok: true, accounts: [{ signedIn: true, server: 'cloud.tixeo.com' }] };
    });

    const adding = dispatchMessage({ type: 'addServer', server: 'race.tixeo.example', lang: 'fr' }, popupSender).reply;
    const removing = dispatchMessage({ type: 'removeServer', server: 'race.tixeo.example', lang: 'fr' }, popupSender).reply;
    await vi.waitFor(() => expect(order).toEqual(['add:start']));
    releaseAdd();
    await Promise.all([adding, removing]);

    expect(order).toEqual(['add:start', 'add:end', 'remove:start', 'remove:end']);
    expect(runtime.state.knownServers).toEqual(['cloud.tixeo.com']);
  });

  it('reuses addGranted noApi refusal in addServer without re-fetching or leaking to serverRefused', async () => {
    // Simulate welcome.html writing serverAsked directly to storage.session before permissions.request.
    runtime.state.sessionStore.set(serverAskedKey('not-tixeo.example'), { at: Date.now(), lang: 'en' });
    serviceMocks.addAccount.mockResolvedValueOnce({ ok: false, reason: 'error', message: 'Not a Tixeo server' });

    // permissions.onAdded fires BEFORE welcome.html sends addServer.
    runtime.state.onPermissionsAdded?.({ origins: ['https://not-tixeo.example/*'] });
    await vi.waitFor(() => expect(runtime.browser.permissions.remove).toHaveBeenCalledWith({ origins: ['https://not-tixeo.example/*'] }));

    // Now welcome.html sends addServer: it must get the exact refusal from addGranted without re-calling addAccount.
    const { reply } = dispatchMessage({ type: 'addServer', server: 'not-tixeo.example', lang: 'en' }, popupSender);
    await expect(reply).resolves.toEqual({ ok: false, reason: 'error', message: 'Not a Tixeo server' });
    expect(serviceMocks.addAccount).toHaveBeenCalledTimes(1);
    expect(serviceMocks.addAccount).toHaveBeenCalledWith('not-tixeo.example', 'en');

    // Consumed by the open page: next popup's serverRefused gets null.
    const refusedReply = dispatchMessage({ type: 'serverRefused', lang: 'en' }, popupSender).reply;
    await expect(refusedReply).resolves.toEqual({ ok: true, refused: null });
  });

  it('reuses addGranted success in addServer without calling addAccount or broadcast twice', async () => {
    const accountsAfter = [
      { signedIn: true, server: 'cloud.tixeo.com' },
      { signedIn: false, server: 'corp.tixeo.example' },
    ];
    runtime.state.sessionStore.set(serverAskedKey('corp.tixeo.example'), { at: Date.now(), lang: 'fr' });
    serviceMocks.addAccount.mockImplementationOnce(async () => {
      runtime.state.knownServers = ['cloud.tixeo.com', 'corp.tixeo.example'];
      return { ok: true, accounts: accountsAfter };
    });

    runtime.state.onPermissionsAdded?.({ origins: ['https://corp.tixeo.example/*'] });
    await vi.waitFor(() => expect(runtime.browser.runtime.sendMessage).toHaveBeenCalledTimes(1));

    const { reply } = dispatchMessage({ type: 'addServer', server: 'corp.tixeo.example', lang: 'fr' }, popupSender);
    await expect(reply).resolves.toEqual({ ok: true, accounts: accountsAfter });
    expect(serviceMocks.addAccount).toHaveBeenCalledTimes(1);
    expect(serviceMocks.accounts).not.toHaveBeenCalled();
    expect(runtime.browser.runtime.sendMessage).toHaveBeenCalledTimes(1);
  });

  it('disarms serverAsked when cancelled so a later manual grant does not add the server', async () => {
    await dispatchMessage({ type: 'serverAsked', server: 'manual.tixeo.example', lang: 'fr' }, popupSender).reply;
    await dispatchMessage({ type: 'serverAsked', server: 'manual.tixeo.example', cancel: true, lang: 'fr' }, popupSender).reply;

    runtime.state.onPermissionsAdded?.({ origins: ['https://manual.tixeo.example/*'] });
    // Flush microtasks through the servers queue via serverRefused.
    await dispatchMessage({ type: 'serverRefused', lang: 'fr' }, popupSender).reply;
    expect(serviceMocks.addAccount).not.toHaveBeenCalled();
  });

  it('awaits afterCall before resolving createMeeting so signedIn is persisted before response', async () => {
    const draft = {
      subject: 'Sync',
      startDate: '2026-12-16T10:00:00.000Z',
      durationMinutes: 30,
      timeZone: 'Europe/Paris',
      attendeesEmails: [],
    };
    serviceMocks.createFromDraft.mockResolvedValueOnce({
      ok: true,
      meeting: { id: 'm1', url: 'https://cloud.tixeo.com/meet/meeting/join?umi=00000000000000000000000000000001' },
    });

    const { reply } = dispatchMessage({ type: 'createMeeting', draft, lang: 'fr' }, protonSender);
    await expect(reply).resolves.toMatchObject({ ok: true });
    // Immediately upon reply resolution, storage.session already holds signedIn['cloud.tixeo.com'] === true.
    expect(runtime.state.sessionStore.get('signedIn')).toEqual({ 'cloud.tixeo.com': true });
  });

  it('purges a removed server’s entries from the activity journal while keeping other servers', async () => {
    runtime.state.knownServers = ['cloud.tixeo.com', 'old.tixeo.example'];
    runtime.state.sessionStore.set('activity', {
      list: [
        { at: 2000, operation: 'create', outcome: 'done', server: 'old.tixeo.example', subject: 'Secret' },
        { at: 1000, operation: 'create', outcome: 'done', server: 'cloud.tixeo.com', subject: 'Public' },
      ],
    });
    serviceMocks.removeAccount.mockImplementationOnce(async () => {
      runtime.state.knownServers = ['cloud.tixeo.com'];
      return { ok: true, accounts: [{ signedIn: true, server: 'cloud.tixeo.com' }] };
    });

    await dispatchMessage({ type: 'removeServer', server: 'old.tixeo.example', lang: 'fr' }, popupSender).reply;
    const activityReply = await dispatchMessage({ type: 'activity', lang: 'fr' }, popupSender).reply;
    expect(activityReply).toEqual({
      ok: true,
      entries: [{ at: 1000, operation: 'create', outcome: 'done', server: 'cloud.tixeo.com', subject: 'Public' }],
    });
  });

  it('checks accounts once on cookie session change without calling status() redundantly', async () => {
    vi.useFakeTimers();
    try {
      const updated = [{ signedIn: true, server: 'cloud.tixeo.com', username: 'alice@example.com' }];
      serviceMocks.accounts.mockResolvedValueOnce({ ok: true, accounts: updated });
      runtime.browser.cookies.getAll.mockResolvedValueOnce([
        { name: 'SESSION', value: 's-new', domain: 'cloud.tixeo.com', secure: true, storeId: '0' },
      ]);

      runtime.state.onCookieChanged?.({
        cookie: {
          name: 'SESSION',
          value: 's-new',
          domain: 'cloud.tixeo.com',
          secure: true,
          storeId: '0',
        },
      });
      await vi.advanceTimersByTimeAsync(1600);
      vi.useRealTimers();

      await vi.waitFor(() => {
        expect(runtime.browser.runtime.sendMessage).toHaveBeenCalledWith({ type: 'accountsChanged', accounts: updated });
      });
      expect(serviceMocks.status).not.toHaveBeenCalled();
      expect(serviceMocks.accounts).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('injects proton-bridge in world: MAIN only for Proton Calendar tabs with a valid 32-hex nonce', async () => {
    const token = '0123456789abcdef0123456789abcdef';
    // Malformed tokens are rejected at validation time.
    for (const badToken of ['', 'short', 'Z'.repeat(32), `${token}0`, 123]) {
      const { keptOpen } = dispatchMessage(
        { type: 'injectBridge', token: badToken, lang: 'fr' },
        { id: EXT_ID, url: 'https://calendar.proton.me/u/0/r', tab: { id: 7 } },
      );
      expect(keptOpen).toBe(false);
    }
    // Extension pages (not a Proton tab) are refused.
    const fromPopup = dispatchMessage({ type: 'injectBridge', token, lang: 'fr' }, popupSender);
    await expect(fromPopup.reply).resolves.toEqual({
      ok: false,
      reason: 'error',
      message: fr.background.notAllowed,
    });
    expect(runtime.browser.scripting.executeScript).not.toHaveBeenCalled();

    // Valid Proton Calendar tab + frameId triggers world: 'MAIN' file + one-shot initializer.
    const fromProton = dispatchMessage(
      { type: 'injectBridge', token, lang: 'fr' },
      { id: EXT_ID, url: 'https://calendar.proton.me/u/0/r', tab: { id: 42 }, frameId: 0 } as {
        id: string;
        url: string;
        tab: { id: number };
      },
    );
    await expect(fromProton.reply).resolves.toEqual({ ok: true });
    expect(runtime.browser.scripting.executeScript).toHaveBeenCalledTimes(2);
    expect(runtime.browser.scripting.executeScript).toHaveBeenNthCalledWith(1, {
      target: { tabId: 42, frameIds: [0] },
      world: 'MAIN',
      files: ['/proton-bridge.js'],
    });
    const secondCall = runtime.browser.scripting.executeScript.mock.calls[1]?.[0] as {
      target: { tabId: number; frameIds?: number[] };
      world: string;
      args: [string];
      func: (nonce: string) => void;
    };
    expect(secondCall.target).toEqual({ tabId: 42, frameIds: [0] });
    expect(secondCall.world).toBe('MAIN');
    expect(secondCall.args).toEqual([token]);

    // Executing the serialized initializer pops and deletes the one-shot slot.
    const init = vi.fn();
    const key = Symbol.for('tixcal.protonBridgeInit');
    (globalThis as Record<symbol, unknown>)[key] = init;
    secondCall.func(token);
    expect(init).toHaveBeenCalledWith(token);
    expect(key in globalThis).toBe(false);
  });
});
