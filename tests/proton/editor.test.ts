// @vitest-environment happy-dom

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { browserTimeZone } from '../../src/calendar/zone';
import {
  addressIn,
  cardStart,
  closeConferenceMenu,
  deleteClick,
  editorDeleteButton,
  editorMode,
  findEditor,
  hasOpenDialog,
  hasOpenPrompt,
  isRecurring,
  isSaveClick,
  isSaving,
  isSecondaryDialogCancel,
  participants,
  pickerZone,
  promptAnswer,
  readDraft,
  SELECTORS,
  setField,
  value,
} from '../../src/proton/editor';
import { meetingIdFrom } from '../../src/proton/meeting-text';

const FIXTURES = resolve(import.meta.dirname, '../fixtures');

function loadFixture(name: string): HTMLElement {
  document.documentElement.lang = 'fr';
  document.body.innerHTML = readFileSync(resolve(FIXTURES, name), 'utf8');
  const editor = findEditor();
  if (editor === null) throw new Error(`fixture ${name} did not contain an editor`);
  return editor;
}

beforeEach(() => {
  document.body.innerHTML = '';
  document.documentElement.lang = 'fr';
});

describe('editor DOM integration against real Proton snapshots', () => {
  it('recognises the blank full editor in create mode', () => {
    const editor = loadFixture('proton-event-editor-2026-12-10.html');
    expect(editor.tagName).toBe('DIALOG');
    expect(editorMode(editor)).toBe('create');
    expect(isRecurring(editor, 'fr')).toBe(false);

    const read = readDraft(editor, 'fr');
    expect(read.ok).toBe(true);
    if (!read.ok) return;
    expect(read.draft.subject).toBe('');
    expect(read.draft.durationMinutes).toBe(30);
    expect(read.draft.attendeesEmails).toEqual([]);
  });

  it('recognises the edit modal in edit mode and reads its meeting block', () => {
    const editor = loadFixture('proton-edit-editor-2026-12-10.html');
    expect(editorMode(editor)).toBe('edit');
    expect(meetingIdFrom(value(editor, SELECTORS.description))).toBe('00000000000000000000000000000001');

    const read = readDraft(editor, 'fr');
    expect(read.ok).toBe(true);
    if (!read.ok) return;
    expect(read.draft.subject).toBe('Test machine à états renommé');
    expect(read.draft.durationMinutes).toBe(30);
  });

  it('recognises a duplicated event as create mode while still carrying the original block', () => {
    const editor = loadFixture('proton-duplicate-editor-2026-12-10.html');
    expect(editorMode(editor)).toBe('create');
    expect(meetingIdFrom(value(editor, SELECTORS.description))).toBe('00000000000000000000000000000001');
  });

  it('recognises the quick-create popover and ignores a read-only event card', () => {
    const editor = loadFixture('proton-quick-create-popover-2026-12-10.html');
    expect(editor.classList.contains('eventpopover')).toBe(true);
    expect(editorMode(editor)).toBe('create');
    const read = readDraft(editor, 'fr');
    expect(read.ok).toBe(true);
    if (read.ok) expect(read.draft.durationMinutes).toBe(30);

    // Read-only popover has no #event-title-input.
    document.body.innerHTML = '<div class="eventpopover"><h1>Événement en lecture seule</h1></div>';
    expect(findEditor()).toBeNull();
  });

  it('rejects all-day events and inverted time ranges', () => {
    const editor = loadFixture('proton-event-editor-2026-12-10.html');
    const allDay = editor.querySelector<HTMLInputElement>(SELECTORS.allDay);
    if (allDay === null) throw new Error('missing all-day checkbox');
    allDay.checked = true;
    expect(readDraft(editor, 'fr').ok).toBe(false);

    allDay.checked = false;
    setField(editor, SELECTORS.endTime, '14:00');
    const inverted = readDraft(editor, 'fr');
    expect(inverted.ok).toBe(false);
  });

  it('writes fields through prototype setters and dispatches input and change events', () => {
    const editor = loadFixture('proton-event-editor-2026-12-10.html');
    const location = editor.querySelector<HTMLInputElement>(SELECTORS.location);
    const description = editor.querySelector<HTMLTextAreaElement>(SELECTORS.description);
    if (location === null || description === null) throw new Error('missing inputs');

    const locInput = vi.fn();
    const descChange = vi.fn();
    location.addEventListener('input', locInput);
    description.addEventListener('change', descChange);

    expect(setField(editor, SELECTORS.location, 'https://cloud.tixeo.com/meet/meeting/join?umi=abc')).toBe(true);
    expect(setField(editor, SELECTORS.description, 'Nouvelle description')).toBe(true);
    expect(setField(editor, '#missing-field', 'x')).toBe(false);

    expect(value(editor, SELECTORS.location)).toBe('https://cloud.tixeo.com/meet/meeting/join?umi=abc');
    expect(value(editor, SELECTORS.description)).toBe('Nouvelle description');
    expect(locInput).toHaveBeenCalledTimes(1);
    expect(descChange).toHaveBeenCalledTimes(1);
  });

  it('reads participants from title when it carries an email and falls back to participant-row:email otherwise', () => {
    const editor = loadFixture('proton-event-editor-2026-12-10.html');
    const container = document.createElement('div');
    container.innerHTML = `
      <div data-testid="participant-row" title="alice.long.address@example.com">
        <span data-testid="participant-row:email">alice.long…</span>
      </div>
      <div data-testid="participant-row" title="Bob Martin">
        <span data-testid="participant-row:email">bob@example.com</span>
      </div>
      <div data-testid="participant-row" title="Sans adresse">
        <span data-testid="participant-row:email">pas-un-mail</span>
      </div>
    `;
    editor.append(container);
    expect(participants(editor)).toEqual(['alice.long.address@example.com', 'bob@example.com']);
  });

  it('reads a contact\'s address, not its « Name <address> » title (Proton, 2026-12-14)', () => {
    const editor = loadFixture('proton-event-editor-2026-12-10.html');
    const container = document.createElement('div');
    // As Proton renders a participant picked from the user's contacts.
    container.innerHTML = `
      <div class="flex flex-1 py-1 pr-1" title="Camille MOREL &lt;cmorel@example.com&gt;" data-testid="participant-row">
        <div class="text-ellipsis"><span class="text-semibold text-sm" data-testid="participant-row:contact-name">Camille MOREL</span><span class="color-weak ml-1 text-sm" data-testid="participant-row:contact-email">cmorel@example.com</span></div>
      </div>
      <div data-testid="participant-row" title="Nom seul">
        <span data-testid="participant-row:contact-email">alex@example.com</span>
      </div>
    `;
    editor.append(container);
    expect(participants(editor)).toEqual(['cmorel@example.com', 'alex@example.com']);
  });

  it('reads the compact editor\'s participants, shown with their busy times (Proton, 2026-12-14)', () => {
    const editor = loadFixture('proton-quick-create-popover-2026-12-10.html');
    const container = document.createElement('div');
    // As the "New event" popover renders a typed address and a contact.
    container.innerHTML = `
      <div class="flex flex-1 p-1" title="personne.test@example.com" data-testid="busy-participant">
        <div class="text-ellipsis"><span data-testid="busy-participant:email">personne.test@example.com</span></div>
      </div>
      <div class="flex flex-1 p-1" title="Camille MOREL &lt;cmorel@example.com&gt;" data-testid="busy-participant">
        <div class="text-ellipsis"><span data-testid="busy-participant:contact-name">Camille MOREL</span><span data-testid="busy-participant:contact-email">cmorel@example.com</span></div>
      </div>
    `;
    editor.append(container);
    expect(participants(editor)).toEqual(['personne.test@example.com', 'cmorel@example.com']);
  });

  it('takes no address out of a name, a cut address or « Name <not an address> »', () => {
    expect(addressIn('Camille MOREL <cmorel@example.com>')).toBe('cmorel@example.com');
    expect(addressIn('  bob@example.com ')).toBe('bob@example.com');
    expect(addressIn('Bob Martin')).toBeNull();
    expect(addressIn('alice.long…')).toBeNull();
    expect(addressIn('Bob <pas une adresse>')).toBeNull();
    expect(addressIn('a@b.c, d@e.f')).toBeNull();
    expect(addressIn(null)).toBeNull();

    // Linear-time guard against ReDoS on pathological domain input.
    const started = performance.now();
    expect(addressIn(`a@${'b.'.repeat(15_000)}`)).toBeNull();
    expect(performance.now() - started).toBeLessThan(100);
  });

  it('closes only the dropdown toggle inside the given editor', () => {
    const editor = loadFixture('proton-event-editor-2026-12-10.html');
    const outsideToggle = document.createElement('button');
    outsideToggle.dataset.testid = 'dropdown-button';
    outsideToggle.setAttribute('aria-expanded', 'true');
    document.body.prepend(outsideToggle);

    const insideToggle = editor.querySelector<HTMLButtonElement>('[data-testid="dropdown-button"]');
    if (insideToggle === null) throw new Error('missing dropdown-button in fixture');
    insideToggle.setAttribute('aria-expanded', 'true');

    const outsideClick = vi.fn();
    const insideClick = vi.fn();
    outsideToggle.addEventListener('click', outsideClick);
    insideToggle.addEventListener('click', insideClick);

    closeConferenceMenu(editor);
    expect(outsideClick).not.toHaveBeenCalled();
    expect(insideClick).toHaveBeenCalledTimes(1);
  });

  it('still detects edit mode even if Proton adds a data-testid to the Delete button', () => {
    const editor = loadFixture('proton-edit-editor-2026-12-10.html');
    const deleteButton = editor.querySelector('.modal-two-footer button[type="button"]:not([data-testid])');
    if (deleteButton === null) throw new Error('missing delete button in edit fixture');
    deleteButton.setAttribute('data-testid', 'edit-event-modal:delete');
    expect(editorMode(editor)).toBe('edit');
  });

  it('detects in-flight save state and open modal dialogs', () => {
    const editor = loadFixture('proton-edit-editor-2026-12-10.html');
    expect(hasOpenDialog()).toBe(true);
    expect(isSaving(editor)).toBe(false);
    const saveButton = editor.querySelector<HTMLButtonElement>(SELECTORS.saveButton);
    if (saveButton === null) throw new Error('missing save button');
    saveButton.setAttribute('aria-busy', 'true');
    expect(isSaving(editor)).toBe(true);

    document.body.innerHTML = '';
    expect(hasOpenDialog()).toBe(false);
  });

  it('distinguishes cancel clicks from confirm clicks inside a stacked confirmation dialog', () => {
    const editor = loadFixture('proton-edit-editor-2026-12-10.html');
    const confirmDialog = document.createElement('dialog');
    confirmDialog.className = 'modal-two-dialog';
    confirmDialog.innerHTML = `
      <button type="button" data-testid="modal:close" class="button button-ghost-weak">×</button>
      <label><input type="radio" name="scope" /> Cet événement</label>
      <div class="modal-two-footer">
        <button type="button" class="button button-outline-weak">Annuler</button>
        <button type="button" class="button button-solid-norm">Envoyer</button>
        <button type="submit" class="button button-solid-norm">Enregistrer</button>
      </div>
    `;
    document.body.append(confirmDialog);

    const closeBtn = confirmDialog.querySelector('[data-testid="modal:close"]');
    const cancelBtn = confirmDialog.querySelector('.button-outline-weak');
    const sendBtn = confirmDialog.querySelector('button[type="button"].button-solid-norm');
    const submitBtn = confirmDialog.querySelector('button[type="submit"]');
    const radio = confirmDialog.querySelector('input[type="radio"]');
    const editorCancel = editor.querySelector(SELECTORS.cancelButton);

    expect(isSecondaryDialogCancel(closeBtn, editor)).toBe(true);
    expect(isSecondaryDialogCancel(cancelBtn, editor)).toBe(true);
    expect(isSecondaryDialogCancel(sendBtn, editor)).toBe(false);
    expect(isSecondaryDialogCancel(submitBtn, editor)).toBe(false);
    expect(isSecondaryDialogCancel(radio, editor)).toBe(false);
    expect(isSecondaryDialogCancel(editorCancel, editor)).toBe(false);
  });
});

describe('deleting an event (captures of 2026-12-11)', () => {
  const html = (name: string) => readFileSync(resolve(FIXTURES, name), 'utf8');

  it('reads the meeting and the occurrence from the card whose « Supprimer l’événement » was clicked', () => {
    document.body.innerHTML = html('proton-event-popover-2026-12-11.html');
    const button = document.querySelector('[data-testid="event-popover:delete"]');
    const click = deleteClick(button?.querySelector('svg') ?? button ?? null);
    expect(click?.from).toBe('card');
    expect(meetingIdFrom(click?.description ?? '')).toBe('00000000000000000000000000000001');
    // <time datetime="2026-12-10"> and <time datetime="17:00">, local time.
    expect(click?.occurrenceStart).toBe(new Date(2026, 11, 10, 17, 0).toISOString());
    expect(deleteClick(document.querySelector('[data-testid="event-popover:edit"]'))).toBeNull();
  });

  it('reads the card’s times in the zone Proton shows the calendar in', () => {
    // View in New York (measured 2026-12-11): a 16:00 Paris event shows 10:00.
    document.body.innerHTML =
      '<div class="eventpopover"><time datetime="2026-12-17">jeu.</time><time datetime="10:00">10:00</time>' +
      '<button data-testid="event-popover:delete"></button></div>';
    expect(cardStart(document.querySelector('.eventpopover') as Element, 'America/New_York')).toBe('2026-12-17T15:00:00.000Z');
    const click = deleteClick(document.querySelector('[data-testid="event-popover:delete"]'), () => 'America/New_York');
    expect(click?.occurrenceStart).toBe('2026-12-17T15:00:00.000Z');
    // An unknown zone: the browser's, as before.
    expect(cardStart(document.querySelector('.eventpopover') as Element, 'Nowhere/Else')).toBe(new Date(2026, 11, 17, 10, 0).toISOString());
  });

  it('has no start for an all-day card', () => {
    document.body.innerHTML = '<div class="eventpopover"><time datetime="2026-12-10">jeu.</time></div>';
    expect(cardStart(document.querySelector('.eventpopover') as Element)).toBeNull();
  });

  it('applies the 23:00 → 00:00 previous-day fix in cardStart and ignores <time> outside .eventpopover-header', () => {
    document.body.innerHTML =
      '<div class="eventpopover">' +
      '<header class="eventpopover-header">' +
      '<time datetime="2026-12-16">mar., 15 déc. 2026</time> <time datetime="23:00">23:00</time>–' +
      '<time datetime="2026-12-16">mer., 16 déc. 2026</time> <time datetime="00:00">00:00</time>' +
      '</header>' +
      '<div class="body"><time datetime="2099-01-01">2099</time><time datetime="09:00">09:00</time></div>' +
      '</div>';
    expect(cardStart(document.querySelector('.eventpopover') as Element, 'Europe/Paris')).toBe('2026-12-15T22:00:00.000Z');
  });

  it('reads the card description without gluing adjacent link and text nodes', () => {
    const id = '0123456789abcdef0123456789abcdef';
    document.body.innerHTML =
      '<div class="eventpopover">' +
      '<header class="eventpopover-header"><button data-testid="event-popover:delete"></button></header>' +
      `<div class="text-pre-wrap">———— Réunion Tixeo ————\nRejoindre la réunion : <a href="https://cloud.tixeo.com/meet/meeting/join?umi=${id}">https://cloud.tixeo.com/meet/meeting/join?umi=${id}</a><span>Code PIN : 123456</span>\n————————————————</div>` +
      '</div>';
    const click = deleteClick(document.querySelector('[data-testid="event-popover:delete"]'));
    expect(click?.from).toBe('card');
    expect(meetingIdFrom(click?.description ?? '')).toBe(id);
  });

  it('takes the occurrence’s start from Proton’s state before the card’s header', () => {
    document.body.innerHTML = html('proton-event-popover-2026-12-11.html');
    const click = deleteClick(
      document.querySelector('[data-testid="event-popover:delete"]'),
      () => 'Europe/Paris',
      () => '2026-12-15T22:00:00.000Z',
    );
    expect(click?.occurrenceStart).toBe('2026-12-15T22:00:00.000Z');
  });

  it('reads it from the edit form’s « Supprimer », not from its other buttons', () => {
    const editor = loadFixture('proton-edit-editor-2026-12-10.html');
    const footer = editor.querySelector(SELECTORS.modalFooter);
    const buttons = [...(footer?.querySelectorAll('button') ?? [])];
    const remove = buttons.find((b) => b.type === 'button' && !b.matches(SELECTORS.cancelButton));
    expect(remove).toBeDefined();
    const click = deleteClick(remove ?? null);
    expect(click?.from).toBe('editor');
    expect(meetingIdFrom(click?.description ?? '')).toBe('00000000000000000000000000000001');
    expect(deleteClick(editor.querySelector(SELECTORS.cancelButton))).toBeNull();
    expect(deleteClick(editor.querySelector(SELECTORS.saveButton))).toBeNull();
  });

  describe('when Proton changes its footer', () => {
    const footerButtons = (editor: HTMLElement) =>
      [...editor.querySelectorAll<HTMLButtonElement>(`${SELECTORS.modalFooter} button`)];
    const byText = (editor: HTMLElement, text: string) =>
      footerButtons(editor).find((button) => button.textContent?.trim() === text) as HTMLButtonElement;

    it('never takes Cancel for Delete when its testid is renamed', () => {
      for (const name of ['proton-edit-editor-2026-12-10.html', 'proton-event-editor-2026-12-10.html', 'proton-duplicate-editor-2026-12-10.html']) {
        const editor = loadFixture(name);
        const cancel = byText(editor, 'Annuler');
        cancel.setAttribute('data-testid', 'event-modal:dismiss');
        expect(deleteClick(cancel)).toBeNull();
        expect(editorMode(editor)).toBe(name.includes('edit-editor') ? 'edit' : 'create');
      }
    });

    it('never takes Cancel for Delete when its testid is gone (known language)', () => {
      const edit = loadFixture('proton-edit-editor-2026-12-10.html');
      byText(edit, 'Annuler').removeAttribute('data-testid');
      expect(editorDeleteButton(edit)).toBe(byText(edit, 'Supprimer'));
      expect(deleteClick(byText(edit, 'Annuler'))).toBeNull();

      // A copy keeps the original's block: Cancel taken for Delete would delete the original's meeting.
      const copy = loadFixture('proton-duplicate-editor-2026-12-10.html');
      byText(copy, 'Annuler').removeAttribute('data-testid');
      expect(editorMode(copy)).toBe('create');
      expect(deleteClick(byText(copy, 'Annuler'))).toBeNull();
    });

    it('recognises nothing rather than guess, in an unknown language without testids', () => {
      const editor = loadFixture('proton-edit-editor-2026-12-10.html');
      const cancel = byText(editor, 'Annuler');
      cancel.removeAttribute('data-testid');
      cancel.textContent = 'Abbrechen';
      byText(editor, 'Supprimer').textContent = 'Löschen';
      expect(editorDeleteButton(editor)).toBeNull();
      expect(editorMode(editor)).toBe('create');
      expect(deleteClick(cancel)).toBeNull();
    });

    it('finds Delete by its label among other buttons without testid', () => {
      const editor = loadFixture('proton-edit-editor-2026-12-10.html');
      const extra = document.createElement('button');
      extra.type = 'button';
      extra.textContent = 'Plus';
      byText(editor, 'Supprimer').before(extra);
      expect(editorDeleteButton(editor)).toBe(byText(editor, 'Supprimer'));
      expect(deleteClick(extra)).toBeNull();
    });
  });

  it('knows a click on « Enregistrer », even if Proton renames its testid or stops submitting', () => {
    for (const name of ['proton-edit-editor-2026-12-10.html', 'proton-quick-create-popover-2026-12-10.html']) {
      const editor = loadFixture(name);
      const save = editor.querySelector<HTMLButtonElement>(SELECTORS.saveButton) as HTMLButtonElement;
      expect(isSaveClick(save, editor)).toBe(true);
      save.setAttribute('data-testid', 'event-modal:submit');
      expect(isSaveClick(save, editor)).toBe(true);
      save.type = 'button';
      expect(isSaveClick(save, editor)).toBe(true); // by its label
      expect(isSaveClick(editor.querySelector(SELECTORS.title), editor)).toBe(false);
    }
    const editor = loadFixture('proton-edit-editor-2026-12-10.html');
    expect(isSaveClick(editor.querySelector(SELECTORS.cancelButton), editor)).toBe(false);
  });

  it('ignores the footer of a creation form', () => {
    const editor = loadFixture('proton-event-editor-2026-12-10.html');
    for (const button of editor.querySelectorAll(`${SELECTORS.modalFooter} button`)) {
      expect(deleteClick(button)).toBeNull();
    }
  });

  it('reads the recurring prompts: radios, red or blue confirm', () => {
    for (const [name, confirmLabel] of [
      ['proton-recurring-delete-prompt-2026-12-11.html', 'Supprimer'],
      ['proton-recurring-update-prompt-2026-12-11.html', 'Mettre à jour'],
    ] as const) {
      document.body.innerHTML = html(name);
      const buttons = [...document.querySelectorAll(`${SELECTORS.prompt} button`)];
      const confirm = buttons.find((b) => b.textContent?.trim() === confirmLabel) ?? null;
      const cancel = buttons.find((b) => b.textContent?.trim() === 'Annuler') ?? null;
      expect(promptAnswer(confirm)).toEqual({ answer: 'confirm', recurring: true });
      expect(promptAnswer(cancel)).toEqual({ answer: 'cancel', recurring: true });
    }
  });

  it('tells confirming Proton’s prompt from cancelling it', () => {
    document.body.innerHTML = html('proton-delete-prompt-2026-12-11.html');
    expect(hasOpenPrompt()).toBe(true);
    const [confirm, cancel] = [...document.querySelectorAll(`${SELECTORS.prompt} button`)];
    expect(promptAnswer(confirm ?? null)).toEqual({ answer: 'confirm', recurring: false });
    expect(promptAnswer(cancel ?? null)).toEqual({ answer: 'cancel', recurring: false });
    expect(promptAnswer(document.querySelector('h1'))).toBeNull();
  });

  it('sees a recurring event’s prompt by its choice of occurrences', () => {
    document.body.innerHTML = html('proton-delete-prompt-2026-12-11.html');
    document.querySelector('.modal-two-content')?.insertAdjacentHTML('beforeend', '<input type="radio" name="scope">');
    expect(promptAnswer(document.querySelector(`${SELECTORS.prompt} button`))).toEqual({ answer: 'confirm', recurring: true });
  });
});

describe('readDraft in the event’s zones', () => {
  // Measured live on 2026-12-11: Dec 17, 2026, 06:00 in New York to 21:30 in Vladivostok.
  function editorAt(): HTMLElement {
    const editor = loadFixture('proton-event-editor-2026-12-10.html');
    setField(editor, SELECTORS.startDate, '17 déc. 2026');
    setField(editor, SELECTORS.startTime, '06:00');
    setField(editor, SELECTORS.endDate, '17 déc. 2026');
    setField(editor, SELECTORS.endTime, '21:30');
    return editor;
  }

  function addPickers(editor: HTMLElement, start: string, end: string): void {
    const picker = (id: string, testid: string, label: string) =>
      `<button type="button" id="${id}" data-testid="${testid}" aria-label="${label}"></button>`;
    editor.insertAdjacentHTML(
      'beforeend',
      picker('event-start-timezone-select', 'create-event-modal/start:time-zone-dropdown', start) +
        picker('event-end-timezone-select', 'create-event-modal/end:time-zone-dropdown', end),
    );
  }

  const draftOf = (read: ReturnType<typeof readDraft>) => (read.ok ? read.draft : null);
  const measured = { startDate: '2026-12-17T11:00:00.000Z', durationMinutes: 30, timeZone: 'America/New_York' };

  it('reads the start and the end each in its own zone from Proton’s state', () => {
    const read = readDraft(editorAt(), 'fr', { start: 'America/New_York', end: 'Asia/Vladivostok' });
    expect(draftOf(read)).toMatchObject(measured);
  });

  it('falls back on the zone pickers’ labels when the state has none', () => {
    const editor = editorAt();
    addPickers(editor, 'GMT-5 • America/New_York', 'GMT+10 • Asia/Vladivostok');
    expect(draftOf(readDraft(editor, 'fr'))).toMatchObject(measured);
    // An unknown zone in the state is no zone.
    expect(draftOf(readDraft(editor, 'fr', { start: 'Nowhere/Unknown', end: null }))).toMatchObject(measured);
  });

  it('reads in the browser’s zone without a zone anywhere, as before', () => {
    const editor = editorAt();
    addPickers(editor, 'GMT-5', 'nonsense • Nowhere/Unknown');
    const read = readDraft(editor, 'fr', null);
    expect(draftOf(read)).toMatchObject({
      startDate: new Date(2026, 11, 17, 6).toISOString(),
      durationMinutes: 15 * 60 + 30,
      timeZone: browserTimeZone(),
    });
  });

  it('still refuses an end before the start, compared as instants', () => {
    // 06:00 in New York is 20:00 in Vladivostok: 19:00 there ends before it starts.
    const editor = editorAt();
    setField(editor, SELECTORS.endTime, '19:00');
    expect(readDraft(editor, 'fr', { start: 'America/New_York', end: 'Asia/Vladivostok' }).ok).toBe(false);
    expect(readDraft(editor, 'fr', { start: 'America/New_York', end: 'America/New_York' }).ok).toBe(true);
  });

  it('takes the IANA name after « • » in a picker’s label', () => {
    expect(pickerZone('GMT-5 • America/New_York')).toBe('America/New_York');
    expect(pickerZone('GMT+10 • Asia/Vladivostok')).toBe('Asia/Vladivostok');
    expect(pickerZone('America/New_York')).toBeNull();
    expect(pickerZone('GMT • Nowhere/Unknown')).toBeNull();
    expect(pickerZone(null)).toBeNull();
  });
});
