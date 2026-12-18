// Everything that knows the shape of Proton Calendar's event editor.
//
// Measured on calendar.proton.me, web client 5.0.145, 2026-12-10 (a copy of
// the editor's HTML is in tests/fixtures/). When Proton changes its markup,
// this file is the one to update. Ids and `data-testid`s are preferred over
// classes: Proton sets them for its own tests and they move less. The
// quick-create popover was added on the same day (copy in tests/fixtures/ too).

import { browserTimeZone, instantIn, isTimeZone, type WallTime } from '../calendar/zone';
import { protonMessagesFor } from '../shared/i18n/proton';
import type { MeetingDraft } from '../shared/messages';
import { type CalendarDate, type ClockTime, parseProtonDate, parseProtonTime } from './date-parse';
import type { EventZones } from './react-model';

export const SELECTORS = {
  /**
   * The full editor (a modal: "n", "Edit", "More options") or the
   * quick-create popover opened by a click on the grid. Both carry the same
   * field ids. The event's read-only card is also an `.eventpopover`, but has
   * no title input, so it is never taken for an editor.
   */
  editor: 'dialog.modal-two-dialog, .eventpopover',
  dialog: 'dialog.modal-two-dialog',
  modalFooter: '.modal-two-footer',
  cancelButton: '[data-testid="event-creation-modal:cancel-event-creation"]',
  saveButton: '[data-testid="create-event-modal:save"], [data-testid="create-event-popover:save"]',
  title: '#event-title-input',
  startDate: '#event-date-input',
  startTime: '#event-startTime',
  endDate: '#event-endDate',
  endTime: '#event-endTime',
  allDay: '#event-allday-checkbox',
  location: '#event-location-input',
  description: '#event-description-input',
  frequency: '[data-testid="event-modal/frequency:select"]',
  /**
   * The zone pickers, drawn only once "Show time zones"
   * (`show-tz`) is clicked; `aria-label="GMT-5 • America/New_York"` (measured
   * 2026-12-11).
   */
  startZone: '#event-start-timezone-select, [data-testid="create-event-modal/start:time-zone-dropdown"]',
  endZone: '#event-end-timezone-select, [data-testid="create-event-modal/end:time-zone-dropdown"]',
  /**
   * A participant: `participant-row` in the full editor, `busy-participant` in
   * the compact one (the "New event" popover and clicking a slot) and
   * wherever busy times are shown (measured 2026-12-14). The organizer is not
   * one of them.
   */
  participantRow: '[data-testid="participant-row"], [data-testid="busy-participant"]',
  /**
   * The row's address: `…:email` for an address typed in, `…:contact-email`
   * for one of the user's contacts, whose row's `title` is then "Name
   * <address>" (measured 2026-12-14).
   */
  participantEmail: [
    '[data-testid="participant-row:email"]',
    '[data-testid="participant-row:contact-email"]',
    '[data-testid="busy-participant:email"]',
    '[data-testid="busy-participant:contact-email"]',
  ].join(', '),
  /** Portal rendered at the end of <body> while the menu is open. */
  conferenceMenu: '.video-conference-dropdown-content',
  conferenceMenuToggle: '[data-testid="dropdown-button"][aria-expanded="true"]',
  /** The event's read-only card, opened by a click on the event (2026-12-11). */
  card: '.eventpopover',
  cardDelete: '[data-testid="event-popover:delete"]',
  /**
   * Proton's confirmation ("Delete event"). Its buttons carry no
   * testid: confirm is the red `submit`, cancel a `reset`. A recurring event's
   * prompt asks which occurrences with radio buttons. Copy in tests/fixtures/.
   */
  prompt: 'dialog.modal-two-dialog.prompt',
} as const;

/**
 * `edit` when the editor shows an existing event, `create` otherwise —
 * including "Duplicate event", which opens as a creation. Only the edit
 * form has a "Delete" button in its footer (`editorDeleteButton`). When
 * unsure, `create`: a copy taken for its original would move the original's
 * meeting, while an event taken for a copy only shows the copy's notice.
 */
export function editorMode(editor: HTMLElement): 'create' | 'edit' {
  return editorDeleteButton(editor) === null ? 'create' : 'edit';
}

/**
 * The edit form's "Delete" button, recognised for what it is rather than as
 * "the footer's other button": were Proton to rename Cancel's testid, Cancel
 * would otherwise be taken for it, and Cancel then "Discard changes?"
 * for a deletion. Footer of the edit form (measured
 * 2026-12-10, copies in tests/fixtures/): Cancel (`type="button"`, testid
 * `event-creation-modal:cancel-event-creation`), Delete (`type="button"`, no
 * testid), Save (`submit`). A candidate is a footer `type="button"`
 * that is not Cancel by its testid or its label, and carries no testid or one
 * that says `delete` (Proton's testids name what a button does). Exactly one
 * candidate, or one of them labelled Delete; null otherwise.
 */
export function editorDeleteButton(editor: Element): HTMLButtonElement | null {
  const footer = editor.querySelector(SELECTORS.modalFooter);
  if (footer === null) return null;
  const candidates = [...footer.querySelectorAll<HTMLButtonElement>('button[type="button"]')].filter((button) => {
    const testid = button.getAttribute('data-testid')?.toLowerCase() ?? null;
    if (button.matches(SELECTORS.cancelButton) || testid?.includes('cancel') === true) return false;
    if (CANCEL_LABELS.has(labelKey(button.textContent))) return false;
    return testid === null || testid.includes('delete');
  });
  if (candidates.length === 1) return candidates[0] ?? null;
  const labelled = candidates.filter((button) => DELETE_LABELS.has(labelKey(button.textContent)));
  return labelled.length === 1 ? (labelled[0] ?? null) : null;
}

/** Proton's labels, as `labelKey` gives them (French measured; English from Proton's sources). */
const CANCEL_LABELS: ReadonlySet<string> = new Set(['annuler', 'cancel']);
const DELETE_LABELS: ReadonlySet<string> = new Set(['supprimer', 'delete']);

/** A label for comparison: no accents, no case, single spaces. */
export function labelKey(text: string | null | undefined): string {
  return (text ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

/**
 * Whether a click landed on the editor's "Save" button. The save is followed
 * by the form's `submit`; the click is a second sign, should Proton save
 * without submitting the form: missing the save would take the editor's
 * closing for an abandon, and delete the meeting of a saved event. Known by
 * its testid, by being the editor's submit button, or by its label.
 */
export function isSaveClick(target: EventTarget | null, editor: HTMLElement): boolean {
  if (!(target instanceof Element)) return false;
  const button = target.closest('button');
  if (button === null || !editor.contains(button)) return false;
  return button.matches(SELECTORS.saveButton) || button.type === 'submit' || SAVE_LABELS.has(labelKey(button.textContent));
}

const SAVE_LABELS: ReadonlySet<string> = new Set(['enregistrer', 'save']);

/** True while Proton's save button reports an in-flight save (`aria-busy="true"`). */
export function isSaving(editor: HTMLElement): boolean {
  return editor.querySelector<HTMLButtonElement>(SELECTORS.saveButton)?.getAttribute('aria-busy') === 'true';
}

/** True while any Proton modal dialog (editor or confirmation) is open. */
export function hasOpenDialog(root: ParentNode = document): boolean {
  return root.querySelector(SELECTORS.dialog) !== null;
}

/**
 * Whether a click landed on a cancel/dismiss button inside a secondary Proton
 * dialog stacked above the editor (e.g. "Send invitations?").
 *
 * Returns false for clicks inside the editor itself, outside any dialog, on
 * non-button controls (radios), or on a primary/confirm button so confirming a
 * save never clears the pending save.
 */
export function isSecondaryDialogCancel(target: EventTarget | null, editor: HTMLElement): boolean {
  if (!(target instanceof Element)) return false;
  if (editor.contains(target)) return false;
  const dialog = target.closest(SELECTORS.dialog);
  if (dialog === null) return false;
  const button = target.closest('button');
  if (button === null) return false;
  if (button.getAttribute('data-testid') === 'modal:close') return true;
  if (button.type === 'submit') return false;
  if (button.classList.contains('button-solid-norm') || button.classList.contains('button-solid-danger')) return false;
  return true;
}

/** The open event editor (full or quick-create), recognised by its title field. */
export function findEditor(root: ParentNode = document): HTMLElement | null {
  const title = root.querySelector<HTMLInputElement>(SELECTORS.title);
  return title?.closest<HTMLElement>(SELECTORS.editor) ?? null;
}

export type ReadResult =
  | { readonly ok: true; readonly draft: MeetingDraft }
  | { readonly ok: false; readonly message: string };

/**
 * The meeting the editor describes. The form shows each time as a wall time in
 * the event's zone for it, which Proton may keep apart from the browser's and
 * from each other (start in New York, end in Vladivostok): `zones` from its
 * state (src/proton/frequency-reader.ts `readEventZones`), else the zone
 * pickers when shown, else the browser's zone, as before. Tixeo is given the
 * start's zone.
 */
export function readDraft(editor: HTMLElement, lang: string, zones?: EventZones | null): ReadResult {
  const texts = protonMessagesFor(lang).draft;
  const allDay = editor.querySelector<HTMLInputElement>(SELECTORS.allDay);
  if (allDay?.checked === true) {
    return { ok: false, message: texts.allDay };
  }

  const startDate = parseProtonDate(value(editor, SELECTORS.startDate), lang);
  const startTime = parseProtonTime(value(editor, SELECTORS.startTime));
  const endDate = parseProtonDate(value(editor, SELECTORS.endDate), lang);
  const endTime = parseProtonTime(value(editor, SELECTORS.endTime));
  if (startDate === null || startTime === null || endDate === null || endTime === null) {
    return { ok: false, message: texts.unreadable };
  }
  const startZone = eventZone(zones?.start, editor, SELECTORS.startZone);
  const endZone = eventZone(zones?.end, editor, SELECTORS.endZone);
  const start = instantIn(wall(startDate, startTime), startZone);
  const end = instantIn(wall(endDate, endTime), endZone);
  if (Number.isNaN(start) || Number.isNaN(end)) {
    return { ok: false, message: texts.unreadable };
  }
  const durationMinutes = Math.round((end - start) / 60_000);
  if (durationMinutes <= 0) {
    return { ok: false, message: texts.endBeforeStart };
  }

  return {
    ok: true,
    draft: {
      subject: value(editor, SELECTORS.title),
      startDate: new Date(start).toISOString(),
      durationMinutes,
      timeZone: startZone,
      attendeesEmails: participants(editor),
    },
  };
}

/** The first known zone of: Proton's state, the picker's label, the browser's. */
function eventZone(fromState: string | null | undefined, editor: HTMLElement, picker: string): string {
  if (isTimeZone(fromState)) return fromState;
  const shown = pickerZone(editor.querySelector(picker)?.getAttribute('aria-label'));
  return shown ?? browserTimeZone();
}

/** The IANA name after "·" in a picker's label (`GMT-5 • America/New_York`), when known. */
export function pickerZone(label: string | null | undefined): string | null {
  if (label === null || label === undefined) return null;
  const name = label.slice(label.lastIndexOf('•') + 1).trim();
  return label.includes('•') && isTimeZone(name) ? name : null;
}

function wall(date: CalendarDate, time: ClockTime): WallTime {
  return { year: date.year, month: date.month + 1, day: date.day, hour: time.hours, minute: time.minutes, second: 0 };
}

export function participants(editor: HTMLElement): string[] {
  return [...editor.querySelectorAll<HTMLElement>(SELECTORS.participantRow)].flatMap((row) => {
    const email = addressIn(row.getAttribute('title')) ?? addressIn(row.querySelector(SELECTORS.participantEmail)?.textContent);
    return email === null ? [] : [email];
  });
}

function isAddress(candidate: string): boolean {
  if (candidate === '' || /[\s<>]/.test(candidate)) return false;
  const at = candidate.indexOf('@');
  if (at <= 0 || candidate.indexOf('@', at + 1) !== -1) return false;
  const domain = candidate.slice(at + 1);
  const dot = domain.indexOf('.');
  return dot > 0 && dot < domain.length - 1 && !domain.endsWith('.');
}

/**
 * The address in a participant row's text: the text itself when it is one, or
 * what "Name <address>" holds between its angle brackets. Anything else —
 * a display name, an address cut short with "..." — is no address: Tixeo
 * accepts a wrong one without a word and drops the participant.
 */
export function addressIn(text: string | null | undefined): string | null {
  const trimmed = text?.trim() ?? '';
  let candidate = trimmed;
  if (trimmed.endsWith('>')) {
    const open = trimmed.lastIndexOf('<');
    if (open !== -1) {
      const inner = trimmed.slice(open + 1, -1);
      if (!inner.includes('>')) candidate = inner.trim();
    }
  }
  return isAddress(candidate) ? candidate : null;
}

export function value(editor: HTMLElement, selector: string): string {
  return editor.querySelector<HTMLInputElement | HTMLTextAreaElement>(selector)?.value ?? '';
}

/**
 * Writes a field so that Proton's React state sees it.
 *
 * Assigning `.value` alone is invisible to React, which tracks the last value
 * it set on the node; going through the prototype's setter and dispatching
 * `input` is what makes it register the change as typing would. Verified on
 * the live editor: the values survive a re-render and are what gets saved.
 */
export function setField(editor: HTMLElement, selector: string, text: string): boolean {
  const field = editor.querySelector<HTMLInputElement | HTMLTextAreaElement>(selector);
  if (field === null) return false;
  const prototype = field instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(prototype, 'value')?.set?.call(field, text);
  field.dispatchEvent(new Event('input', { bubbles: true }));
  field.dispatchEvent(new Event('change', { bubbles: true }));
  return true;
}

/** Closes the video-conference menu the way a click on its toggle would. */
export function closeConferenceMenu(editor?: HTMLElement | null): void {
  const scope: ParentNode = editor ?? document;
  scope.querySelector<HTMLButtonElement>(SELECTORS.conferenceMenuToggle)?.click();
}

/**
 * Whether the event repeats. Proton's frequency control carries only its label
 * ("Does not repeat", "Every day"...), no value, so the label is compared
 * with the "does not repeat" one. Only French (seen on the live editor) and
 * English are known; in another language the event is taken as not recurring,
 * which is how the extension behaved before this check.
 */
export function isRecurring(editor: HTMLElement, lang = document.documentElement.lang || navigator.language): boolean {
  const label = editor.querySelector(SELECTORS.frequency)?.textContent;
  return label !== undefined && label !== null && repeats(label, lang);
}

const NO_REPEAT: Record<string, readonly string[]> = {
  fr: ['ne pas repeter'],
  en: ['does not repeat', 'do not repeat'],
};

/** Pure half of isRecurring: `true` only for a known language and another label. */
export function repeats(label: string, lang: string): boolean {
  const known = NO_REPEAT[lang.toLowerCase().slice(0, 2)];
  if (known === undefined) return false;
  const key = labelKey(label);
  return key !== '' && !known.includes(key);
}

/** A click on "Delete", before Proton's confirmation. */
export interface DeleteClick {
  readonly from: 'card' | 'editor';
  /** The event's description, where its Tixeo block is. */
  readonly description: string;
  /** The occurrence's start (ISO), read from the card's `<time datetime>`; null from the editor. */
  readonly occurrenceStart: string | null;
}

/**
 * What "Delete" was just clicked on, from an event's card
 * (`event-popover:delete`) or from the edit form's footer; null for any other
 * click. Nothing is deleted yet: Proton asks for confirmation first.
 */
const BLOCK_ELEMENTS = new Set(['DIV', 'P', 'LI', 'TR', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'HEADER', 'SECTION', 'ARTICLE']);

function textWithBreaks(node: Node): string {
  if (node.nodeType === Node.TEXT_NODE) return node.nodeValue ?? '';
  if (node.nodeType !== Node.ELEMENT_NODE) return '';
  const el = node as Element;
  const tag = el.tagName.toUpperCase();
  if (tag === 'BR') return '\n';
  let out = '';
  for (const child of el.childNodes) {
    const part = textWithBreaks(child);
    if (part === '') continue;
    const isLink = child.nodeType === Node.ELEMENT_NODE && (child as Element).tagName.toUpperCase() === 'A';
    if (isLink && out !== '' && !/\s$/.test(out)) out += ' ';
    out += part;
    if (isLink && !/\s$/.test(out)) out += ' ';
  }
  return BLOCK_ELEMENTS.has(tag) ? `\n${out}\n` : out;
}

function cardDescription(card: Element): string {
  const dedicated = [...card.querySelectorAll('.text-pre-wrap')];
  if (dedicated.length > 0) return dedicated.map(textWithBreaks).join('\n').trim();
  return textWithBreaks(card).trim();
}

export function deleteClick(
  target: EventTarget | null,
  viewZone: (card: Element) => string | null = () => null,
  stateStart: (card: Element) => string | null = () => null,
): DeleteClick | null {
  if (!(target instanceof Element)) return null;
  const button = target.closest('button');
  if (button === null) return null;
  if (button.matches(SELECTORS.cardDelete)) {
    const card = button.closest(SELECTORS.card);
    if (card === null) return null;
    // Proton's state first: the header's dates can be wrong (`readCardTimes`).
    const occurrenceStart = stateStart(card) ?? cardStart(card, viewZone(card));
    return { from: 'card', description: cardDescription(card), occurrenceStart };
  }
  const editor = button.closest<HTMLElement>(SELECTORS.dialog);
  if (editor === null || editor.querySelector(SELECTORS.title) === null || editorDeleteButton(editor) !== button) return null;
  return { from: 'editor', description: value(editor, SELECTORS.description), occurrenceStart: null };
}

function cardTimeStamps(card: Element): string[] {
  const header = card.querySelector('.eventpopover-header') ?? card;
  return [...header.querySelectorAll('time[datetime]')].map((time) => time.getAttribute('datetime') ?? '');
}

/**
 * The start the card shows, from its machine-readable `<time datetime>`
 * (`2026-12-10`, then `17:00`; measured 2026-12-11). These are wall times in
 * the zone Proton shows the calendar in (`viewZone`, src/proton/react-model.ts
 * `findViewZone`), which need not be the browser's nor the event's: measured
 * with the view in New York, a 16:00 Paris event shows `10:00`. Without a
 * known zone, the browser's. Null for an all-day event or an unexpected header.
 */
export function cardStart(card: Element, viewZone?: string | null): string | null {
  const times = cardTimes(card, viewZone);
  if (times !== null) return new Date(times.start).toISOString();
  // Fallback when a card header exposes only a single start clock (no end time).
  const stamps = cardTimeStamps(card);
  const days = stamps.map((stamp) => /^(\d{4})-(\d{2})-(\d{2})$/.exec(stamp)).filter((match) => match !== null);
  const clocks = stamps.map((stamp) => /^(\d{1,2}):(\d{2})$/.exec(stamp)).filter((match) => match !== null);
  if (days.length === 0 || clocks.length !== 1) return null;
  const [day] = days;
  const [clock] = clocks;
  if (day === undefined || clock === undefined) return null;
  const at = instantIn(
    { year: Number(day[1]), month: Number(day[2]), day: Number(day[3]), hour: Number(clock[1]), minute: Number(clock[2]), second: 0 },
    isTimeZone(viewZone) ? viewZone : null,
  );
  return Number.isNaN(at) ? null : new Date(at).toISOString();
}

/**
 * The start and end the card shows (ms), read like `cardStart`. A same-day
 * event has one date and two clocks; an event over several days has two
 * dates, the end on the second. One date with an end before the start ends
 * the next day (at midnight). Null for an all-day event or an unexpected
 * header.
 */
export function cardTimes(card: Element, viewZone?: string | null): { start: number; end: number } | null {
  const stamps = cardTimeStamps(card);
  const days = stamps.map((stamp) => /^(\d{4})-(\d{2})-(\d{2})$/.exec(stamp)).filter((match) => match !== null);
  const clocks = stamps.map((stamp) => /^(\d{1,2}):(\d{2})$/.exec(stamp)).filter((match) => match !== null);
  const [firstDay] = days;
  const lastDay = days[1] ?? firstDay;
  const [startClock, endClock] = clocks;
  if (firstDay === undefined || lastDay === undefined || startClock === undefined || endClock === undefined) return null;
  const zone = isTimeZone(viewZone) ? viewZone : null;
  const dayOf = (day: RegExpExecArray) => ({ year: Number(day[1]), month: Number(day[2]), day: Number(day[3]) });
  const at = (day: { year: number; month: number; day: number }, clock: RegExpExecArray) =>
    instantIn({ ...day, hour: Number(clock[1]), minute: Number(clock[2]), second: 0 }, zone);
  let start = at(dayOf(firstDay), startClock);
  let end = at(dayOf(lastDay), endClock);
  // Two dates, the same, and an end before the start: Proton gave the start
  // the end's date (measured live, 23:00 to midnight). The start is the day before.
  if (days.length > 1 && firstDay[0] === lastDay[0] && end < start) {
    const before = new Date(Date.UTC(Number(firstDay[1]), Number(firstDay[2]) - 1, Number(firstDay[3]) - 1));
    start = at({ year: before.getUTCFullYear(), month: before.getUTCMonth() + 1, day: before.getUTCDate() }, startClock);
  }
  // One date, and an end clock before the start: the event ends the next day
  // (23:00 to 00:00, if Proton shows it so).
  if (days.length === 1 && end < start) {
    const next = new Date(Date.UTC(Number(firstDay[1]), Number(firstDay[2]) - 1, Number(firstDay[3]) + 1));
    end = at({ year: next.getUTCFullYear(), month: next.getUTCMonth() + 1, day: next.getUTCDate() }, endClock);
  }
  return Number.isNaN(start) || Number.isNaN(end) || end <= start ? null : { start, end };
}

/**
 * What a click did to Proton's confirmation prompt: `confirm` on its red
 * button, `cancel` on any other button, null outside a prompt. `recurring`
 * when the prompt asks which occurrences to delete.
 */
export function promptAnswer(
  target: EventTarget | null,
): { readonly answer: 'confirm' | 'cancel'; readonly recurring: boolean } | null {
  if (!(target instanceof Element)) return null;
  const prompt = target.closest(SELECTORS.prompt);
  const button = target.closest('button');
  if (prompt === null || button === null) return null;
  // Red "Delete" (submit or not), or the blue "Update" of the
  // recurring update prompt.
  const confirm =
    button.type === 'submit' ||
    button.classList.contains('button-solid-danger') ||
    button.classList.contains('button-solid-norm');
  return { answer: confirm ? 'confirm' : 'cancel', recurring: prompt.querySelector('input[type="radio"]') !== null };
}

/** True while a Proton confirmation prompt is open. */
export function hasOpenPrompt(root: ParentNode = document): boolean {
  return root.querySelector(SELECTORS.prompt) !== null;
}
