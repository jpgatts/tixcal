// Pure RFC 5545 recurrence expansion and COUNT -> UNTIL conversion.
//
// Shared by the Tixeo series engine (src/tixeo/meetings.ts,
// src/tixeo/occurrences.ts) and calendar adapters (src/proton/recurrence.ts).

import { icsStamp, parseRRule, type Recurrence, toRRule, WEEKDAYS, type Weekday } from './rrule';
import { instantIn } from './zone';

/** A calendar day; month 1–12. */
export interface LocalDay {
  readonly year: number;
  readonly month: number;
  readonly day: number;
}

/** Upper bound for "after N occurrences" expansion (well above Proton's 499). */
export const MAX_COUNT = 1000;
export const MAX_ICS_YEAR = 9999;

/**
 * The rule ended after `count` occurrences counted from `first`, the day of the
 * series' first occurrence: `rrule` with its `UNTIL` moved to the end of the
 * `count`-th one's day.
 *
 * `exhausted` when that last occurrence falls before `from` (the occurrence
 * the rule would apply from): nothing is left of the series from there on.
 * Null when the rule cannot be read. Days are in `timeZone` (the event's
 * start zone; the browser's when missing or unknown).
 */
export function countedRule(
  rrule: string,
  count: number,
  first: LocalDay,
  from: LocalDay,
  timeZone?: string,
): { readonly kind: 'rule'; readonly rrule: string } | { readonly kind: 'exhausted' } | null {
  const parsed = parseRRule(rrule);
  if (parsed === null || !Number.isInteger(count) || count < 1 || count > MAX_COUNT) return null;
  const { until: _ignored, ...open } = parsed;
  const last = nthOccurrence(open, first, count);
  if (last === null) return null;
  if (dayNumber(last) < dayNumber(from)) return { kind: 'exhausted' };
  const until = endOfDay(last, timeZone);
  return until === null ? null : { kind: 'rule', rrule: toRRule({ ...open, until }) };
}

/**
 * The day of the `count`-th occurrence (the first is `start`), for the rules
 * supported by `src/calendar/rrule.ts`. See `occurrenceDays`.
 */
export function nthOccurrence(recurrence: Recurrence, start: LocalDay, count: number): LocalDay | null {
  if (!Number.isInteger(count) || count < 1 || count > MAX_COUNT) return null;
  let found = 0;
  for (const day of occurrenceDays(recurrence, start)) {
    found += 1;
    if (found === count) return day;
  }
  return null;
}

/**
 * The days of a series' occurrences, in order, from `start` (the first);
 * `UNTIL` is not applied (the caller stops). RFC 5545 semantics: weeks start on
 * Monday (the default WKST), and a month without the day (the 31st, the 29th of
 * February) is skipped. Monthly and yearly rules read the first `byDay` only; a
 * caller reading someone else's rule checks that first. Bounded (some thousand
 * steps and ICS year <= 9999), so a rule that never matches ends.
 */
export function* occurrenceDays(recurrence: Recurrence, start: LocalDay): Generator<LocalDay, void, undefined> {
  const step = recurrence.interval ?? 1;
  if (!Number.isInteger(step) || step < 1) return;
  const first = dayNumber(start);
  if (!Number.isFinite(first)) return;

  switch (recurrence.freq) {
    case 'DAILY':
      for (let k = 0; k < MAX_COUNT * 366; k += 1) {
        const day = fromDayNumber(first + k * step);
        if (day.year > MAX_ICS_YEAR) return;
        yield day;
      }
      return;
    case 'WEEKLY': {
      // Offsets from Monday, in week order.
      const days =
        recurrence.byDay !== undefined && recurrence.byDay.length > 0
          ? recurrence.byDay
          : [weekdayCode(weekdayIndex(start))];
      const offsets = days.map((code) => (WEEKDAYS.indexOf(code) + 6) % 7).sort((a, b) => a - b);
      const monday = first - ((weekdayIndex(start) + 6) % 7);
      for (let week = 0; week < MAX_COUNT * 7; week += 1) {
        for (const offset of offsets) {
          const n = monday + week * 7 * step + offset;
          if (n >= first) {
            const day = fromDayNumber(n);
            if (day.year > MAX_ICS_YEAR) return;
            yield day;
          }
        }
      }
      return;
    }
    case 'MONTHLY':
    case 'YEARLY': {
      const monthsPerStep = recurrence.freq === 'YEARLY' ? 12 * step : step;
      const startMonth = recurrence.freq === 'YEARLY' ? (recurrence.byMonth ?? start.month) : start.month;
      for (let k = 0; k < MAX_COUNT * 12; k += 1) {
        const index = start.year * 12 + (startMonth - 1) + k * monthsPerStep;
        const year = Math.floor(index / 12);
        if (year > MAX_ICS_YEAR) return;
        const month = (index % 12) + 1;
        let day: number | null = null;
        if (recurrence.bySetPos !== undefined && recurrence.byDay?.[0] !== undefined) {
          const weekday = WEEKDAYS.indexOf(recurrence.byDay[0]);
          day = weekday >= 0 ? nthWeekdayOf(year, month, weekday, recurrence.bySetPos) : null;
        } else {
          const targetDay = recurrence.byMonthDay ?? start.day;
          day = targetDay >= 1 && targetDay <= daysIn(year, month) ? targetDay : null;
        }
        if (day !== null) {
          const candidate = { year, month, day };
          if (dayNumber(candidate) >= first) yield candidate;
        }
      }
      return;
    }
  }
}

/** `UNTIL` at the last second of the day in the zone (the browser's when missing or unknown). */
export function endOfDay(day: LocalDay, timeZone: string | undefined): string | null {
  if (day.year < 1 || day.year > MAX_ICS_YEAR) return null;
  const at = new Date(instantIn({ ...day, hour: 23, minute: 59, second: 59 }, timeZone));
  if (Number.isNaN(at.getTime())) return null;
  const utcYear = at.getUTCFullYear();
  if (utcYear < 1 || utcYear > MAX_ICS_YEAR) return null;
  return icsStamp(at);
}

export function weekdayCode(index: number): Weekday {
  return WEEKDAYS[index] ?? 'MO';
}

/** 0 = Sunday, as in WEEKDAYS. */
export function weekdayIndex(day: LocalDay): number {
  return new Date(Date.UTC(day.year, day.month - 1, day.day)).getUTCDay();
}

export function daysIn(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function nthWeekdayOf(year: number, month: number, weekday: number, position: number): number | null {
  if (position !== -1 && (!Number.isInteger(position) || position < 1 || position > 5)) return null;
  const length = daysIn(year, month);
  if (position === -1) {
    const lastWeekday = weekdayIndex({ year, month, day: length });
    return length - ((lastWeekday - weekday + 7) % 7);
  }
  const firstWeekday = weekdayIndex({ year, month, day: 1 });
  const day = 1 + ((weekday - firstWeekday + 7) % 7) + (position - 1) * 7;
  return day <= length ? day : null;
}

function dayNumber(day: LocalDay): number {
  return Date.UTC(day.year, day.month - 1, day.day) / 86_400_000;
}

function fromDayNumber(n: number): LocalDay {
  const at = new Date(n * 86_400_000);
  return { year: at.getUTCFullYear(), month: at.getUTCMonth() + 1, day: at.getUTCDate() };
}
