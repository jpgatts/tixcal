// @vitest-environment happy-dom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { disposeToast, focusToast, hideToast, repositionToast, showToast, unguardKeyboard } from '../../src/proton/toast';

const host = () => document.getElementById('tixcal-toast-host') as HTMLElement;
const key = (target: EventTarget, name: string, init: KeyboardEventInit = {}) =>
  target.dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true, composed: true, cancelable: true, ...init }));

let field: HTMLInputElement;
/** Proton's own listeners: its focus trap and its keys, in the capture phase on the document. */
const proton = { focusin: vi.fn(), keydown: vi.fn() };

beforeEach(() => {
  document.body.innerHTML = '<dialog open><input id="event-title-input"></dialog>';
  field = document.querySelector('input') as HTMLInputElement;
  field.focus();
  document.addEventListener('focusin', proton.focusin, true);
  document.addEventListener('keydown', proton.keydown, true);
});

afterEach(() => {
  hideToast();
  unguardKeyboard();
  document.removeEventListener('focusin', proton.focusin, true);
  document.removeEventListener('keydown', proton.keydown, true);
  proton.focusin.mockReset();
  proton.keydown.mockReset();
});

describe('the keyboard shortcut', () => {
  it('has nothing to focus without a message with buttons', () => {
    expect(focusToast()).toBe(false);
    showToast('busy', 'Création…');
    expect(focusToast()).toBe(false);
    expect(document.activeElement).toBe(field);
  });

  it('brings the focus to the message, unseen by Proton', () => {
    showToast('warn', 'Connexion requise', { actions: [{ label: 'Se connecter', run: () => undefined }] });
    expect(focusToast()).toBe(true);
    expect(document.activeElement).toBe(host());
    expect(proton.focusin).not.toHaveBeenCalled();
  });

  it('keeps the keys from Proton, and Escape goes back where the focus was', () => {
    showToast('warn', 'Connexion requise', { actions: [{ label: 'Se connecter', run: () => undefined }] });
    focusToast();
    key(host(), 'Tab');
    key(host(), 'Escape');
    expect(proton.keydown).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(field);
  });

  it('gives the focus back when the message goes', () => {
    showToast('error', 'Échec', { actions: [{ label: 'Réessayer', run: () => undefined }] });
    focusToast();
    hideToast();
    expect(document.activeElement).toBe(field);
  });

  it('stays on the message that replaces it, or goes back if it has no button', () => {
    showToast('warn', 'Connexion requise', { actions: [{ label: 'Se connecter', run: () => undefined }] });
    focusToast();
    showToast('error', 'Échec', { actions: [{ label: 'Réessayer', run: () => undefined }] });
    expect(document.activeElement).toBe(host());
    showToast('busy', 'Nouvel essai…');
    expect(document.activeElement).toBe(field);
  });

  it('leaves Proton’s keys alone outside the message', () => {
    showToast('warn', 'Connexion requise', { actions: [{ label: 'Se connecter', run: () => undefined }] });
    focusToast();
    key(host(), 'Escape');
    key(field, 'a');
    expect(proton.keydown).toHaveBeenCalledTimes(1);
  });

  it('hides from Proton the editor losing the focus to the message', () => {
    showToast('warn', 'Connexion requise', { actions: [{ label: 'Se connecter', run: () => undefined }] });
    const focusout = vi.fn();
    document.addEventListener('focusout', focusout, true);
    focusToast();
    document.removeEventListener('focusout', focusout, true);
    expect(focusout).not.toHaveBeenCalled();
  });

  it('guards keyboard events also when focus moves to the toast without focusToast (mouse click)', () => {
    showToast('warn', 'Connexion requise', { actions: [{ label: 'Se connecter', run: () => undefined }] });
    const focusout = vi.fn();
    document.addEventListener('focusout', focusout, true);
    // Simulate focus leaving the editor directly for the toast host via mouse click.
    field.dispatchEvent(new FocusEvent('focusout', { bubbles: true, relatedTarget: host() }));
    document.removeEventListener('focusout', focusout, true);
    expect(focusout).not.toHaveBeenCalled();
    key(host(), 'Tab');
    key(host(), 'Escape');
    expect(proton.keydown).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(field);
  });

  it('removes window keyboard listeners when the toast is hidden and removes host on disposeToast', () => {
    const addSpy = vi.spyOn(window, 'addEventListener');
    const removeSpy = vi.spyOn(window, 'removeEventListener');
    showToast('warn', 'Connexion requise', { actions: [{ label: 'Se connecter', run: () => undefined }] });
    expect(addSpy).toHaveBeenCalled();
    hideToast();
    expect(removeSpy).toHaveBeenCalledWith('keydown', expect.any(Function), true);
    expect(document.getElementById('tixcal-toast-host')).not.toBeNull();
    disposeToast();
    expect(document.getElementById('tixcal-toast-host')).toBeNull();
    addSpy.mockRestore();
    removeSpy.mockRestore();
  });

  it('prevents transient toasts from overwriting an active error or critical orphan toast', () => {
    const onReplace = vi.fn();
    showToast('warn', 'Réunion orpheline', {
      critical: true,
      onReplace,
      actions: [{ label: 'Copier le lien', run: () => undefined }],
    });
    // Background success or plain warn must not overwrite the critical toast.
    showToast('success', 'Réunion supprimée');
    showToast('warn', 'Avis transitoire');
    expect(onReplace).not.toHaveBeenCalled();
    // Forced success (explicit user action on the orphan toast) replaces it.
    showToast('success', 'Lien copié', { force: true });
    expect(onReplace).toHaveBeenCalledTimes(1);

    // Same protection for error toasts: ignored for plain success, replaced by busy (retry).
    const onErrorReplace = vi.fn();
    showToast('error', 'Échec', { onReplace: onErrorReplace, actions: [{ label: 'Réessayer', run: () => undefined }] });
    showToast('success', 'Suppression réussie');
    expect(onErrorReplace).not.toHaveBeenCalled();
    showToast('busy', 'Nouvel essai…');
    expect(onErrorReplace).toHaveBeenCalledTimes(1);
  });

  it('does not force reflows in repositionToast when geometry has not changed', () => {
    showToast('warn', 'Avis');
    // Calling repositionToast repeatedly with unchanged geometry is a safe no-op.
    const spy = vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(440);
    const heightSpy = vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(60);
    repositionToast();
    const afterFirst = spy.mock.calls.length;
    repositionToast();
    repositionToast();
    expect(spy.mock.calls.length).toBe(afterFirst);
    spy.mockRestore();
    heightSpy.mockRestore();
  });
});
