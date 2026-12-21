import { meetingLinkFrom } from './meeting-text';
import type { ProtonFrequencyModel, ProtonVcalDate, ProtonVcalRrule } from './recurrence';

// Reaching Proton's own state for the event being edited.
//
// The recurrence is not in the DOM in a usable form: the editor shows only a
// localized label ("Every week on Friday"), and the custom-recurrence
// dialog that has the details closes once "Done" is clicked. Proton's
// React state has it all, as `frequencyModel` on the event form's `model`
// prop (measured on calendar.proton.me 2026-12-11: found a few fibers above
// `#event-frequency-input`). The zones of the event's times are there too
// (`findEventZones`).
//
// React's internals are only visible from the page's own JavaScript world, so
// this runs there: injected by entrypoints/proton-bridge.ts in Chrome, and
// through `wrappedJSObject` in Firefox. If Proton changes its tree, this
// returns null and the extension falls back to the label (src/proton/editor.ts
// `isRecurring`) and to the zones shown in the DOM, or the browser's, as before.

/** How far up the fiber tree to look; the model was found 2 to 29 levels up. */
const MAX_DEPTH = 60;

/** Walks up from `element`'s current React fiber, returning the first non-null verdict. */
function walkAncestors<T>(
  element: unknown,
  visit: (fiber: Fiber, props: Record<string, unknown>) => T | null,
): T | null {
  if (typeof element !== 'object' || element === null) return null;
  const key = Object.keys(element).find((name) => name.startsWith('__reactFiber$'));
  if (key === undefined) return null;
  let fiber = current((element as Record<string, unknown>)[key] as Fiber | null);
  for (let depth = 0; fiber !== null && fiber !== undefined && depth < MAX_DEPTH; depth += 1) {
    const props = fiber.memoizedProps;
    if (typeof props === 'object' && props !== null) {
      const result = visit(fiber, props as Record<string, unknown>);
      if (result !== null) return result;
    }
    fiber = fiber.return ?? null;
  }
  return null;
}

export function findFrequencyModel(element: unknown): ProtonFrequencyModel | null {
  return walkAncestors(element, (_fiber, props) => {
    const direct = props.frequencyModel;
    if (isModel(direct)) return extractFrequencyModel(direct);
    const model = props.model as Record<string, unknown> | null | undefined;
    if (isModel(model?.frequencyModel)) return extractFrequencyModel(model.frequencyModel);
    return null;
  });
}

/**
 * Copies only the primitive fields `src/proton/recurrence.ts` reads, so a raw
 * page-world object (with possible getters or `toJSON` traps on Firefox
 * `wrappedJSObject`) never crosses out of the reader.
 */
function extractFrequencyModel(raw: Record<string, unknown>): ProtonFrequencyModel {
  const out: {
    type?: string;
    frequency?: string;
    interval?: number;
    weekly?: { readonly days?: readonly number[] };
    monthly?: { readonly type?: number };
    ends?: { readonly type?: string; readonly count?: number; readonly until?: string | null };
    vcalRruleValue?: { readonly until?: ProtonVcalDate | null } | null;
  } = { type: raw.type as string };

  if (typeof raw.frequency === 'string') out.frequency = raw.frequency;
  if (typeof raw.interval === 'number' && Number.isFinite(raw.interval)) out.interval = raw.interval;

  if (typeof raw.weekly === 'object' && raw.weekly !== null) {
    const days = (raw.weekly as Record<string, unknown>).days;
    if (Array.isArray(days) && days.every((d) => typeof d === 'number' && Number.isFinite(d))) {
      out.weekly = { days: [...days] };
    }
  }

  if (typeof raw.monthly === 'object' && raw.monthly !== null) {
    const monthlyType = (raw.monthly as Record<string, unknown>).type;
    if (typeof monthlyType === 'number' && Number.isFinite(monthlyType)) {
      out.monthly = { type: monthlyType };
    }
  }

  if (typeof raw.ends === 'object' && raw.ends !== null) {
    const rawEnds = raw.ends as Record<string, unknown>;
    const ends: { type?: string; count?: number; until?: string | null } = {};
    if (typeof rawEnds.type === 'string') ends.type = rawEnds.type;
    if (typeof rawEnds.count === 'number' && Number.isFinite(rawEnds.count)) ends.count = rawEnds.count;
    if (rawEnds.until === null) {
      ends.until = null;
    } else if (typeof rawEnds.until === 'string') {
      ends.until = rawEnds.until;
    } else {
      const ms = timeOf(rawEnds.until);
      if (ms !== null) ends.until = new Date(ms).toISOString();
    }
    out.ends = ends;
  }

  if (raw.vcalRruleValue === null) {
    out.vcalRruleValue = null;
  } else if (typeof raw.vcalRruleValue === 'object' && raw.vcalRruleValue !== null) {
    const rawUntil = (raw.vcalRruleValue as Record<string, unknown>).until;
    if (rawUntil === null) {
      out.vcalRruleValue = { until: null };
    } else if (typeof rawUntil === 'object' && rawUntil !== null) {
      out.vcalRruleValue = { until: extractVcalDate(rawUntil as Record<string, unknown>) };
    }
  }

  return out;
}

function extractVcalDate(raw: Record<string, unknown>): ProtonVcalDate {
  const out: {
    year?: number;
    month?: number;
    day?: number;
    hours?: number;
    minutes?: number;
    seconds?: number;
    isUTC?: boolean;
  } = {};
  if (typeof raw.year === 'number' && Number.isFinite(raw.year)) out.year = raw.year;
  if (typeof raw.month === 'number' && Number.isFinite(raw.month)) out.month = raw.month;
  if (typeof raw.day === 'number' && Number.isFinite(raw.day)) out.day = raw.day;
  if (typeof raw.hours === 'number' && Number.isFinite(raw.hours)) out.hours = raw.hours;
  if (typeof raw.minutes === 'number' && Number.isFinite(raw.minutes)) out.minutes = raw.minutes;
  if (typeof raw.seconds === 'number' && Number.isFinite(raw.seconds)) out.seconds = raw.seconds;
  if (typeof raw.isUTC === 'boolean') out.isUTC = raw.isUTC;
  return out;
}

/** The zones of the event's start and end, by IANA name; null where the state has none. */
export interface EventZones {
  readonly start: string | null;
  readonly end: string | null;
}

/**
 * The zones the editor's times are in: `model.start.tzid` and
 * `model.end.tzid`, on the event form's `model` (the one holding
 * `frequencyModel`; measured on calendar.proton.me 2026-12-11, some ten fibers
 * above `#event-date-input`). Proton fills them whether the zones are shown or
 * not, and they may differ from each other and from the browser's. The
 * model's `start.date` / `start.time` are browser-local Dates for the day and
 * wall time the form shows, so the form's fields are read in these zones.
 */
export function findEventZones(element: unknown): EventZones | null {
  return walkAncestors(element, (_fiber, props) => {
    const model = props.model as Record<string, unknown> | null | undefined;
    const form = typeof model === 'object' && model !== null;
    if (form && (isModel(model.frequencyModel) || hasZone(model.start) || hasZone(model.end))) {
      return { start: zoneName(model.start), end: zoneName(model.end) };
    }
    return null;
  });
}

function hasZone(part: unknown): boolean {
  return zoneName(part) !== null;
}

function zoneName(part: unknown): string | null {
  if (typeof part !== 'object' || part === null) return null;
  const tzid = (part as Record<string, unknown>).tzid;
  return typeof tzid === 'string' && tzid !== '' ? tzid : null;
}

/**
 * Proton's choice in its "Which event..." prompt: `types` offered and
 * the `type` selected (RECURRING_TYPES: 1 all, 2 future, 3 single). Found on
 * SelectRecurringType's props above a radio, or — when only one type is
 * offered and no radio is drawn — on the modal's props above its buttons
 * (WebClients: confirmationModals/SelectRecurringType.tsx,
 * DeleteRecurringConfirmModal.tsx).
 */
export function findRecurringChoice(element: unknown): { types: number[]; type: number | null } | null {
  return walkAncestors(element, (_fiber, props) => {
    const types = props.types;
    // `setType` (the radios) or `onConfirm` (the modal) — so that a `types`
    // prop elsewhere in the tree is never taken for this one.
    const owner = 'setType' in props || 'onConfirm' in props;
    if (owner && Array.isArray(types) && types.length > 0 && types.every((t) => typeof t === 'number')) {
      return { types: [...types] as number[], type: typeof props.type === 'number' ? props.type : null };
    }
    return null;
  });
}

/**
 * The zone Proton shows the calendar in (its view's `tzid`: the primary zone
 * of its settings, or the one picked for the view), read above an event's
 * card, whose times are wall times in it. Found on the popover's props next
 * to its `event` (measured 2026-12-11, 11 fibers above the card's `<time>`):
 * the settings' `PrimaryTimezone` stays Europe/Paris while the view shows
 * America/New_York.
 */
export function findViewZone(element: unknown): string | null {
  return walkAncestors(element, (_fiber, props) =>
    typeof props.tzid === 'string' && typeof props.event === 'object' && props.event !== null ? props.tzid : null,
  );
}

/**
 * The user's part in an event, as Proton itself works it out
 * (WebClients: packages/calendar/deserialize.ts `getSelfAddressData`, read by
 * `propertiesToModel` into the model's `isOrganizer`): `organizer` whether the
 * event names one at all — none means a personal event, not an invitation —
 * and `isOrganizer` whether that organizer is one of the user's addresses.
 */
export interface EventRole {
  readonly organizer: boolean;
  readonly isOrganizer: boolean;
}

/** How many fibers are visited below an event card looking for its read model. */
const MAX_DESCENDANTS = 3000;

/**
 * The user's part in the event an element belongs to: from the event form's
 * `model` above it (the editor, where `frequencyModel` is), or, under an
 * event's card, from the model the card is drawn from — found below the
 * popover's props (`event`, `tzid`), since the popover computes it
 * (`useReadEvent`) and hands it down — else from the event's read result
 * (`event.data.eventReadResult`). Null when none of them can be read.
 */
export function findEventRole(element: unknown): EventRole | null {
  return walkAncestors(element, (fiber, props) => {
    const own = roleOfModel(props.model);
    if (own !== null) return own;
    if (typeof props.tzid === 'string' && typeof props.event === 'object' && props.event !== null) {
      return roleBelow(fiber) ?? roleOfReadResult(props.event);
    }
    return null;
  });
}

/** An event model (editor or card) with Proton's verdict on it. */
function roleOfModel(model: unknown): EventRole | null {
  if (typeof model !== 'object' || model === null) return null;
  const record = model as Record<string, unknown>;
  if (!isModel(record.frequencyModel) || typeof record.isOrganizer !== 'boolean') return null;
  return { organizer: typeof record.organizer === 'object' && record.organizer !== null, isOrganizer: record.isOrganizer };
}

function roleBelow(top: Fiber): EventRole | null {
  const pending: Fiber[] = top.child === null || top.child === undefined ? [] : [top.child];
  for (let visited = 0; pending.length > 0 && visited < MAX_DESCENDANTS; visited += 1) {
    const fiber = pending.pop() as Fiber;
    const role = roleOfModel((fiber.memoizedProps as Record<string, unknown> | null | undefined)?.model);
    if (role !== null) return role;
    if (fiber.sibling !== null && fiber.sibling !== undefined) pending.push(fiber.sibling);
    if (fiber.child !== null && fiber.child !== undefined) pending.push(fiber.child);
  }
  return null;
}

/** `event.data.eventReadResult.result[0]`: the decrypted event and Proton's verdict on it. */
function roleOfReadResult(event: object): EventRole | null {
  const data = (event as Record<string, unknown>).data as Record<string, unknown> | null | undefined;
  const read = data?.eventReadResult as Record<string, unknown> | null | undefined;
  const result = read?.result;
  const first = Array.isArray(result) ? (result[0] as Record<string, unknown> | null | undefined) : undefined;
  const self = first?.selfAddressData as Record<string, unknown> | null | undefined;
  const vevent = first?.veventComponent as Record<string, unknown> | null | undefined;
  if (typeof self?.isOrganizer !== 'boolean' || typeof vevent !== 'object' || vevent === null) return null;
  return { organizer: typeof vevent.organizer === 'object' && vevent.organizer !== null, isOrganizer: self.isOrganizer };
}

/**
 * What the grid knows of the event a block belongs to, for its join pill: the
 * join link of its Tixeo block, its times as the grid keeps them (Dates whose
 * UTC fields are the wall time in `tzid`, src/proton/join.ts `viewInstant`)
 * and the view's zone. Found on the props holding `event` and `tzid` above the
 * block, like `findViewZone`. Null while the event is not decrypted yet, or
 * for an all-day event.
 */
export interface EventJoin {
  readonly link: string | null;
  readonly start: number;
  readonly end: number;
  readonly tzid: string;
}

export function findEventJoin(element: unknown): EventJoin | null {
  return walkAncestors(element, (_fiber, props) => {
    if (typeof props.tzid === 'string' && typeof props.event === 'object' && props.event !== null) {
      return joinOf(props.event as Record<string, unknown>, props.tzid);
    }
    return null;
  });
}

function joinOf(event: Record<string, unknown>, tzid: string): EventJoin | null {
  if (event.isAllDay === true) return null;
  // Not `instanceof Date`: under Firefox, the page's Dates come from another realm.
  const start = timeOf(event.start);
  const end = timeOf(event.end);
  if (start === null || end === null) return null;
  const data = event.data as Record<string, unknown> | null | undefined;
  const read = data?.eventReadResult as Record<string, unknown> | null | undefined;
  const result = read?.result;
  const first = Array.isArray(result) ? (result[0] as Record<string, unknown> | null | undefined) : undefined;
  const vevent = first?.veventComponent as Record<string, unknown> | null | undefined;
  if (typeof vevent !== 'object' || vevent === null) return null;
  const description = (vevent.description as { value?: unknown } | undefined)?.value;
  return {
    link: typeof description === 'string' ? meetingLinkFrom(description) : null,
    start,
    end,
    tzid,
  };
}

/**
 * Full safe-primitive snapshot of an event cell in Proton's Day, Week or Month
 * grid (`.calendar-eventcell` or `.calendar-dayeventcell`), measured live on
 * calendar.proton.me on 2026-12-21. Used to follow grid drag-and-drop and
 * resize without opening the event editor.
 */
export interface GridEvent {
  readonly uniqueId: string | null;
  readonly uid: string | null;
  readonly isAllDay: boolean;
  readonly isTemporary: boolean;
  readonly isSaving: boolean;
  readonly isDeleted: boolean;
  readonly start: number;
  readonly end: number;
  readonly tzid: string;
  readonly eventTimeZone: string | null;
  readonly subject: string;
  readonly description: string;
  readonly attendeesEmails: readonly string[];
  readonly recurring: boolean;
  readonly rrule: ProtonVcalRrule | null;
  readonly role: EventRole | null;
}

export function findGridEvent(element: unknown): GridEvent | null {
  return walkAncestors(element, (_fiber, props) => {
    if (typeof props.tzid === 'string' && typeof props.event === 'object' && props.event !== null) {
      return gridEventOf(props.event as Record<string, unknown>, props.tzid);
    }
    return null;
  });
}

const KNOWN_RRULE_KEYS = new Set([
  'freq',
  'interval',
  'count',
  'until',
  'byday',
  'bymonthday',
  'bysetpos',
  'bymonth',
  'wkst',
]);

function extractVcalRrule(raw: unknown): ProtonVcalRrule | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const record = raw as Record<string, unknown>;
  const out: {
    freq?: string;
    interval?: number;
    count?: number;
    until?: ProtonVcalDate | null;
    byday?: readonly string[] | string;
    bymonthday?: readonly number[] | number;
    bysetpos?: readonly number[] | number;
    bymonth?: readonly number[] | number;
    wkst?: string;
    unknownKeys?: boolean;
  } = {};
  if (typeof record.freq === 'string') out.freq = record.freq;
  if (typeof record.interval === 'number' && Number.isFinite(record.interval)) out.interval = record.interval;
  if (typeof record.count === 'number' && Number.isFinite(record.count)) out.count = record.count;
  if (typeof record.wkst === 'string') out.wkst = record.wkst;
  if (record.until === null) {
    out.until = null;
  } else if (typeof record.until === 'object' && record.until !== null) {
    out.until = extractVcalDate(record.until as Record<string, unknown>);
  }
  if (typeof record.byday === 'string') {
    out.byday = record.byday;
  } else if (Array.isArray(record.byday) && record.byday.every((item) => typeof item === 'string')) {
    out.byday = [...record.byday];
  }
  const numOrList = (value: unknown): readonly number[] | number | undefined => {
    if (typeof value === 'number' && Number.isFinite(value)) return value;
    if (Array.isArray(value) && value.every((item) => typeof item === 'number' && Number.isFinite(item))) return [...value];
    return undefined;
  };
  const bymonthday = numOrList(record.bymonthday);
  if (bymonthday !== undefined) out.bymonthday = bymonthday;
  const bysetpos = numOrList(record.bysetpos);
  if (bysetpos !== undefined) out.bysetpos = bysetpos;
  const bymonth = numOrList(record.bymonth);
  if (bymonth !== undefined) out.bymonth = bymonth;
  if (Object.keys(record).some((key) => !KNOWN_RRULE_KEYS.has(key.toLowerCase()) && record[key] !== undefined)) {
    out.unknownKeys = true;
  }
  return out;
}

function attendeeEmailFrom(entry: unknown): string | null {
  if (typeof entry !== 'object' || entry === null) return null;
  const raw = (entry as Record<string, unknown>).value;
  if (typeof raw !== 'string') return null;
  const email = raw.replace(/^mailto:/i, '').trim();
  return email.includes('@') ? email : null;
}

function gridEventOf(event: Record<string, unknown>, tzid: string): GridEvent | null {
  const start = timeOf(event.start);
  const end = timeOf(event.end);
  if (start === null || end === null) return null;
  const data = event.data as Record<string, unknown> | null | undefined;
  const read = data?.eventReadResult as Record<string, unknown> | null | undefined;
  const result = read?.result;
  const first = Array.isArray(result) ? (result[0] as Record<string, unknown> | null | undefined) : undefined;
  const vevent = first?.veventComponent as Record<string, unknown> | null | undefined;
  if (typeof vevent !== 'object' || vevent === null) return null;

  const uid = (vevent.uid as { value?: unknown } | undefined)?.value;
  const summary = (vevent.summary as { value?: unknown } | undefined)?.value;
  const description = (vevent.description as { value?: unknown } | undefined)?.value;
  const dtstart = vevent.dtstart as { parameters?: { tzid?: unknown } } | undefined;
  const eventTimeZone = typeof dtstart?.parameters?.tzid === 'string' && dtstart.parameters.tzid !== '' ? dtstart.parameters.tzid : null;
  const rawAttendees = vevent.attendee;
  const attendeesEmails = Array.isArray(rawAttendees)
    ? rawAttendees.flatMap((entry) => {
        const email = attendeeEmailFrom(entry);
        return email === null ? [] : [email];
      })
    : [];
  const rawRrule = (vevent.rrule as { value?: unknown } | undefined)?.value;
  const rrule = extractVcalRrule(rawRrule);
  const recurring = rrule !== null || (data?.eventRecurrence !== undefined && data.eventRecurrence !== null);

  return {
    uniqueId: typeof event.uniqueId === 'string' && event.uniqueId !== '' ? event.uniqueId : null,
    uid: typeof uid === 'string' && uid !== '' ? uid : null,
    isAllDay: event.isAllDay === true,
    isTemporary: event.isTemporary === true,
    isSaving: event.isSaving === true,
    isDeleted: event.isDeleted === true || event.isDeleting === true,
    start,
    end,
    tzid,
    eventTimeZone,
    subject: typeof summary === 'string' ? summary : '',
    description: typeof description === 'string' ? description : '',
    attendeesEmails,
    recurring,
    rrule,
    role: roleOfReadResult(event),
  };
}

function timeOf(value: unknown): number | null {
  if (typeof value !== 'object' || value === null) return null;
  try {
    // Uses the intrinsic Date internal slot across realms without invoking any
    // page-defined `.getTime` method on Firefox `wrappedJSObject`.
    const ms = Date.prototype.getTime.call(value);
    return typeof ms === 'number' && Number.isFinite(ms) ? ms : null;
  } catch {
    return null;
  }
}

interface Fiber {
  memoizedProps?: unknown;
  return?: Fiber | null;
  child?: Fiber | null;
  sibling?: Fiber | null;
  alternate?: Fiber | null;
  stateNode?: unknown;
}

/**
 * The fiber of the tree React is showing. A DOM node keeps the fiber it was
 * created with, which after an update may be the *previous* version
 * (`alternate`): its props are then stale — measured 2026-12-11, the prompt's
 * chosen type read as the default one. A fiber is current when its tree's
 * root is the one the FiberRoot points to (`stateNode.current`).
 */
function current(fiber: Fiber | null): Fiber | null {
  if (fiber === null || fiber === undefined) return null;
  let top: Fiber = fiber;
  for (let depth = 0; top.return !== null && top.return !== undefined && depth < 10_000; depth += 1) top = top.return;
  const root = top.stateNode as { current?: unknown } | null | undefined;
  if (root?.current !== undefined && root.current !== top && fiber.alternate !== null && fiber.alternate !== undefined) {
    return fiber.alternate;
  }
  return fiber;
}

function isModel(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && typeof (value as Record<string, unknown>).type === 'string';
}

/** The events between the content script and the page script (suffixed with a per-injection nonce). */
export const BRIDGE_REQUEST = 'tixcal:read-frequency';
export const BRIDGE_ANSWER = 'tixcal:frequency';
export const BRIDGE_CHOICE_REQUEST = 'tixcal:read-recurring-choice';
export const BRIDGE_CHOICE_ANSWER = 'tixcal:recurring-choice';
export const BRIDGE_ZONES_REQUEST = 'tixcal:read-zones';
export const BRIDGE_ZONES_ANSWER = 'tixcal:zones';
export const BRIDGE_VIEW_ZONE_REQUEST = 'tixcal:read-view-zone';
export const BRIDGE_VIEW_ZONE_ANSWER = 'tixcal:view-zone';
export const BRIDGE_ROLE_REQUEST = 'tixcal:read-role';
export const BRIDGE_ROLE_ANSWER = 'tixcal:role';
export const BRIDGE_JOIN_REQUEST = 'tixcal:read-join';
export const BRIDGE_JOIN_ANSWER = 'tixcal:join';
export const BRIDGE_GRID_EVENT_REQUEST = 'tixcal:read-grid-event';
export const BRIDGE_GRID_EVENT_ANSWER = 'tixcal:grid-event';
export const BRIDGE_DISPOSE = 'tixcal:dispose-bridge';

/** Per-injection event name, authenticated by the content script's random token. */
export function bridgeEvent(base: string, token: string): string {
  return `${base}:${token}`;
}

const BRIDGE_CONTROLLER_KEY = Symbol.for('tixcal.protonBridge');
/** One-shot handoff slot between `/proton-bridge.js` and the `world: 'MAIN'` initializer call. */
export const BRIDGE_INIT_KEY = Symbol.for('tixcal.protonBridgeInit');

/**
 * Installs the page-world bridge listeners for `token`, aborting any previous
 * bridge instance so re-injection on extension update never accumulates listeners.
 */
export function installBridge(token: string, root: Document = document): AbortController | null {
  if (token === '') return null;
  const store = globalThis as Record<symbol, unknown>;
  const previous = store[BRIDGE_CONTROLLER_KEY];
  if (previous instanceof AbortController) previous.abort();

  const controller = new AbortController();
  store[BRIDGE_CONTROLLER_KEY] = controller;
  const { signal } = controller;

  const answer = (request: string, reply: string, read: (element: Element) => unknown): void => {
    root.addEventListener(
      bridgeEvent(request, token),
      (event) => {
        event.stopImmediatePropagation();
        const target = event.target;
        if (!(target instanceof Element)) return;
        let json = 'null';
        try {
          json = JSON.stringify(read(target) ?? null);
        } catch {
          // An unexpected shape: answer null, the content script falls back.
        }
        target.dispatchEvent(new CustomEvent(bridgeEvent(reply, token), { detail: json }));
      },
      { capture: true, signal },
    );
  };

  answer(BRIDGE_REQUEST, BRIDGE_ANSWER, findFrequencyModel);
  answer(BRIDGE_CHOICE_REQUEST, BRIDGE_CHOICE_ANSWER, findRecurringChoice);
  answer(BRIDGE_ZONES_REQUEST, BRIDGE_ZONES_ANSWER, findEventZones);
  answer(BRIDGE_VIEW_ZONE_REQUEST, BRIDGE_VIEW_ZONE_ANSWER, findViewZone);
  answer(BRIDGE_ROLE_REQUEST, BRIDGE_ROLE_ANSWER, findEventRole);
  answer(BRIDGE_JOIN_REQUEST, BRIDGE_JOIN_ANSWER, findEventJoin);
  answer(BRIDGE_GRID_EVENT_REQUEST, BRIDGE_GRID_EVENT_ANSWER, findGridEvent);

  root.addEventListener(
    bridgeEvent(BRIDGE_DISPOSE, token),
    (event) => {
      event.stopImmediatePropagation();
      controller.abort();
      if (store[BRIDGE_CONTROLLER_KEY] === controller) delete store[BRIDGE_CONTROLLER_KEY];
    },
    { capture: true, signal },
  );

  return controller;
}
