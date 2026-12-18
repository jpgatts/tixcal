// @vitest-environment happy-dom

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  followed: null as { editor: HTMLElement; session: { pendingSave: unknown } } | null,
  dispatch: vi.fn(),
  noticeDeletion: vi.fn(),
  noticeDeletionPrompt: vi.fn(),
  forgetDeletion: vi.fn(),
  readRecurringScope: vi.fn<() => 'single' | 'future' | 'all' | null>(() => null),
}));

vi.mock('@/src/proton/content/follow', () => ({
  get followed() {
    return state.followed;
  },
  dispatch: state.dispatch,
  snapshot: () => 'snapshot',
}));
vi.mock('@/src/proton/content/deletion', () => ({
  noticeDeletion: state.noticeDeletion,
  noticeDeletionPrompt: state.noticeDeletionPrompt,
  forgetDeletion: state.forgetDeletion,
}));
vi.mock('@/src/proton/frequency-reader', () => ({ readRecurringScope: state.readRecurringScope }));

import { onClick, onKeydown, onSubmit } from '../../src/proton/content/input';
import { findEditor, SELECTORS } from '../../src/proton/editor';

/** What the user's own click gives: a synthetic one is not trusted. */
const click = (target: Element | null) => onClick({ isTrusted: true, target } as unknown as MouseEvent);

beforeEach(() => {
  document.body.innerHTML = readFileSync(resolve(import.meta.dirname, '../fixtures/proton-edit-editor-2026-12-10.html'), 'utf8');
  state.followed = { editor: findEditor() as HTMLElement, session: { pendingSave: null } };
  state.dispatch.mockReset();
  state.noticeDeletion.mockReset();
  state.noticeDeletionPrompt.mockReset();
  state.forgetDeletion.mockReset();
  state.readRecurringScope.mockReset().mockReturnValue(null);
});

describe('onClick in the followed editor', () => {
  it('takes a click on « Enregistrer » for a save, not for a change', () => {
    const save = document.querySelector<HTMLButtonElement>(SELECTORS.saveButton) as HTMLButtonElement;
    save.type = 'button'; // Proton no longer submitting the form
    click(save);
    expect(state.dispatch).toHaveBeenCalledWith({ type: 'submitted', snapshot: 'snapshot' });
  });

  it('takes any other click for a change', () => {
    click(document.querySelector(SELECTORS.title));
    expect(state.dispatch).toHaveBeenCalledWith({ type: 'interacted' });
  });

  it('ignores a key made up by a script of the page', () => {
    const title = document.querySelector(SELECTORS.title);
    onKeydown(new KeyboardEvent('keydown', { key: 'a' }));
    expect(state.dispatch).not.toHaveBeenCalled();
    onKeydown({ isTrusted: true, key: 'a', target: title } as unknown as KeyboardEvent);
    expect(state.dispatch).toHaveBeenCalledWith({ type: 'interacted' });
  });

  it('ignores an untrusted submit event and accepts a trusted one inside the editor', () => {
    const editor = state.followed?.editor as HTMLElement;
    onSubmit(new Event('submit'));
    expect(state.dispatch).not.toHaveBeenCalled();
    onSubmit({ isTrusted: false, target: editor } as unknown as Event);
    expect(state.dispatch).not.toHaveBeenCalled();
    onSubmit({ isTrusted: true, target: editor } as unknown as Event);
    expect(state.dispatch).toHaveBeenCalledWith({ type: 'submitted', snapshot: 'snapshot' });
  });
});

describe('keyboard and form submission inside dialog.prompt', () => {
  const promptHtml = () =>
    readFileSync(resolve(import.meta.dirname, '../fixtures/proton-recurring-delete-prompt-2026-12-11.html'), 'utf8');

  it('captures Enter in dialog.prompt for deletion confirmation and recurring scope', () => {
    document.body.insertAdjacentHTML('beforeend', promptHtml());
    const prompt = document.querySelector(SELECTORS.prompt) as Element;
    const radio = prompt.querySelector('input[type="radio"]') as HTMLElement;
    state.followed = { editor: findEditor() as HTMLElement, session: { pendingSave: { meetingId: 'a' } } };
    state.readRecurringScope.mockReturnValue('future');

    onKeydown({ isTrusted: true, key: 'Enter', target: radio } as unknown as KeyboardEvent);
    expect(state.noticeDeletionPrompt).toHaveBeenCalledWith(prompt);
    expect(state.dispatch).toHaveBeenCalledWith({ type: 'scope', scope: 'future' });
  });

  it('captures trusted form submit in dialog.prompt for deletion and recurring scope', () => {
    document.body.insertAdjacentHTML('beforeend', promptHtml());
    const prompt = document.querySelector(SELECTORS.prompt) as Element;
    const form = document.createElement('form');
    prompt.append(form);
    state.followed = { editor: findEditor() as HTMLElement, session: { pendingSave: { meetingId: 'a' } } };
    state.readRecurringScope.mockReturnValue('all');

    onSubmit({ isTrusted: true, target: form } as unknown as Event);
    expect(state.noticeDeletionPrompt).toHaveBeenCalledWith(prompt);
    expect(state.dispatch).toHaveBeenCalledWith({ type: 'scope', scope: 'all' });
  });

  it('treats Enter on the Cancel button in dialog.prompt as a cancel, not a confirmation', () => {
    document.body.insertAdjacentHTML('beforeend', promptHtml());
    const prompt = document.querySelector(SELECTORS.prompt) as Element;
    const cancel = prompt.querySelector('button[type="reset"]') as HTMLButtonElement;
    state.followed = { editor: findEditor() as HTMLElement, session: { pendingSave: { meetingId: 'a' } } };
    state.readRecurringScope.mockReturnValue('all');

    onKeydown({ isTrusted: true, key: 'Enter', target: cancel } as unknown as KeyboardEvent);
    expect(state.forgetDeletion).toHaveBeenCalledTimes(1);
    expect(state.noticeDeletionPrompt).not.toHaveBeenCalled();
    expect(state.dispatch).toHaveBeenCalledWith({ type: 'interacted' });
  });
});
