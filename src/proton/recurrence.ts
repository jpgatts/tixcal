// From Proton's recurrence to the RRULE Tixeo is given.
//
// Proton keeps the rule as a `frequencyModel` in the editor's React state
// (read by entrypoints/proton-bridge.ts; shape measured 2026-12-11, and
// documented in Proton's open source, WebClients:
// applications/calendar/src/app/components/eventModal/eventForm/
// modelToFrequencyProperties.ts). This mirrors that function, with two
// differences that come from Tixeo, not Proton:
//
// - **Everything is explicit.** Proton leaves the weekday, the day of the month
//   and the month implicit (taken from the event's start); the RRULE written
//   here states them, in the shapes Tixeo's Outlook add-in emits
//   (src/calendar/rrule.ts).
// - **No `COUNT`.** The add-in never writes one, so the server's handling of it
//   is unknown. "After N occurrences" becomes the `UNTIL` of the last of them,
//   computed here from the editor's start, and again by the background from the
//   series' first occurrence when an existing series is saved (`countedRule`).
//
// Anything the add-in's shapes cannot say exactly is `unsupported`, never
// approximated: a series that silently repeats differently in Tixeo than in
// Proton is worse than a single meeting the user was told about.

import {
  countedRule,
  daysIn,
  endOfDay,
  type LocalDay,
  MAX_COUNT,
  MAX_ICS_YEAR,
  nthOccurrence,
  occurrenceDays,
  weekdayCode,
  weekdayIndex,
} from '../calendar/recurrence';
import { type Frequency, icsStamp, type Recurrence, toRRule, WEEKDAYS, type Weekday } from '../calendar/rrule';
import { dayIn, instantIn } from '../calendar/zone';
import { protonMessagesFor } from '../shared/i18n/proton';

export { countedRule, type LocalDay, nthOccurrence, occurrenceDays };

/** Proton's `frequencyModel`, as read from its state (JSON: dates are ISO strings). */
export interface ProtonFrequencyModel {
  readonly type?: string;
  readonly frequency?: string;
  readonly interval?: number;
  readonly weekly?: { readonly days?: readonly number[] };
  readonly monthly?: { readonly type?: number };
  readonly ends?: { readonly type?: string; readonly count?: number; readonly until?: string | null };
  /** The stored RRULE as Proton parsed it; absent for a new event. */
  readonly vcalRruleValue?: { readonly until?: ProtonVcalDate | null } | null;
}

/** Proton's VcalDateOrDateTimeValue: month 1–12; no hours for a date. */
export interface ProtonVcalDate {
  readonly year?: number;
  readonly month?: number;
  readonly day?: number;
  readonly hours?: number;
  readonly minutes?: number;
  readonly seconds?: number;
  readonly isUTC?: boolean;
}

/** Proton's `veventComponent.rrule.value` shape from grid cells (RFC 5545 vCal object). */
export interface ProtonVcalRrule {
  readonly freq?: string;
  readonly interval?: number;
  readonly count?: number;
  readonly until?: ProtonVcalDate | null;
  readonly byday?: readonly string[] | string;
  readonly bymonthday?: readonly number[] | number;
  readonly bysetpos?: readonly number[] | number;
  readonly bymonth?: readonly number[] | number;
  readonly wkst?: string;
  readonly unknownKeys?: boolean;
}

export type ProtonRecurrence =
  | { readonly kind: 'none' }
  | {
      readonly kind: 'rule';
      readonly rrule: string;
      readonly recurrence: Recurrence;
      /**
       * Proton's "after N occurrences", when the rule ends so. The `UNTIL` in
       * `rrule` counts them from the `start` given, which is the series' first
       * occurrence only when the editor opened on it (see `countedRule`).
       */
      readonly count?: number;
    }
  | { readonly kind: 'unsupported'; readonly why: string };

const FREQUENCIES: readonly Frequency[] = ['DAILY', 'WEEKLY', 'MONTHLY', 'YEARLY'];
/** Proton's MONTHLY_TYPE. */
const ON_NTH_DAY = 1;
const ON_MINUS_NTH_DAY = -1;
/** What src/calendar/rrule.ts accepts for INTERVAL. */
const MAX_INTERVAL = 999;

/**
 * Proton's rule for an event starting on `start`, its day in `timeZone` (the
 * event's start zone; the browser's when missing or unknown). An `UNTIL` is
 * the end of its day in that zone, as Proton writes it. An `unsupported`
 * rule's `why` is shown to the user, in `lang` (Proton's).
 */
export function fromProton(
  model: ProtonFrequencyModel,
  start: LocalDay,
  timeZone?: string,
  lang?: string,
): ProtonRecurrence {
  const why = protonMessagesFor(lang).recurrence;
  const type = model.type ?? 'ONCE';
  if (type === 'ONCE') return { kind: 'none' };
  // OTHER: a rule Proton's form cannot show (imported, or written elsewhere).
  if (type === 'OTHER') return unsupported(why.imported);

  // A custom rule always carries all its parts (Proton's form fills them in):
  // a part missing or of another shape means Proton has changed, and reading
  // on would silently drop it (every two weeks read as every week, the days
  // chosen as the start's, an end as none).
  if (type === 'CUSTOM' && !hasCustomShape(model)) return unsupported(why.unreadable);
  if (model.ends?.type === 'COUNT' && (typeof model.ends.count !== 'number' || !Number.isInteger(model.ends.count))) {
    return unsupported(why.unreadable);
  }

  const freq = (type === 'CUSTOM' ? model.frequency : type) as Frequency;
  if (!FREQUENCIES.includes(freq)) return unsupported(why.unknownFrequency(String(freq)));
  if (model.interval !== undefined && (!Number.isInteger(model.interval) || model.interval < 1)) {
    return unsupported(why.unreadable);
  }
  const interval = model.interval ?? 1;
  if (interval > MAX_INTERVAL) return unsupported(why.intervalTooLarge);
  // The add-in's YEARLY has no INTERVAL: "every 2 years" cannot be said.
  if (freq === 'YEARLY' && interval > 1) return unsupported(why.everyNYears(interval));

  const startWeekday = weekdayIndex(start);
  // Proton reads `weekly` and `monthly` when `frequency` (not `type`) says so.
  const weeklyDays =
    model.frequency === 'WEEKLY' ? [...new Set(model.weekly?.days ?? [])].filter(isWeekdayIndex).sort((a, b) => a - b) : [];
  const monthlyType = model.frequency === 'MONTHLY' ? (model.monthly?.type ?? 0) : 0;

  const recurrence: { -readonly [K in keyof Recurrence]: Recurrence[K] } = { freq };
  if (interval > 1) recurrence.interval = interval;

  switch (freq) {
    case 'DAILY':
      // Proton would add BYDAY to a daily rule here; the add-in has no such shape.
      if (weeklyDays.length > 1) return unsupported(why.dailyOnDays);
      break;
    case 'WEEKLY': {
      const days = weeklyDays.length > 0 ? weeklyDays : [startWeekday];
      if (!days.includes(startWeekday)) return unsupported(why.firstDayOutside);
      recurrence.byDay = days.map(weekdayCode);
      break;
    }
    case 'MONTHLY':
      if (weeklyDays.length > 1) return unsupported(why.monthlyOnDays);
      if (monthlyType === ON_NTH_DAY || monthlyType === ON_MINUS_NTH_DAY) {
        const position = monthlyType === ON_NTH_DAY ? Math.ceil(start.day / 7) : lastPosition(start);
        // The add-in's BYSETPOS: 1–4, or -1 for the last.
        if (position === null || position === 5) return unsupported(why.fifthWeekday);
        recurrence.byDay = [weekdayCode(startWeekday)];
        recurrence.bySetPos = position;
      } else {
        recurrence.byMonthDay = start.day;
      }
      break;
    case 'YEARLY':
      if (weeklyDays.length > 1) return unsupported(why.yearlyOnDays);
      recurrence.byMonth = start.month;
      recurrence.byMonthDay = start.day;
      break;
  }

  const ends = model.ends ?? {};
  let count: number | undefined;
  if (ends.type === 'UNTIL') {
    const until = ends.until === undefined || ends.until === null ? null : localDayOfInstant(ends.until);
    if (until === null) return unsupported(why.endUnreadable);
    // The form shows the stored UNTIL as a day. When Proton cut the series
    // ("This and following events"), that UNTIL is the instant just
    // before the split occurrence, on the split occurrence's day: the end of
    // that day would bring the occurrence back. So while the form still shows
    // the stored day, the stored instant is sent; a day the user picked is
    // the end of that day, as Proton itself writes it. Proton shows the stored
    // UNTIL as its day in the event's zone.
    const stored = storedUntil(model.vcalRruleValue?.until, timeZone);
    const keep = stored !== null && sameDay(dayIn(stored.getTime(), timeZone), until);
    const stamp = keep ? icsStamp(stored) : endOfDay(until, timeZone);
    if (stamp === null) return unsupported(why.endUnreadable);
    recurrence.until = stamp;
  } else if (ends.type === 'COUNT') {
    count = ends.count ?? 0;
    // Proton saves no rule at all below one occurrence.
    if (count < 1) return { kind: 'none' };
    if (count > MAX_COUNT) return unsupported(why.tooMany);
    const last = nthOccurrence(recurrence, start, count);
    const stamp = last === null ? null : endOfDay(last, timeZone);
    if (stamp === null) return unsupported(why.lastNotFound);
    recurrence.until = stamp;
  } else if (ends.type !== undefined && ends.type !== 'NEVER') {
    return unsupported(why.unknownEnd(ends.type));
  }

  return { kind: 'rule', rrule: toRRule(recurrence), recurrence, ...(count === undefined ? {} : { count }) };
}

/**
 * Converts a parsed vCal RRULE object from Proton's grid (`veventComponent.rrule.value`)
 * into Tixeo's RRULE format, applying the same strict rules as `fromProton` so
 * unsupported shapes are never silently approximated.
 */
export function fromVcalRrule(
  rrule: ProtonVcalRrule,
  start: LocalDay,
  timeZone?: string,
  lang?: string,
): ProtonRecurrence {
  const why = protonMessagesFor(lang).recurrence;
  if (rrule.unknownKeys === true) return unsupported(why.imported);
  const rawFreq = rrule.freq?.toUpperCase();
  if (rawFreq === undefined || !FREQUENCIES.includes(rawFreq as Frequency)) {
    return unsupported(why.unknownFrequency(String(rrule.freq ?? '')));
  }
  const freq = rawFreq as Frequency;
  if (rrule.interval !== undefined && (!Number.isInteger(rrule.interval) || rrule.interval < 1)) {
    return unsupported(why.unreadable);
  }
  const interval = rrule.interval ?? 1;
  if (interval > MAX_INTERVAL) return unsupported(why.intervalTooLarge);
  if (freq === 'YEARLY' && interval > 1) return unsupported(why.everyNYears(interval));
  // WKST can shift multi-week boundaries; ignore it only when interval is 1 or non-weekly.
  if (rrule.wkst !== undefined && freq === 'WEEKLY' && interval > 1 && rrule.wkst.toUpperCase() !== 'MO') {
    return unsupported(why.imported);
  }

  const startWeekday = weekdayIndex(start);
  const bydayList = (typeof rrule.byday === 'string' ? [rrule.byday] : (rrule.byday ?? [])).map((part) =>
    part.trim().toUpperCase(),
  );
  const bymonthdayList =
    typeof rrule.bymonthday === 'number' ? [rrule.bymonthday] : rrule.bymonthday === undefined ? [] : [...rrule.bymonthday];
  const bysetposList =
    typeof rrule.bysetpos === 'number' ? [rrule.bysetpos] : rrule.bysetpos === undefined ? [] : [...rrule.bysetpos];
  const bymonthList =
    typeof rrule.bymonth === 'number' ? [rrule.bymonth] : rrule.bymonth === undefined ? [] : [...rrule.bymonth];

  const recurrence: { -readonly [K in keyof Recurrence]: Recurrence[K] } = { freq };
  if (interval > 1) recurrence.interval = interval;

  switch (freq) {
    case 'DAILY':
      if (bydayList.length > 0 || bymonthdayList.length > 0 || bysetposList.length > 0 || bymonthList.length > 0) {
        return unsupported(why.dailyOnDays);
      }
      break;
    case 'WEEKLY': {
      if (bymonthdayList.length > 0 || bysetposList.length > 0 || bymonthList.length > 0) {
        return unsupported(why.imported);
      }
      const days: Weekday[] = [];
      for (const code of bydayList) {
        if (!(WEEKDAYS as readonly string[]).includes(code)) return unsupported(why.imported);
        if (!days.includes(code as Weekday)) days.push(code as Weekday);
      }
      const resolved = days.length > 0 ? days : [weekdayCode(startWeekday)];
      if (!resolved.includes(weekdayCode(startWeekday))) return unsupported(why.firstDayOutside);
      recurrence.byDay = resolved;
      break;
    }
    case 'MONTHLY': {
      if (bymonthList.length > 0) return unsupported(why.imported);
      if (bydayList.length > 0) {
        if (bydayList.length > 1 || bymonthdayList.length > 0) return unsupported(why.monthlyOnDays);
        const match = /^([+-]?\d+)?([A-Z]{2})$/.exec(bydayList[0] ?? '');
        const dayCode = match?.[2];
        if (match === null || dayCode === undefined || !(WEEKDAYS as readonly string[]).includes(dayCode)) {
          return unsupported(why.imported);
        }
        const pos = match[1] !== undefined ? Number(match[1]) : bysetposList.length === 1 ? bysetposList[0] : undefined;
        if (pos === undefined || !Number.isInteger(pos) || (pos !== -1 && (pos < 1 || pos > 4))) {
          return unsupported(pos === 5 ? why.fifthWeekday : why.imported);
        }
        recurrence.byDay = [dayCode as Weekday];
        recurrence.bySetPos = pos;
      } else {
        if (bysetposList.length > 0 || bymonthdayList.length > 1) return unsupported(why.imported);
        const day = bymonthdayList[0] ?? start.day;
        if (!Number.isInteger(day) || day < 1 || day > 31) return unsupported(why.imported);
        recurrence.byMonthDay = day;
      }
      break;
    }
    case 'YEARLY': {
      if (bydayList.length > 0 || bysetposList.length > 0) return unsupported(why.yearlyOnDays);
      if (bymonthList.length > 1 || bymonthdayList.length > 1) return unsupported(why.imported);
      const month = bymonthList[0] ?? start.month;
      const day = bymonthdayList[0] ?? start.day;
      if (!Number.isInteger(month) || month < 1 || month > 12 || !Number.isInteger(day) || day < 1 || day > 31) {
        return unsupported(why.imported);
      }
      recurrence.byMonth = month;
      recurrence.byMonthDay = day;
      break;
    }
  }

  let count: number | undefined;
  if (rrule.until !== undefined && rrule.until !== null) {
    const stamp = vcalUntilStamp(rrule.until, timeZone);
    if (stamp === null) return unsupported(why.endUnreadable);
    recurrence.until = stamp;
  } else if (rrule.count !== undefined) {
    if (!Number.isInteger(rrule.count)) return unsupported(why.unreadable);
    count = rrule.count;
    if (count < 1) return { kind: 'none' };
    if (count > MAX_COUNT) return unsupported(why.tooMany);
    const last = nthOccurrence(recurrence, start, count);
    const stamp = last === null ? null : endOfDay(last, timeZone);
    if (stamp === null) return unsupported(why.lastNotFound);
    recurrence.until = stamp;
  }

  return { kind: 'rule', rrule: toRRule(recurrence), recurrence, ...(count === undefined ? {} : { count }) };
}

function vcalUntilStamp(until: ProtonVcalDate, timeZone: string | undefined): string | null {
  const timed = storedUntil(until, timeZone);
  if (timed !== null) return icsStamp(timed);
  // Date-only UNTIL (no hours): end of that day in the event's time zone.
  const { year, month, day } = until;
  if (
    typeof year !== 'number' ||
    typeof month !== 'number' ||
    typeof day !== 'number' ||
    !Number.isInteger(year) ||
    !Number.isInteger(month) ||
    !Number.isInteger(day) ||
    year < 1 ||
    year > MAX_ICS_YEAR ||
    month < 1 ||
    month > 12 ||
    day < 1 ||
    day > daysIn(year, month)
  ) {
    return null;
  }
  return endOfDay({ year, month, day }, timeZone);
}

/** Whether a custom rule has the parts Proton's form always gives it, of the expected kinds. */
function hasCustomShape(model: ProtonFrequencyModel): boolean {
  if (typeof model.frequency !== 'string' || typeof model.interval !== 'number' || !Number.isInteger(model.interval) || model.interval < 1) {
    return false;
  }
  if (typeof model.ends?.type !== 'string') return false;
  if (model.frequency === 'WEEKLY') {
    const days = model.weekly?.days;
    if (!Array.isArray(days) || !days.every((day) => typeof day === 'number')) return false;
  }
  if (model.frequency === 'MONTHLY' && typeof model.monthly?.type !== 'number') return false;
  return true;
}

/** The local day of an instant, in the browser's zone (Proton's `until` is local midnight). */
export function localDayOfInstant(iso: string): LocalDay | null {
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return null;
  return { year: at.getFullYear(), month: at.getMonth() + 1, day: at.getDate() };
}

/**
 * The instant of Proton's stored UNTIL, when it has a time (a date-only UNTIL,
 * an all-day series', already means the end of that day). A floating time is
 * read in the event's zone (the browser's when missing or unknown).
 */
function storedUntil(until: ProtonVcalDate | null | undefined, timeZone: string | undefined): Date | null {
  if (until === undefined || until === null) return null;
  const { year, month, day, hours, minutes = 0, seconds = 0 } = until;
  const parts = [year, month, day, hours, minutes, seconds];
  if (!parts.every((part) => typeof part === 'number' && Number.isInteger(part))) return null;
  const [y = 0, mo = 1, d = 1, h = 0, mi = 0, se = 0] = parts as number[];
  if (y < 1 || y > MAX_ICS_YEAR || mo < 1 || mo > 12 || d < 1 || d > daysIn(y, mo) || h < 0 || h > 23 || mi < 0 || mi > 59 || se < 0 || se > 59) {
    return null;
  }
  const at = new Date(
    until.isUTC === true
      ? Date.UTC(y, mo - 1, d, h, mi, se)
      : instantIn({ year: y, month: mo, day: d, hour: h, minute: mi, second: se }, timeZone),
  );
  if (Number.isNaN(at.getTime())) return null;
  const utcYear = at.getUTCFullYear();
  return utcYear < 1 || utcYear > MAX_ICS_YEAR ? null : at;
}

function sameDay(a: LocalDay | null, b: LocalDay): boolean {
  return a !== null && a.year === b.year && a.month === b.month && a.day === b.day;
}

function unsupported(why: string): ProtonRecurrence {
  return { kind: 'unsupported', why };
}

function isWeekdayIndex(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 6;
}

/** -1 when the day is its weekday's last in the month, else null. */
function lastPosition(day: LocalDay): number | null {
  return day.day + 7 > daysIn(day.year, day.month) ? -1 : null;
}
