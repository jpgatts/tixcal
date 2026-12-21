// @vitest-environment happy-dom

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  readEventZones: vi.fn(),
  readFrequencyModel: vi.fn(),
  readOwnership: vi.fn(),
  send: vi.fn(),
  showToast: vi.fn(),
  hideToast: vi.fn(),
  askSignIn: vi.fn(),
  dropSignIn: vi.fn(),
  runUpdate: vi.fn(),
  runDelete: vi.fn(),
  showOrphanToast: vi.fn(),
  deleteUnlessSaved: vi.fn(),
}));

vi.mock('@/src/proton/frequency-reader', () => ({
  readEventZones: mocks.readEventZones,
  readFrequencyModel: mocks.readFrequencyModel,
  readOwnership: mocks.readOwnership,
}));
vi.mock('@/src/shared/send', () => ({ send: mocks.send }));
vi.mock('@/src/proton/toast', () => ({ showToast: mocks.showToast, hideToast: mocks.hideToast }));
vi.mock('@/src/proton/content/sign-in', () => ({ askSignIn: mocks.askSignIn, dropSignIn: mocks.dropSignIn }));
vi.mock('@/src/proton/content/meeting-calls', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../src/proton/content/meeting-calls')>();
  return {
    ...actual,
    runUpdate: mocks.runUpdate,
    runDelete: mocks.runDelete,
    showOrphanToast: mocks.showOrphanToast,
  };
});
vi.mock('@/src/proton/content/saved-check', () => ({ deleteUnlessSaved: mocks.deleteUnlessSaved }));

import {
  addTixeoMeeting,
  CHOICE_TAG,
  clearClosingTimer,
  dispatch,
  followEditor,
  followed,
  onPagehide,
  snapshot,
} from '../../src/proton/content/follow';
import { bindLifecycle } from '../../src/proton/content/lifecycle';
import { clearAllMismatched, isMismatched } from '../../src/proton/content/meeting-calls';
import { clearTrackedServers, serverOf } from '../../src/proton/content/servers';
import { SELECTORS } from '../../src/proton/editor';

const EDIT_HTML = readFileSync(
  resolve(import.meta.dirname, '../fixtures/proton-edit-editor-2026-12-10.html'),
  'utf8',
);
const CREATE_HTML = readFileSync(
  resolve(import.meta.dirname, '../fixtures/proton-event-editor-2026-12-10.html'),
  'utf8',
);

const ID = '0123456789abcdef0123456789abcdef';
const URL = `https://meet.corp.example/meet/meeting/join?umi=${ID}`;
const BLOCK = `———— Réunion Tixeo ————\nRejoindre la réunion : ${URL}\nCode PIN : 123456\n————————————————`;

function mountEditor(html: string, options: { description?: string; title?: string; date?: string } = {}): HTMLElement {
  document.body.innerHTML = html;
  const dialog = document.querySelector('dialog') as HTMLElement;
  const title = dialog.querySelector<HTMLInputElement>(SELECTORS.title);
  if (title !== null) title.value = options.title ?? 'Point équipe';
  const startDate = dialog.querySelector<HTMLInputElement>(SELECTORS.startDate);
  const endDate = dialog.querySelector<HTMLInputElement>(SELECTORS.endDate);
  if (startDate !== null) startDate.value = options.date ?? 'lun. 15 déc. 2099';
  if (endDate !== null) endDate.value = options.date ?? 'lun. 15 déc. 2099';
  const startTime = dialog.querySelector<HTMLInputElement>(SELECTORS.startTime);
  const endTime = dialog.querySelector<HTMLInputElement>(SELECTORS.endTime);
  if (startTime !== null) startTime.value = '10:00';
  if (endTime !== null) endTime.value = '11:00';
  const description = dialog.querySelector<HTMLTextAreaElement>(SELECTORS.description);
  if (description !== null && options.description !== undefined) description.value = options.description;
  return dialog;
}

beforeEach(() => {
  bindLifecycle(null);
  clearAllMismatched();
  clearClosingTimer();
  document.body.innerHTML = '';
  onPagehide();
  clearTrackedServers();
  mocks.readEventZones.mockReset().mockReturnValue({ start: 'Europe/Paris', end: 'Europe/Paris' });
  mocks.readFrequencyModel.mockReset().mockReturnValue({ type: 'ONCE' });
  mocks.readOwnership.mockReset().mockReturnValue('own');
  mocks.send.mockReset();
  mocks.showToast.mockReset();
  mocks.hideToast.mockReset();
  mocks.askSignIn.mockReset();
  mocks.dropSignIn.mockReset();
  mocks.runUpdate.mockReset();
  mocks.runDelete.mockReset();
  mocks.showOrphanToast.mockReset();
  mocks.deleteUnlessSaved.mockReset();
});

afterEach(() => {
  clearClosingTimer();
  document.body.innerHTML = '';
  onPagehide();
  bindLifecycle(null);
  vi.restoreAllMocks();
});

describe('followEditor 800ms window and session isolation', () => {
  it('does not reuse followed when switching from edit to create (duplicating an event)', () => {
    mountEditor(EDIT_HTML, { description: BLOCK });
    followEditor();
    expect(followed?.session.meetingId).toBe(ID);

    // Editor swaps within 800ms to a create dialog (Dupliquer) with the same block.
    mountEditor(CREATE_HTML, { description: BLOCK });
    followEditor();
    expect(followed?.session.meetingId).toBeNull();
    expect(followed?.session.copiedFrom).toBe(ID);
    expect(mocks.showToast).toHaveBeenCalledWith('warn', expect.any(String), expect.objectContaining({ tag: 'copy-warning' }));
  });

  it('commits pendingSave before opening a new session when the same meeting reopens within 800ms', () => {
    const editor = mountEditor(EDIT_HTML, { description: BLOCK, title: 'Avant' });
    followEditor();
    const title = editor.querySelector<HTMLInputElement>(SELECTORS.title) as HTMLInputElement;
    title.value = 'Après';
    dispatch({ type: 'submitted', snapshot: snapshot(editor) });

    // Reopen the same event within the 800ms window (new DOM node).
    mountEditor(EDIT_HTML, { description: BLOCK, title: 'Après' });
    followEditor();
    expect(mocks.runUpdate).toHaveBeenCalledWith(ID, expect.objectContaining({ subject: 'Après' }), undefined, expect.any(String), ['subject']);
  });

  it('calls dropSignIn(CHOICE_TAG) when the editor closes', () => {
    vi.useFakeTimers();
    try {
      mountEditor(CREATE_HTML);
      followEditor();
      document.body.innerHTML = '';
      followEditor();
      vi.advanceTimersByTime(850);
      expect(mocks.dropSignIn).toHaveBeenCalledWith(CHOICE_TAG);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('snapshot ownership and server tracking', () => {
  it('records link server only when ownership is own', () => {
    mocks.readOwnership.mockReturnValue('other');
    const editor = mountEditor(EDIT_HTML, { description: BLOCK });
    snapshot(editor);
    expect(serverOf(ID)).toBeUndefined();

    mocks.readOwnership.mockReturnValue('own');
    snapshot(editor);
    expect(serverOf(ID)).toBe('meet.corp.example');
  });
});

describe('addTixeoMeeting and undoMeeting', () => {
  it('normalizes uppercase meeting.id to lowercase and hides added toast on submitted', async () => {
    const editor = mountEditor(CREATE_HTML);
    followEditor();
    mocks.send.mockResolvedValueOnce({
      ok: true,
      meeting: { id: ID.toUpperCase(), url: URL, pinCode: '123456' },
    });

    await addTixeoMeeting('meet.corp.example');
    expect(followed?.session.meetingId).toBe(ID);

    // Submitting hides the 'added' toast immediately.
    const undoAction = mocks.showToast.mock.calls.find((c) => c[2]?.tag === 'added')?.[2]?.actions?.[0];
    expect(undoAction).toBeDefined();
    dispatch({ type: 'submitted', snapshot: snapshot(editor) });
    expect(mocks.hideToast).toHaveBeenCalledWith('added');

    // Clicking Undo while pendingSave is set must be refused.
    undoAction?.run();
    expect(mocks.runDelete).not.toHaveBeenCalled();
  });

  it('refuses undoMeeting while saving (aria-busy) or when editor is disconnected', async () => {
    const editor = mountEditor(CREATE_HTML);
    followEditor();
    mocks.send.mockResolvedValueOnce({
      ok: true,
      meeting: { id: ID, url: URL, pinCode: '123456' },
    });

    await addTixeoMeeting('meet.corp.example');
    const undoAction = mocks.showToast.mock.calls.find((c) => c[2]?.tag === 'added')?.[2]?.actions?.[0];
    const save = editor.querySelector<HTMLButtonElement>(SELECTORS.saveButton) as HTMLButtonElement;
    save.setAttribute('aria-busy', 'true');
    undoAction?.run();
    expect(mocks.runDelete).not.toHaveBeenCalled();

    save.removeAttribute('aria-busy');
    editor.remove();
    undoAction?.run();
    expect(mocks.runDelete).not.toHaveBeenCalled();
  });

  it('rolls back location and shows orphan toast when writing description throws', async () => {
    const editor = mountEditor(CREATE_HTML);
    const location = editor.querySelector<HTMLInputElement>(SELECTORS.location) as HTMLInputElement;
    location.value = 'Salle A';
    const description = editor.querySelector<HTMLTextAreaElement>(SELECTORS.description) as HTMLTextAreaElement;
    description.addEventListener('input', () => {
      throw new Error('React crashed');
    });
    followEditor();
    mocks.send.mockResolvedValueOnce({
      ok: true,
      meeting: { id: ID, url: URL, pinCode: '123456' },
    });

    await addTixeoMeeting('meet.corp.example');
    expect(location.value).toBe('Salle A');
    expect(mocks.showOrphanToast).toHaveBeenCalledWith(expect.any(String), URL, ID);
  });

  it('binds sign-in resume to the asking editor instance so a different editor never receives it', async () => {
    mountEditor(CREATE_HTML);
    followEditor();
    mocks.send.mockResolvedValueOnce({ ok: false, reason: 'signed-out', message: 'Déconnecté' });

    await addTixeoMeeting('meet.corp.example');
    expect(mocks.askSignIn).toHaveBeenCalledTimes(1);
    const resumeCallback = mocks.askSignIn.mock.calls[0]?.[2] as (() => void) | undefined;
    expect(resumeCallback).toBeDefined();

    // User closes editor A and opens editor B before returning from sign-in.
    mountEditor(CREATE_HTML, { title: 'Autre réunion' });
    followEditor();

    mocks.send.mockClear();
    resumeCallback?.();
    expect(mocks.send).not.toHaveBeenCalled();
    expect(mocks.hideToast).toHaveBeenCalled();
  });

  it('ignores createMeeting resolution when lifecycle is invalidated mid-flight', async () => {
    const controller = new AbortController();
    bindLifecycle(controller.signal);
    mountEditor(CREATE_HTML);
    followEditor();

    let resolveSend: ((v: unknown) => void) | undefined;
    mocks.send.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveSend = resolve;
        }),
    );

    const pending = addTixeoMeeting('meet.corp.example');
    controller.abort();
    resolveSend?.({ ok: true, meeting: { id: ID, url: URL, pinCode: '123456' } });
    await pending;
    expect(mocks.showOrphanToast).not.toHaveBeenCalled();
    expect(followed?.session.meetingId).toBeNull();
  });

  it('offers Retry on transient creation failure and omits it on permanent errors', async () => {
    document.documentElement.lang = 'fr';
    mountEditor(CREATE_HTML);
    followEditor();
    mocks.send.mockResolvedValueOnce({ ok: false, reason: 'error', message: 'Réseau', retryable: true });
    await addTixeoMeeting('meet.corp.example');
    const retryToast = mocks.showToast.mock.calls.at(-1);
    expect(retryToast?.[0]).toBe('error');
    expect(retryToast?.[2]?.actions).toHaveLength(1);
    expect(retryToast?.[2]?.actions?.[0]?.label).toBe('Réessayer');

    mocks.send.mockResolvedValueOnce({ ok: false, reason: 'error', message: 'Licence invalide' });
    await addTixeoMeeting('meet.corp.example');
    const permToast = mocks.showToast.mock.calls.at(-1);
    expect(permToast?.[0]).toBe('error');
    expect(permToast?.[2]?.actions).toBeUndefined();

    mocks.send.mockResolvedValueOnce({ ok: false, reason: 'error', message: 'Rechargée', reload: true });
    await addTixeoMeeting('meet.corp.example');
    const reloadToast = mocks.showToast.mock.calls.at(-1);
    expect(reloadToast?.[0]).toBe('error');
    expect(reloadToast?.[2]?.actions?.[0]?.label).toBe('Recharger');
  });

  it('offers « Remplacer par une nouvelle réunion » when reopening an event whose meeting previously mismatched', async () => {
    document.documentElement.lang = 'fr';
    const NEW_ID = 'fedcba9876543210fedcba9876543210';
    const NEW_URL = `https://meet.corp.example/meet/meeting/join?umi=${NEW_ID}`;
    // Mark ID as mismatched via a real runUpdate call on the original module.
    const { runUpdate: realRunUpdate } = await vi.importActual<typeof import('../../src/proton/content/meeting-calls')>(
      '../../src/proton/content/meeting-calls',
    );
    mocks.send.mockResolvedValueOnce({
      ok: true,
      skipped: true,
      reason: 'mismatch',
      notice: 'Réunion Tixeo non mise à jour\nDésynchronisée.',
    });
    realRunUpdate(
      ID,
      { subject: 'Point', startDate: '2099-12-15T09:00:00.000Z', durationMinutes: 60, timeZone: 'Europe/Paris', attendeesEmails: [] },
      undefined,
      '2099-12-15T09:00:00.000Z',
    );
    await vi.waitFor(() => {
      expect(isMismatched(ID)).toBe(true);
    });

    const editor = mountEditor(EDIT_HTML, { description: BLOCK });
    const location = editor.querySelector<HTMLInputElement>(SELECTORS.location) as HTMLInputElement;
    location.value = URL;
    followEditor();

    const mismatchToast = mocks.showToast.mock.calls.find((c) => c[2]?.tag === 'mismatch-warning');
    expect(mismatchToast).toBeDefined();
    const replaceAction = mismatchToast?.[2]?.actions?.[0];
    expect(replaceAction?.label).toBe('Remplacer par une nouvelle réunion');

    mocks.send.mockResolvedValueOnce({ ok: true, meeting: { id: NEW_ID, url: NEW_URL, pinCode: '654321' } });
    replaceAction?.run();
    await vi.waitFor(() => {
      expect(followed?.session.meetingId).toBe(NEW_ID);
    });
    expect(location.value).toBe(NEW_URL);
    expect((editor.querySelector<HTMLTextAreaElement>(SELECTORS.description) as HTMLTextAreaElement).value).toContain(NEW_URL);
    expect((editor.querySelector<HTMLTextAreaElement>(SELECTORS.description) as HTMLTextAreaElement).value).not.toContain(URL);
    expect(isMismatched(ID)).toBe(false);
  });
});
