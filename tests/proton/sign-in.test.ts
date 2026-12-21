// @vitest-environment happy-dom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  send: vi.fn(),
}));

vi.mock('@/src/shared/send', () => ({ send: mocks.send }));

import { bindLifecycle } from '../../src/proton/content/lifecycle';
import { askSignIn, dropSignIn, forgetResume, onReturn } from '../../src/proton/content/sign-in';
import * as toast from '../../src/proton/toast';

beforeEach(() => {
  bindLifecycle(null);
  forgetResume();
  toast.disposeToast();
  mocks.send.mockReset().mockResolvedValue({ ok: true });
  Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' });
});

afterEach(() => {
  forgetResume();
  toast.disposeToast();
  bindLifecycle(null);
  vi.restoreAllMocks();
});

describe('sign-in resume flow', () => {
  it('clears resume and shows an error toast when openSignIn fails', async () => {
    const showSpy = vi.spyOn(toast, 'showToast');
    mocks.send.mockResolvedValueOnce({ ok: false, message: 'Serveur inconnu.' });
    const run = vi.fn();

    askSignIn('meet.example.com', 'Connectez-vous', run, 'choice');
    // Trigger the "Sign in" action button passed to showToast.
    const signInAction = showSpy.mock.calls[0]?.[2]?.actions?.[0];
    expect(signInAction).toBeDefined();
    signInAction?.run();

    await vi.waitFor(() => {
      expect(showSpy).toHaveBeenCalledWith('error', 'Serveur inconnu.', { tag: 'choice' });
    });

    // Returning to the tab afterwards must NOT re-run the abandoned operation.
    onReturn();
    expect(run).not.toHaveBeenCalled();
  });

  it('clears pending resume when another toast replaces the waiting toast', () => {
    const showSpy = vi.spyOn(toast, 'showToast');
    const run = vi.fn();

    askSignIn('cloud.tixeo.com', 'Connectez-vous', run, 'choice');
    showSpy.mock.calls[0]?.[2]?.actions?.[0]?.run();

    // Another toast replaces `waiting`.
    toast.showToast('error', 'Autre erreur');

    onReturn();
    expect(run).not.toHaveBeenCalled();
  });

  it('drops pending resume on dropSignIn(tag) and ignores onReturn when invalidated', () => {
    const showSpy = vi.spyOn(toast, 'showToast');
    const run = vi.fn();

    askSignIn('cloud.tixeo.com', 'Connectez-vous', run, 'choice');
    showSpy.mock.calls[0]?.[2]?.actions?.[0]?.run();
    dropSignIn('choice');
    onReturn();
    expect(run).not.toHaveBeenCalled();

    // Now test lifecycle invalidation.
    const controller = new AbortController();
    bindLifecycle(controller.signal);
    askSignIn('cloud.tixeo.com', 'Connectez-vous', run, 'choice');
    showSpy.mock.calls.at(-1)?.[2]?.actions?.[0]?.run();
    controller.abort();
    onReturn();
    expect(run).not.toHaveBeenCalled();
  });

  it('uses « Je suis connecté, reprendre » on the waiting toast and shows an explicit warning after 10 minutes', () => {
    vi.useFakeTimers();
    document.documentElement.lang = 'fr';
    try {
      const showSpy = vi.spyOn(toast, 'showToast');
      const run = vi.fn();

      askSignIn('cloud.tixeo.com', 'Connectez-vous', run, 'choice', 'create');
      showSpy.mock.calls[0]?.[2]?.actions?.[0]?.run();
      const waitingCall = showSpy.mock.calls[1];
      expect(waitingCall?.[0]).toBe('busy');
      expect(waitingCall?.[2]?.actions?.[0]?.label).toBe('Je suis connecté, reprendre');

      // Advance past the 10-minute window and return to the tab.
      vi.advanceTimersByTime(10 * 60_000 + 1_000);
      onReturn();
      expect(run).not.toHaveBeenCalled();
      const expiredCall = showSpy.mock.calls.at(-1);
      expect(expiredCall?.[0]).toBe('warn');
      expect(expiredCall?.[1]).toContain('10 minutes');

      // For an update, the expired warning also offers Retry so the user can still sync.
      askSignIn('cloud.tixeo.com', 'Connectez-vous', run, undefined, 'update');
      showSpy.mock.calls.at(-1)?.[2]?.actions?.[0]?.run();
      vi.advanceTimersByTime(10 * 60_000 + 1_000);
      onReturn();
      const updateExpired = showSpy.mock.calls.at(-1);
      expect(updateExpired?.[0]).toBe('warn');
      expect(updateExpired?.[2]?.actions?.[0]?.label).toBe('Réessayer');
      updateExpired?.[2]?.actions?.[0]?.run();
      expect(run).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });
});
