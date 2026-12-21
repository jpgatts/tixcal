// @vitest-environment happy-dom

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  readCardTimes: vi.fn(),
  readOwnership: vi.fn(),
  readRecurringScope: vi.fn(),
  readViewZone: vi.fn(),
  send: vi.fn(),
  showToast: vi.fn(),
  hideToast: vi.fn(),
  askSignIn: vi.fn(),
}));

vi.mock('@/src/proton/frequency-reader', () => ({
  readCardTimes: mocks.readCardTimes,
  readOwnership: mocks.readOwnership,
  readRecurringScope: mocks.readRecurringScope,
  readViewZone: mocks.readViewZone,
}));
vi.mock('@/src/shared/send', () => ({ send: mocks.send }));
vi.mock('@/src/proton/toast', () => ({ showToast: mocks.showToast, hideToast: mocks.hideToast }));
vi.mock('@/src/proton/content/sign-in', () => ({ askSignIn: mocks.askSignIn }));
vi.mock('@/src/proton/content/follow', () => ({ followed: null }));

import { forgetDeletion, noticeDeletion, noticeDeletionPrompt, syncDeletionPrompt } from '../../src/proton/content/deletion';
import { bindLifecycle } from '../../src/proton/content/lifecycle';
import { clearTrackedServers, serverOf } from '../../src/proton/content/servers';
import { SELECTORS } from '../../src/proton/editor';

const ID = '0123456789abcdef0123456789abcdef';
const LINK = `https://meet.corp.example/meet/meeting/join?umi=${ID}`;
const BLOCK = `———— Réunion Tixeo ————\nRejoindre la réunion : ${LINK}\nCode PIN : 123456\n————————————————`;

const PROMPT_HTML = readFileSync(
  resolve(import.meta.dirname, '../fixtures/proton-delete-prompt-2026-12-11.html'),
  'utf8',
);
const RECURRING_PROMPT_HTML = readFileSync(
  resolve(import.meta.dirname, '../fixtures/proton-recurring-delete-prompt-2026-12-11.html'),
  'utf8',
);

function renderCard(): HTMLButtonElement {
  document.body.innerHTML = `<div class="eventpopover">
    <div class="eventpopover-header">
      <button data-testid="event-popover:delete" type="button">Supprimer</button>
      <time datetime="2026-12-20">dim.</time><time datetime="10:00">10:00</time><time datetime="11:00">11:00</time>
    </div>
    <div class="text-pre-wrap">${BLOCK}</div>
  </div>`;
  return document.querySelector<HTMLButtonElement>(SELECTORS.cardDelete) as HTMLButtonElement;
}

const mouseEvent = (target: EventTarget) => ({ target }) as unknown as MouseEvent;

beforeEach(() => {
  bindLifecycle(null);
  forgetDeletion();
  clearTrackedServers();
  mocks.readCardTimes.mockReset().mockReturnValue({ start: Date.UTC(2026, 11, 20, 9, 0), end: Date.UTC(2026, 11, 20, 10, 0) });
  mocks.readOwnership.mockReset().mockReturnValue('own');
  mocks.readRecurringScope.mockReset().mockReturnValue(null);
  mocks.readViewZone.mockReset().mockReturnValue('Europe/Paris');
  mocks.send.mockReset().mockResolvedValue({ ok: true, deleted: true });
  mocks.showToast.mockReset();
  mocks.hideToast.mockReset();
  mocks.askSignIn.mockReset();
});

afterEach(() => {
  forgetDeletion();
  bindLifecycle(null);
  document.body.innerHTML = '';
});

describe('deletion flow', () => {
  it('disarms deleting as soon as the confirmation prompt closes without confirming (backdrop click)', () => {
    const delBtn = renderCard();
    noticeDeletion(mouseEvent(delBtn));
    // Proton opens the confirmation prompt.
    document.body.insertAdjacentHTML('beforeend', PROMPT_HTML);
    syncDeletionPrompt();
    // User dismisses the prompt via backdrop (prompt removed from DOM).
    document.querySelector(SELECTORS.prompt)?.remove();
    syncDeletionPrompt();

    // A later unrelated confirmation prompt must NOT delete the previously armed meeting.
    document.body.insertAdjacentHTML('beforeend', PROMPT_HTML);
    const confirm = document.querySelector<HTMLButtonElement>(`${SELECTORS.prompt} button[type="submit"]`) as HTMLButtonElement;
    noticeDeletion(mouseEvent(confirm));
    document.querySelector(SELECTORS.prompt)?.remove();
    expect(mocks.send).not.toHaveBeenCalled();
  });

  it('cancels a pending afterPromptCloses timer when forgetDeletion is called', () => {
    vi.useFakeTimers();
    try {
      const delBtn = renderCard();
      noticeDeletion(mouseEvent(delBtn));
      document.body.insertAdjacentHTML('beforeend', PROMPT_HTML);
      const confirm = document.querySelector<HTMLButtonElement>(`${SELECTORS.prompt} button[type="submit"]`) as HTMLButtonElement;
      // Prompt is still open when confirmed -> afterPromptCloses schedules a timer.
      noticeDeletion(mouseEvent(confirm));
      expect(mocks.send).not.toHaveBeenCalled();

      forgetDeletion();
      document.querySelector(SELECTORS.prompt)?.remove();
      vi.advanceTimersByTime(1_000);
      expect(mocks.send).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it('confirms deletion via noticeDeletionPrompt (keyboard Enter / submit) and sends recurring scope', async () => {
    vi.useFakeTimers();
    try {
      const delBtn = renderCard();
      noticeDeletion(mouseEvent(delBtn));
      document.body.insertAdjacentHTML('beforeend', RECURRING_PROMPT_HTML);
      const prompt = document.querySelector(SELECTORS.prompt) as Element;
      mocks.readRecurringScope.mockReturnValue('future');

      noticeDeletionPrompt(prompt);
      prompt.remove();
      vi.advanceTimersByTime(250);
      await Promise.resolve();

      expect(mocks.send).toHaveBeenCalledWith(
        expect.objectContaining({
          type: 'eventDeleted',
          id: ID,
          server: 'meet.corp.example',
          recurring: { scope: 'future', occurrenceStart: '2026-12-20T09:00:00.000Z' },
        }),
        expect.any(String),
      );
    } finally {
      vi.useRealTimers();
    }
  });

  it('only records the link server when ownership is own', () => {
    mocks.readOwnership.mockReturnValue('other');
    const delBtn = renderCard();
    noticeDeletion(mouseEvent(delBtn));
    expect(serverOf(ID)).toBeUndefined();

    mocks.readOwnership.mockReturnValue('unknown');
    noticeDeletion(mouseEvent(delBtn));
    expect(serverOf(ID)).toBeUndefined();

    mocks.readOwnership.mockReturnValue('own');
    noticeDeletion(mouseEvent(delBtn));
    expect(serverOf(ID)).toBe('meet.corp.example');
  });

  it('ignores in-flight eventDeleted resolution once lifecycle is invalidated', async () => {
    const controller = new AbortController();
    bindLifecycle(controller.signal);
    let resolveSend: ((v: unknown) => void) | undefined;
    mocks.send.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveSend = resolve;
        }),
    );

    const delBtn = renderCard();
    noticeDeletion(mouseEvent(delBtn));
    document.body.insertAdjacentHTML('beforeend', PROMPT_HTML);
    const prompt = document.querySelector(SELECTORS.prompt) as Element;
    // Prompt already removed before noticeDeletionPrompt runs -> sends immediately.
    prompt.remove();
    noticeDeletionPrompt(prompt);
    expect(mocks.send).toHaveBeenCalledTimes(1);

    controller.abort();
    resolveSend?.({ ok: true, deleted: true });
    await Promise.resolve();
    expect(mocks.showToast).not.toHaveBeenCalled();
  });

  it('injects a notice inside Proton’s delete prompt for owned events only and cleans it up on forgetDeletion', () => {
    document.documentElement.lang = 'fr';
    const delBtn = renderCard();
    noticeDeletion(mouseEvent(delBtn));
    document.body.insertAdjacentHTML('beforeend', PROMPT_HTML);
    syncDeletionPrompt();
    const note = document.querySelector('[data-tixcal-delete-note]');
    expect(note).not.toBeNull();
    expect(note?.textContent).toContain('TixCal supprimera aussi');

    // Does not duplicate on repeated frames.
    syncDeletionPrompt();
    expect(document.querySelectorAll('[data-tixcal-delete-note]')).toHaveLength(1);

    forgetDeletion();
    expect(document.querySelector('[data-tixcal-delete-note]')).toBeNull();

    // Someone else's invitation: no notice injected.
    mocks.readOwnership.mockReturnValue('other');
    noticeDeletion(mouseEvent(renderCard()));
    document.body.insertAdjacentHTML('beforeend', RECURRING_PROMPT_HTML);
    syncDeletionPrompt();
    expect(document.querySelector('[data-tixcal-delete-note]')).toBeNull();
  });

  it('offers Retry on transient eventDeleted failure and omits it on permanent errors', async () => {
    document.documentElement.lang = 'fr';
    mocks.send.mockResolvedValueOnce({ ok: false, reason: 'error', message: 'Réseau', retryable: true });
    const delBtn = renderCard();
    noticeDeletion(mouseEvent(delBtn));
    document.body.insertAdjacentHTML('beforeend', PROMPT_HTML);
    const prompt = document.querySelector(SELECTORS.prompt) as Element;
    prompt.remove();
    noticeDeletionPrompt(prompt);
    await vi.waitFor(() => {
      const call = mocks.showToast.mock.calls.at(-1);
      expect(call?.[0]).toBe('error');
      expect(call?.[2]?.actions?.[0]?.label).toBe('Réessayer');
    });

    mocks.send.mockResolvedValueOnce({ ok: false, reason: 'error', message: 'Déjà commencée' });
    noticeDeletion(mouseEvent(renderCard()));
    document.body.insertAdjacentHTML('beforeend', PROMPT_HTML);
    const prompt2 = document.querySelector(SELECTORS.prompt) as Element;
    prompt2.remove();
    noticeDeletionPrompt(prompt2);
    await vi.waitFor(() => {
      const call = mocks.showToast.mock.calls.at(-1);
      expect(call?.[0]).toBe('error');
      expect(call?.[2]?.actions).toBeUndefined();
    });
  });
});
