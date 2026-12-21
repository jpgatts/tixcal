// @vitest-environment happy-dom

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AccountStatus, Request } from '../../src/shared/messages';

const WELCOME_HTML = readFileSync(resolve(import.meta.dirname, '../../entrypoints/welcome/index.html'), 'utf8');
const WELCOME_BODY = /<body[^>]*>([\s\S]*)<\/body>/i.exec(WELCOME_HTML)?.[1]?.replace(/<script[\s\S]*?<\/script>/gi, '') ?? '';

type MessageListener = (message: unknown, sender: { id?: string; url?: string; tab?: unknown }) => unknown;

const EXT_ID = 'tixcal-test-id';
const EXT_ORIGIN = `chrome-extension://${EXT_ID}/`;

const env = vi.hoisted(() => {
  const extId = 'tixcal-test-id';
  const extOrigin = `chrome-extension://${extId}/`;
  const state = {
    sendHandler: null as ((request: Request) => Promise<unknown>) | null,
    addServerHandler: null as ((raw: string, lang: string, existing: readonly string[]) => Promise<unknown>) | null,
    onMessage: null as MessageListener | null,
  };
  return {
    state,
    browser: {
      runtime: {
        id: extId,
        getURL: (path: string) => `${extOrigin}${path.replace(/^\//, '')}`,
        sendMessage: vi.fn(async (request: Request) => {
          if (state.sendHandler !== null) return state.sendHandler(request);
          return { ok: true };
        }),
        onMessage: {
          addListener: vi.fn((listener: MessageListener) => {
            state.onMessage = listener;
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

function deferred<T>() {
  let resolvePromise!: (value: T) => void;
  const promise = new Promise<T>((res) => {
    resolvePromise = res;
  });
  return { promise, resolve: resolvePromise };
}

async function flush(): Promise<void> {
  await new Promise((resolvePromise) => setTimeout(resolvePromise, 0));
}

async function loadWelcome(handler: (request: Request) => Promise<unknown>): Promise<void> {
  vi.resetModules();
  document.documentElement.lang = 'fr';
  document.body.innerHTML = WELCOME_BODY;
  Object.defineProperty(navigator, 'language', { value: 'fr-FR', configurable: true });
  env.state.onMessage = null;
  env.state.sendHandler = handler;
  env.state.addServerHandler = null;
  await import('../../entrypoints/welcome/main');
}

beforeEach(() => {
  vi.clearAllMocks();
});

afterEach(() => {
  document.body.innerHTML = '';
});

describe('welcome/main', () => {
  it('re-schedules refresh() when visibilitychange fires while a check is already in progress', async () => {
    const first = deferred<{ ok: true; accounts: readonly AccountStatus[] }>();
    const second = deferred<{ ok: true; accounts: readonly AccountStatus[] }>();
    let calls = 0;

    await loadWelcome(async (request) => {
      if (request.type === 'accounts') {
        calls += 1;
        return calls === 1 ? first.promise : second.promise;
      }
      return { ok: true };
    });

    expect(calls).toBe(1);

    // User returns to the welcome tab while the first check is still running.
    Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true });
    document.dispatchEvent(new Event('visibilitychange'));
    expect(calls).toBe(1);

    // Once the first check finishes (stale signed-out), the queued recheck starts immediately.
    first.resolve({ ok: true, accounts: [{ signedIn: false, server: 'cloud.tixeo.com' }] });
    await flush();
    expect(calls).toBe(2);

    second.resolve({
      ok: true,
      accounts: [{ signedIn: true, server: 'cloud.tixeo.com', fullName: 'Camille Morel' }],
    });
    await flush();
    expect(document.getElementById('step')?.dataset.state).toBe('done');
  });

  it('hides errorBox when accountsChanged arrives from the background', async () => {
    await loadWelcome(async (request) => {
      if (request.type === 'accounts') return { ok: false, reason: 'error', message: 'Réseau coupé.' };
      return { ok: true };
    });
    await flush();

    const errorBox = document.getElementById('error') as HTMLElement;
    expect(errorBox.hidden).toBe(false);
    expect(errorBox.textContent).toBe('Réseau coupé.');

    env.state.onMessage?.(
      {
        type: 'accountsChanged',
        accounts: [{ signedIn: true, server: 'cloud.tixeo.com', fullName: 'Camille Morel' }],
      },
      { id: EXT_ID, url: `${EXT_ORIGIN}background.js` },
    );

    expect(errorBox.hidden).toBe(true);
    expect(document.getElementById('step')?.dataset.state).toBe('done');
  });

  it('blocks Escape from hiding the server form while addServer is in flight', async () => {
    const pendingAdd = deferred<{ ok: false; message: string }>();
    await loadWelcome(async (request) => {
      if (request.type === 'accounts') return { ok: true, accounts: [{ signedIn: false, server: 'cloud.tixeo.com' }] };
      return { ok: true };
    });
    await flush();
    env.state.addServerHandler = () => pendingAdd.promise;

    const serverToggle = document.getElementById('server-toggle') as HTMLButtonElement;
    const serverForm = document.getElementById('server-form') as HTMLFormElement;
    const serverInput = document.getElementById('server') as HTMLInputElement;
    const serverError = document.getElementById('server-error') as HTMLElement;

    serverToggle.click();
    expect(serverForm.hidden).toBe(false);
    serverInput.value = 'nope.example.com';
    serverForm.dispatchEvent(new Event('submit', { cancelable: true }));

    serverForm.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    expect(serverForm.hidden).toBe(false);

    pendingAdd.resolve({ ok: false, message: 'Pas un serveur Tixeo.' });
    await flush();
    expect(serverForm.hidden).toBe(false);
    expect(serverError.hidden).toBe(false);

    serverForm.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    expect(serverForm.hidden).toBe(true);
  });

  it('formats keyboard shortcuts as <kbd> and updates the header status badge', async () => {
    await loadWelcome(async (request) => {
      if (request.type === 'accounts') {
        return { ok: true, accounts: [{ signedIn: false, server: 'cloud.tixeo.com', version: '18.2.1' }] };
      }
      return { ok: true };
    });
    await flush();

    const kbds = [...document.querySelectorAll('#tip-text kbd')].map((node) => node.textContent);
    expect(kbds).toEqual(['Alt+Maj+M', '⌥⇧M', 'Échap']);

    const badge = document.getElementById('top-badge') as HTMLElement;
    expect(badge.hidden).toBe(false);
    expect(badge.dataset.state).toBe('out');
    expect(document.getElementById('top-badge-text')?.textContent).toBe('connexion requise');

    env.state.onMessage?.(
      {
        type: 'accountsChanged',
        accounts: [{ signedIn: true, server: 'cloud.tixeo.com', version: '18.2.1', fullName: 'Camille Morel' }],
      },
      { id: EXT_ID, url: `${EXT_ORIGIN}background.js` },
    );

    expect(badge.dataset.state).toBe('ready');
    expect(document.getElementById('top-badge-text')?.textContent).toBe('cloud.tixeo.com · 18.2.1');
  });

  it('names each server on multi-server sign-in buttons and shows « Non connecté » before clicking', async () => {
    await loadWelcome(async (request) => {
      if (request.type === 'accounts') {
        return {
          ok: true,
          accounts: [
            { signedIn: false, server: 'cloud.tixeo.com' },
            { signedIn: false, server: 'test.tixeo.com' },
          ],
        };
      }
      return { ok: true };
    });
    await flush();

    const lines = [...document.querySelectorAll<HTMLLIElement>('#session-list > li')];
    expect(lines).toHaveLength(2);
    expect(lines[0]?.dataset.state).toBe('signed-out');
    expect(lines[0]?.querySelector('.session-who')?.textContent).toBe('Non connecté');
    expect(lines[0]?.querySelector('button')?.textContent).toContain('Se connecter à cloud.tixeo.com');
    expect(lines[1]?.querySelector('button')?.textContent).toContain('Se connecter à test.tixeo.com');

    lines[1]?.querySelector<HTMLButtonElement>('button')?.click();
    expect(lines[1]?.dataset.state).toBe('waiting');
    expect(lines[1]?.querySelector('.session-who')?.textContent).toBe('En attente de votre connexion…');

    // Server form button order matches popup: Cancel then Add (F44).
    const formButtons = [...document.querySelectorAll<HTMLButtonElement>('#server-form button')];
    expect(formButtons.map((b) => b.type)).toEqual(['button', 'submit']);
  });
});
