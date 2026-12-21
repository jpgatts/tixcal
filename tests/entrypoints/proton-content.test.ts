// @vitest-environment happy-dom

// Offline end-to-end integration tests of `entrypoints/proton.content.ts` wired
// against the real Proton Calendar HTML captures in `tests/fixtures/`.

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { installBridge } from '../../src/proton/react-model';
import type { Request } from '../../src/shared/messages';

const FIXTURES = resolve(import.meta.dirname, '../fixtures');
const fixture = (name: string): string => readFileSync(resolve(FIXTURES, name), 'utf8');

const CREATE_EDITOR_HTML = fixture('proton-event-editor-2026-12-10.html');
const DUPLICATE_EDITOR_HTML = fixture('proton-duplicate-editor-2026-12-10.html');
const POPOVER_HTML = fixture('proton-event-popover-2026-12-11.html');
const DELETE_PROMPT_HTML = fixture('proton-delete-prompt-2026-12-11.html');

const CONFERENCE_MENU_HTML = `
  <div class="video-conference-dropdown-content">
    <ul>
      <li><button type="button"><div><svg class="icon-size-4"></svg><span>Proton Meet</span></div></button></li>
    </ul>
  </div>
`;

type RuntimeMessageListener = (
  message: unknown,
  sender: unknown,
  sendResponse: (answer: unknown) => void,
) => unknown;

const env = vi.hoisted(() => {
  const state = {
    sendHandler: null as ((request: Request) => Promise<unknown>) | null,
    sent: [] as Request[],
    onMessage: null as RuntimeMessageListener | null,
  };
  return {
    state,
    browser: {
      runtime: {
        id: 'tixcal-test-id',
        sendMessage: vi.fn(async (request: Request) => {
          state.sent.push(request);
          if (state.sendHandler !== null) return state.sendHandler(request);
          return { ok: true };
        }),
        onMessage: {
          addListener: vi.fn((listener: RuntimeMessageListener) => {
            state.onMessage = listener;
          }),
          removeListener: vi.fn((listener: RuntimeMessageListener) => {
            if (state.onMessage === listener) state.onMessage = null;
          }),
        },
      },
    },
  };
});

vi.mock('wxt/browser', () => ({ browser: env.browser }));

interface FakeCtx {
  isInvalid: boolean;
  readonly signal: AbortSignal;
  onInvalidated: (cb: () => void) => void;
  invalidate: () => void;
}

function makeCtx(): FakeCtx {
  const controller = new AbortController();
  const callbacks: (() => void)[] = [];
  const ctx: FakeCtx = {
    isInvalid: false,
    signal: controller.signal,
    onInvalidated(cb) {
      callbacks.push(cb);
    },
    invalidate() {
      if (ctx.isInvalid) return;
      ctx.isInvalid = true;
      controller.abort();
      for (const cb of callbacks) cb();
    },
  };
  return ctx;
}

function trustedEvent(type: string, init: EventInit = {}): Event {
  const event = new Event(type, { bubbles: true, cancelable: true, ...init });
  Object.defineProperty(event, 'isTrusted', { value: true });
  return event;
}

function trustedKey(key: string): KeyboardEvent {
  const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
  Object.defineProperty(event, 'isTrusted', { value: true });
  return event;
}

function setInputValue(selector: string, value: string): void {
  const input = document.querySelector<HTMLInputElement | HTMLTextAreaElement>(selector);
  if (input === null) throw new Error(`missing field ${selector}`);
  input.value = value;
  input.dispatchEvent(new Event('input', { bubbles: true }));
}

async function flushFrames(): Promise<void> {
  await vi.advanceTimersByTimeAsync(50);
}

let activeCtx: FakeCtx | null = null;
let activeBridge: AbortController | null = null;

async function mountContentScript(handler: (request: Request) => Promise<unknown>): Promise<FakeCtx> {
  vi.resetModules();
  vi.stubGlobal('defineContentScript', (def: { main: (ctx: FakeCtx) => void }) => def);
  vi.stubEnv('MANIFEST_VERSION', '3');
  document.documentElement.lang = 'fr';
  document.body.innerHTML = '';
  env.state.sent = [];
  env.state.onMessage = null;
  env.state.sendHandler = async (request) => {
    if (request.type === 'injectBridge') {
      activeBridge = installBridge(request.token);
      return { ok: true };
    }
    return handler(request);
  };

  const mod = (await import('../../entrypoints/proton.content')) as unknown as {
    default: { main: (ctx: FakeCtx) => void };
  };
  const ctx = makeCtx();
  activeCtx = ctx;
  mod.default.main(ctx);
  await flushFrames();
  return ctx;
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-12-10T10:00:00Z'));
  vi.clearAllMocks();
});

afterEach(() => {
  activeCtx?.invalidate();
  activeCtx = null;
  activeBridge?.abort();
  activeBridge = null;
  vi.unstubAllEnvs();
  vi.useRealTimers();
  document.body.innerHTML = '';
});

describe('proton.content integration against real Proton HTML captures', () => {
  it('bootstraps the world: MAIN bridge, answers ping, and cleans up completely on invalidation', async () => {
    const ctx = await mountContentScript(async (request) => {
      if (request.type === 'knownAccounts') return { ok: true, accounts: [{ server: 'cloud.tixeo.com', signedIn: true }] };
      return { ok: true };
    });

    const bridgeCall = env.state.sent.find((r) => r.type === 'injectBridge');
    expect(bridgeCall).toBeDefined();
    expect(bridgeCall?.type === 'injectBridge' ? bridgeCall.token : '').toMatch(/^[0-9a-f]{32}$/);
    expect(activeBridge?.signal.aborted).toBe(false);

    // Ping succeeds while alive and reports Proton's language.
    const reply = vi.fn();
    env.state.onMessage?.({ type: 'ping' }, {}, reply);
    expect(reply).toHaveBeenCalledWith({ ok: true, lang: 'fr' });

    // Open real Proton editor + conference menu -> menu item is injected.
    document.body.innerHTML = CREATE_EDITOR_HTML + CONFERENCE_MENU_HTML;
    await flushFrames();
    expect(document.querySelectorAll('[data-tixcal-item]')).toHaveLength(1);

    // Invalidation removes injected menu item, aborts bridge, and stops answering ping.
    ctx.invalidate();
    expect(document.querySelectorAll('[data-tixcal-item]')).toHaveLength(0);
    expect(document.getElementById('tixcal-toast-host')).toBeNull();
    expect(activeBridge?.signal.aborted).toBe(true);
    expect(env.state.onMessage).toBeNull();
  });

  it('creates a meeting from the real editor HTML, fills Location/Description, updates on title change + save, and never deletes it', async () => {
    const meetingUrl = 'https://cloud.tixeo.com/meet/meeting/join?umi=aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
    await mountContentScript(async (request) => {
      switch (request.type) {
        case 'knownAccounts':
          return { ok: true, accounts: [{ server: 'cloud.tixeo.com', signedIn: true }] };
        case 'createMeeting':
          return {
            ok: true,
            meeting: { id: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', url: meetingUrl, pinCode: '482913', shortId: '916204771' },
          };
        case 'updateMeeting':
          return { ok: true };
        default:
          return { ok: true };
      }
    });

    document.body.innerHTML = CREATE_EDITOR_HTML + CONFERENCE_MENU_HTML;
    // Set a future date/time in the real capture so hasEnded() is false.
    setInputValue('#event-date-input', '15 déc. 2026');
    setInputValue('#event-startTime', '14:00');
    setInputValue('#event-endDate', '15 déc. 2026');
    setInputValue('#event-endTime', '14:30');
    setInputValue('#event-title-input', 'Point architecture');
    await flushFrames();

    const menuButton = document.querySelector<HTMLButtonElement>('[data-tixcal-item] button');
    expect(menuButton).not.toBeNull();
    menuButton?.dispatchEvent(trustedEvent('click'));
    await flushFrames();

    const createReq = env.state.sent.find((r) => r.type === 'createMeeting');
    expect(createReq).toBeDefined();
    expect((document.querySelector('#event-location-input') as HTMLInputElement).value).toBe(meetingUrl);
    expect((document.querySelector('#event-description-input') as HTMLTextAreaElement).value).toContain('Réunion Tixeo');
    expect((document.querySelector('#event-description-input') as HTMLTextAreaElement).value).toContain('482913');

    // Rename before saving, submit the form, and close the editor -> updateMeeting is sent, no deleteMeeting.
    setInputValue('#event-title-input', 'Point architecture v2');
    const form = document.querySelector('form');
    expect(form).not.toBeNull();
    form?.dispatchEvent(trustedEvent('submit'));
    document.body.innerHTML = '';
    await vi.advanceTimersByTimeAsync(1500);

    const updateReq = env.state.sent.find((r) => r.type === 'updateMeeting');
    expect(updateReq).toBeDefined();
    expect(updateReq?.type === 'updateMeeting' ? updateReq.draft.subject : '').toBe('Point architecture v2');
    expect(env.state.sent.some((r) => r.type === 'deleteMeeting')).toBe(false);
  });

  it('deletes the created meeting when the real editor is abandoned without saving', async () => {
    const meetingUrl = 'https://cloud.tixeo.com/meet/meeting/join?umi=bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb';
    await mountContentScript(async (request) => {
      switch (request.type) {
        case 'knownAccounts':
          return { ok: true, accounts: [{ server: 'cloud.tixeo.com', signedIn: true }] };
        case 'createMeeting':
          return { ok: true, meeting: { id: 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb', url: meetingUrl } };
        default:
          return { ok: true };
      }
    });

    document.body.innerHTML = CREATE_EDITOR_HTML + CONFERENCE_MENU_HTML;
    setInputValue('#event-date-input', '15 déc. 2026');
    setInputValue('#event-startTime', '14:00');
    setInputValue('#event-endDate', '15 déc. 2026');
    setInputValue('#event-endTime', '14:30');
    await flushFrames();

    document.querySelector<HTMLButtonElement>('[data-tixcal-item] button')?.dispatchEvent(trustedEvent('click'));
    await flushFrames();
    expect(env.state.sent.some((r) => r.type === 'createMeeting')).toBe(true);

    // Abandon without saving: editor disappears, saved-check finds nothing in the grid -> deleteMeeting sent.
    document.body.innerHTML = '';
    await vi.advanceTimersByTimeAsync(3000);

    const deleteReq = env.state.sent.find((r) => r.type === 'deleteMeeting');
    expect(deleteReq).toEqual(expect.objectContaining({ type: 'deleteMeeting', id: 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb' }));
  });

  it('confirms deletion from the real event popover + delete prompt using the Enter key', async () => {
    await mountContentScript(async (request) => {
      switch (request.type) {
        case 'knownAccounts':
          return { ok: true, accounts: [{ server: 'cloud.tixeo.com', signedIn: true }] };
        case 'eventDeleted':
          return { ok: true, deleted: true };
        default:
          return { ok: true };
      }
    });

    document.body.innerHTML = POPOVER_HTML;
    const card = document.querySelector<HTMLElement>('.eventpopover') as HTMLElement;
    const deleteBtn = card.querySelector<HTMLButtonElement>('[data-testid="event-popover:delete"]') as HTMLButtonElement;
    // Attach a Proton React fiber saying the user is the organizer of this captured event.
    Object.defineProperty(card, '__reactFiber$test', {
      enumerable: true,
      value: {
        memoizedProps: { model: { frequencyModel: { type: 'ONCE' }, organizer: null, isOrganizer: true } },
        return: null,
      },
    });
    Object.defineProperty(deleteBtn, '__reactFiber$test', {
      enumerable: true,
      value: { memoizedProps: {}, return: (card as unknown as Record<string, unknown>).__reactFiber$test },
    });
    await flushFrames();

    // 1. User clicks Delete on the real event card.
    deleteBtn.dispatchEvent(trustedEvent('click'));
    // 2. Proton opens the real delete confirmation prompt.
    document.body.insertAdjacentHTML('beforeend', DELETE_PROMPT_HTML);
    await flushFrames();
    const prompt = document.querySelector<HTMLElement>('dialog.prompt') as HTMLElement;
    const confirmBtn = prompt.querySelector<HTMLButtonElement>('button[type="submit"], button.button-solid-danger') as HTMLButtonElement;
    expect(confirmBtn).not.toBeNull();
    // 3. User confirms with Enter key instead of mouse click, then prompt closes.
    confirmBtn.focus();
    confirmBtn.dispatchEvent(trustedKey('Enter'));
    prompt.remove();
    await vi.advanceTimersByTimeAsync(500);

    const deletedReq = env.state.sent.find((r) => r.type === 'eventDeleted');
    expect(deletedReq).toEqual(
      expect.objectContaining({
        type: 'eventDeleted',
        id: '00000000000000000000000000000001',
        server: 'cloud.tixeo.com',
      }),
    );
  });

  it('refuses All-Day events cleanly without tripping the formReadable probe, and warns on real duplicate editors', async () => {
    await mountContentScript(async (request) => {
      if (request.type === 'knownAccounts') return { ok: true, accounts: [{ server: 'cloud.tixeo.com', signedIn: true }] };
      return { ok: true };
    });

    // 1. All-Day checked on the real create editor capture: no createMeeting, no failing formReadable probe.
    document.body.innerHTML = CREATE_EDITOR_HTML + CONFERENCE_MENU_HTML;
    const allDay = document.querySelector<HTMLInputElement>('#event-allday-checkbox') as HTMLInputElement;
    allDay.checked = true;
    document.querySelector('#event-startTime')?.remove();
    document.querySelector('#event-endTime')?.remove();
    await flushFrames();

    document.querySelector<HTMLButtonElement>('[data-tixcal-item] button')?.dispatchEvent(trustedEvent('click'));
    await flushFrames();

    expect(env.state.sent.some((r) => r.type === 'createMeeting')).toBe(false);
    const failedEditorProbes = env.state.sent
      .filter((r): r is Extract<Request, { type: 'protonChecks' }> => r.type === 'protonChecks')
      .flatMap((r) => r.checks)
      .filter((c) => c.id === 'editor' && !c.ok);
    expect(failedEditorProbes).toEqual([]);

    // 2. Real duplicate editor capture carrying a Tixeo block shows the copy warning toast.
    document.body.innerHTML = DUPLICATE_EDITOR_HTML;
    setInputValue(
      '#event-description-input',
      '———— Réunion Tixeo ————\nRejoindre la réunion : https://cloud.tixeo.com/meet/meeting/join?umi=dddddddddddddddddddddddddddddddd\n————————————————',
    );
    await flushFrames();
    expect(document.getElementById('tixcal-toast-host')).not.toBeNull();
  });
});
