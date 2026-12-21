// The content script's side of src/proton/react-model.ts.

import type { RecurringScope } from '../tixeo/occurrences';
import { labelKey, SELECTORS } from './editor';
import { viewInstant } from './join';
import { type Ownership, ownershipOf } from './ownership';
import {
  BRIDGE_ANSWER,
  BRIDGE_CHOICE_ANSWER,
  BRIDGE_CHOICE_REQUEST,
  BRIDGE_DISPOSE,
  BRIDGE_GRID_EVENT_ANSWER,
  BRIDGE_GRID_EVENT_REQUEST,
  BRIDGE_JOIN_ANSWER,
  BRIDGE_JOIN_REQUEST,
  BRIDGE_REQUEST,
  BRIDGE_ROLE_ANSWER,
  BRIDGE_ROLE_REQUEST,
  BRIDGE_VIEW_ZONE_ANSWER,
  BRIDGE_VIEW_ZONE_REQUEST,
  BRIDGE_ZONES_ANSWER,
  BRIDGE_ZONES_REQUEST,
  bridgeEvent,
  type EventJoin,
  type EventZones,
  findEventJoin,
  findEventRole,
  findEventZones,
  findFrequencyModel,
  findGridEvent,
  findRecurringChoice,
  findViewZone,
  type GridEvent,
} from './react-model';
import type { ProtonFrequencyModel } from './recurrence';

const FREQUENCY_CONTROL = '#event-frequency-input';

/** Per-injection random nonce shared with entrypoints/proton-bridge.ts (Chrome only). */
let bridgeToken: string | null = null;

/** Generates and activates a random nonce for the page-world bridge. */
export function initBridgeToken(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  const token = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  bridgeToken = token;
  return token;
}

/** Sets or clears the bridge nonce (tests). */
export function setBridgeToken(token: string | null): void {
  bridgeToken = token;
}

/** Tells the page-world bridge to remove its listeners and clears the active nonce. */
export function disposeBridge(token: string | null = bridgeToken): void {
  if (token !== null && token !== '') {
    document.dispatchEvent(new CustomEvent(bridgeEvent(BRIDGE_DISPOSE, token)));
  }
  if (token === bridgeToken) bridgeToken = null;
}

/**
 * Proton's recurrence for this editor; `{ type: 'ONCE' }` only for the
 * quick-create popover (outside `<dialog>`, which has no frequency control),
 * null when the control or state could not be read.
 */
export function readFrequencyModel(editor: HTMLElement): ProtonFrequencyModel | null {
  const control = editor.querySelector(FREQUENCY_CONTROL) ?? editor.querySelector(SELECTORS.frequency);
  if (control === null) return editor.tagName.toUpperCase() === 'DIALOG' ? null : { type: 'ONCE' };
  const value = ask(control, findFrequencyModel, BRIDGE_REQUEST, BRIDGE_ANSWER);
  return typeof value === 'object' && value !== null && typeof (value as { type?: unknown }).type === 'string'
    ? (value as ProtonFrequencyModel)
    : null;
}

/** Controls under the event form's `model`, the first one present asked. */
const ZONE_CONTROLS = ['#event-date-input', FREQUENCY_CONTROL];

/**
 * The zones of the event's start and end in Proton's state, as Proton names
 * them (unchecked: src/proton/editor.ts `readDraft` validates them); null when
 * the state could not be read.
 */
export function readEventZones(editor: HTMLElement): EventZones | null {
  const control = ZONE_CONTROLS.map((selector) => editor.querySelector(selector)).find((found) => found !== null);
  if (control === undefined || control === null) return null;
  const value = ask(control, findEventZones, BRIDGE_ZONES_REQUEST, BRIDGE_ZONES_ANSWER);
  if (typeof value !== 'object' || value === null) return null;
  const { start, end } = value as { start?: unknown; end?: unknown };
  return { start: typeof start === 'string' ? start : null, end: typeof end === 'string' ? end : null };
}

/**
 * The zone an event's card shows its times in (unchecked: the caller
 * validates it); null when the state could not be read.
 */
export function readViewZone(card: Element): string | null {
  const target = card.querySelector('time') ?? card;
  const value = ask(target, findViewZone, BRIDGE_VIEW_ZONE_REQUEST, BRIDGE_VIEW_ZONE_ANSWER);
  return typeof value === 'string' ? value : null;
}

/**
 * Whether the user organizes the event `element` belongs to: an event's card
 * (any node inside it), or the editor (read from its form's controls, under
 * the form's model). See src/proton/ownership.ts.
 */
export function readOwnership(element: Element): Ownership {
  const control = ZONE_CONTROLS.map((selector) => element.querySelector(selector)).find((found) => found !== null);
  const value = ask(control ?? element, findEventRole, BRIDGE_ROLE_REQUEST, BRIDGE_ROLE_ANSWER);
  if (typeof value !== 'object' || value === null) return ownershipOf(null);
  const { organizer, isOrganizer } = value as { organizer?: unknown; isOrganizer?: unknown };
  if (typeof organizer !== 'boolean' || typeof isOrganizer !== 'boolean') return ownershipOf(null);
  return ownershipOf({ organizer, isOrganizer });
}

/**
 * Full snapshot of a grid cell's event (`.calendar-eventcell` or
 * `.calendar-dayeventcell`) from Proton's React state; null when unreadable or
 * not yet decrypted.
 */
export function readGridEvent(block: Element): GridEvent | null {
  const value = ask(block, findGridEvent, BRIDGE_GRID_EVENT_REQUEST, BRIDGE_GRID_EVENT_ANSWER);
  if (typeof value !== 'object' || value === null) return null;
  const record = value as Record<string, unknown>;
  if (
    typeof record.start !== 'number' ||
    typeof record.end !== 'number' ||
    typeof record.tzid !== 'string' ||
    typeof record.isAllDay !== 'boolean' ||
    typeof record.subject !== 'string' ||
    typeof record.description !== 'string' ||
    !Array.isArray(record.attendeesEmails)
  ) {
    return null;
  }
  return value as GridEvent;
}

/**
 * The join link and times of the event a block of the grid shows (see
 * src/proton/react-model.ts `findEventJoin`); null when the state could not
 * be read, or the event is not decrypted yet.
 */
export function readEventJoin(block: Element): EventJoin | null {
  const value = ask(block, findEventJoin, BRIDGE_JOIN_REQUEST, BRIDGE_JOIN_ANSWER);
  if (typeof value !== 'object' || value === null) return null;
  const { link, start, end, tzid } = value as Record<string, unknown>;
  if (typeof start !== 'number' || typeof end !== 'number' || typeof tzid !== 'string') return null;
  return { link: typeof link === 'string' ? link : null, start, end, tzid };
}

/**
 * The start and end (ms) of the event an event's card shows, from Proton's
 * state rather than from the card's `<time datetime>`: measured live
 * (2026-12-14), an event from 23:00 to midnight shows two consecutive days
 * ("23:00 - 00:00") with both `<time>` tags using `datetime="2026-12-16"`. The same
 * `event` and `tzid` as a block of the grid (src/proton/react-model.ts
 * `findEventJoin`), found above the card. Null when the state cannot be read.
 */
export function readCardTimes(card: Element): { start: number; end: number } | null {
  const join = readEventJoin(card.querySelector('time') ?? card);
  if (join === null) return null;
  const start = viewInstant(join.start, join.tzid);
  const end = viewInstant(join.end, join.tzid);
  return Number.isFinite(start) && Number.isFinite(end) && end > start ? { start, end } : null;
}

const SCOPES: Record<number, RecurringScope> = { 1: 'all', 2: 'future', 3: 'single' };

/**
 * The occurrences a "Which event..." prompt applies to, or null when the
 * prompt is not about a recurring event (or its state cannot be read).
 */
export function readRecurringScope(prompt: Element): RecurringScope | null {
  // A radio leads to SelectRecurringType's props; without one, the buttons
  // lead to the modal's (a single type offered).
  const target =
    prompt.querySelector('input[name="recurringType"]:checked') ??
    prompt.querySelector('input[name="recurringType"]') ??
    prompt.querySelector('button');
  if (target === null) return null;
  const value = ask(target, findRecurringChoice, BRIDGE_CHOICE_REQUEST, BRIDGE_CHOICE_ANSWER) as {
    types?: unknown;
    type?: unknown;
  } | null;
  if (typeof value !== 'object' || value === null || !Array.isArray(value.types)) return null;
  const types = value.types.filter((t): t is number => typeof t === 'number');
  // The checked radio is the truth (the props can be stale). Which type it
  // stands for: its label, in a language we know; else its place, Proton
  // drawing them in a fixed order (single, future, all) among the offered
  // types. A label naming another type than its place wins: Proton reordered.
  const radios = [...prompt.querySelectorAll<HTMLInputElement>('input[name="recurringType"]')];
  const checked = radios.findIndex((radio) => radio.checked);
  const drawn = RADIO_ORDER.filter((t) => types.includes(t));
  const named = checked < 0 ? null : typeOfLabel(radioLabel(radios[checked] as HTMLInputElement));
  const type =
    radios.length > 0
      ? named !== null
        ? types.includes(named)
          ? named
          : null
        : radios.length === drawn.length && checked >= 0
          ? drawn[checked]
          : null
      : types.length === 1
        ? types[0]
        : typeof value.type === 'number'
          ? value.type
          : null;
  return type === undefined || type === null ? null : (SCOPES[type] ?? null);
}

/** SelectRecurringType's order: SINGLE, FUTURE, ALL. */
const RADIO_ORDER = [3, 2, 1] as const;

/**
 * Each type's label in Proton's prompt, as `labelKey` gives them (French
 * measured 2026-12-11; English from Proton's sources). 3 single, 2 future, 1 all.
 */
const TYPE_LABELS: ReadonlyMap<string, number> = new Map([
  ['cet evenement', 3],
  ['cet evenement et les suivants', 2],
  ['tous les evenements', 1],
  ['this event', 3],
  ['this and future events', 2],
  ['this and all future events', 2],
  ['all events', 1],
]);

function typeOfLabel(label: string): number | null {
  return TYPE_LABELS.get(labelKey(label)) ?? null;
}

/** The text of a radio's label: the `<label>` around it, or the one `for` it. */
function radioLabel(radio: HTMLInputElement): string {
  const label = radio.closest('label') ?? (radio.id === '' ? null : radio.ownerDocument.querySelector(`label[for="${CSS.escape(radio.id)}"]`));
  return label?.textContent ?? '';
}

/**
 * Runs a reader on the page's side of `element`: directly through Firefox's
 * `wrappedJSObject`, or by asking the page script (Chrome). Event dispatch is
 * synchronous across worlds, so the answer has arrived when dispatchEvent
 * returns, or never will.
 */
function ask(element: Element, read: (element: unknown) => unknown, request: string, reply: string): unknown {
  const page = (element as Element & { wrappedJSObject?: unknown }).wrappedJSObject;
  if (page !== undefined) {
    try {
      return parse(JSON.stringify(read(page) ?? null));
    } catch {
      return null;
    }
  }
  if (bridgeToken === null || bridgeToken === '') return null;
  const requestName = bridgeEvent(request, bridgeToken);
  const replyName = bridgeEvent(reply, bridgeToken);
  let answer: string | null = null;
  const listener = (event: Event) => {
    const detail = (event as CustomEvent<unknown>).detail;
    if (typeof detail === 'string') answer = detail;
  };
  element.addEventListener(replyName, listener);
  try {
    element.dispatchEvent(new CustomEvent(requestName, { bubbles: true }));
  } finally {
    element.removeEventListener(replyName, listener);
  }
  return answer === null ? null : parse(answer);
}

function parse(json: string): unknown {
  try {
    return JSON.parse(json) as unknown;
  } catch {
    return null;
  }
}
