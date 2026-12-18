// Which occurrence of a Tixeo series a Proton deletion is about.
//
// Proton asks "This event / This and following events / All events".
// On Tixeo (measured on cloud.tixeo.com 18.2.1, 2026-12-11)
// every occurrence is a meeting of its own, listed with its id by
// GET /meetings/actual?showNextRecurring=true&id=<series>, and
// DELETE /meetings/{occurrence}?updateAllAfter=true removes it and every one
// after it. So each choice is one DELETE on the right occurrence. Pure, so the
// choice can be tested.

import { occurrenceDays } from '../calendar/recurrence';
import { parseRRule, untilInstant } from '../calendar/rrule';
import { instantOf, wallTime, zoneOf } from '../calendar/zone';
import type { MeetingSummary } from './types';
import { meetingIsOver } from './update-check';

/** Proton's RECURRING_TYPES, by name. */
export type RecurringScope = 'single' | 'future' | 'all';

export type OccurrenceDeletion =
  | { readonly kind: 'delete'; readonly id: string; readonly allAfter: boolean; readonly startedKept: boolean }
  /** Nothing left to delete: gone already, or over (Tixeo keeps those). */
  | { readonly kind: 'none' }
  /** The occurrence asked for is running: Tixeo refuses to delete it (1021). */
  | { readonly kind: 'started' }
  /** "This event" or "This and following" without a date to find it by. */
  | { readonly kind: 'unknown' };

export function occurrenceToDelete(
  occurrences: readonly MeetingSummary[],
  scope: RecurringScope,
  occurrenceStart: string | undefined,
  now: number,
): OccurrenceDeletion {
  const from = occurrenceStart === undefined ? Number.NaN : Date.parse(occurrenceStart);
  if (scope !== 'all' && Number.isNaN(from)) return { kind: 'unknown' };
  const timed = occurrences
    .map((occurrence) => ({ occurrence, start: Date.parse(occurrence.startDateTime ?? '') }))
    .filter(({ occurrence, start }) => occurrence.id !== undefined && occurrence.id !== '' && !Number.isNaN(start))
    .sort((a, b) => a.start - b.start);
  const open = ({ occurrence }: { occurrence: MeetingSummary }) => isOpen(occurrence, now);

  if (scope === 'single') {
    const match = timed.find(({ start }) => start === from);
    if (match === undefined) return { kind: 'none' };
    if (match.occurrence.state === 'STARTED') return { kind: 'started' };
    return open(match) ? { kind: 'delete', id: match.occurrence.id ?? '', allAfter: false, startedKept: false } : { kind: 'none' };
  }

  const concerned = scope === 'all' ? timed : timed.filter(({ start }) => start >= from);
  const first = concerned.find(open);
  if (first === undefined) {
    return concerned.some(({ occurrence }) => occurrence.state === 'STARTED') ? { kind: 'started' } : { kind: 'none' };
  }
  const startedKept = concerned.some(({ occurrence, start }) => occurrence.state === 'STARTED' && start < first.start);
  return { kind: 'delete', id: first.occurrence.id ?? '', allAfter: true, startedKept };
}

export type OccurrenceUpdate =
  | { readonly kind: 'update'; readonly id: string; readonly start: string }
  | { readonly kind: 'none' }
  | { readonly kind: 'started' };

/**
 * The occurrence a Proton save is applied to: the one the editor opened on
 * for "This event" and "This and following", the first one still to come
 * for "All events" (the past ones cannot change any more).
 */
export function occurrenceToUpdate(
  occurrences: readonly MeetingSummary[],
  scope: RecurringScope,
  occurrenceStart: string,
  now: number,
): OccurrenceUpdate {
  const from = Date.parse(occurrenceStart);
  const timed = occurrences
    .filter((occurrence) => occurrence.id !== undefined && occurrence.id !== '' && occurrence.startDateTime !== undefined)
    .map((occurrence) => ({ occurrence, start: Date.parse(occurrence.startDateTime ?? '') }))
    .filter(({ start }) => !Number.isNaN(start))
    .sort((a, b) => a.start - b.start);
  const pick = scope === 'all' ? timed.find(({ occurrence }) => isOpen(occurrence, now)) : timed.find(({ start }) => start === from);
  if (pick === undefined) return { kind: 'none' };
  if (pick.occurrence.state === 'STARTED') return { kind: 'started' };
  if (!isOpen(pick.occurrence, now)) return { kind: 'none' };
  return { kind: 'update', id: pick.occurrence.id ?? '', start: pick.occurrence.startDateTime ?? '' };
}

/**
 * Whether a series' listing still holds an occurrence starting at `start`:
 * when it does not, the occurrence has left the series the event's link names.
 */
export function listsStart(occurrences: readonly MeetingSummary[], start: string): boolean {
  const at = Date.parse(start);
  return !Number.isNaN(at) && occurrences.some((occurrence) => Date.parse(occurrence.startDateTime ?? '') === at);
}

/**
 * The user's occurrence starting at `start`, among the user's meetings listed
 * around that instant — for an occurrence that left the series of the event's
 * link (measured on cloud.tixeo.com 18.2.1, 2026-12-11). Proton copies the
 * description, so the link, into the part of a series split off by "This
 * and following events"; in Tixeo that part became a series of its own,
 * headed by the occurrence it was split at, and an occurrence changed on its
 * own left with an empty `recurrence`.
 *
 * Exactly one, or none: two of the user's meetings at the same instant cannot
 * be told apart (`ambiguous`). Detached: an empty rule; otherwise the rule
 * its split series' occurrences all share.
 */
export type OccurrenceFound =
  | { readonly kind: 'none' }
  | { readonly kind: 'ambiguous' }
  | { readonly kind: 'detached'; readonly occurrence: MeetingSummary }
  | { readonly kind: 'series'; readonly occurrence: MeetingSummary; readonly recurrence: string };

export function occurrenceStartingAt(
  listed: readonly MeetingSummary[],
  start: string,
  self: string | undefined,
): OccurrenceFound {
  const at = Date.parse(start);
  if (Number.isNaN(at) || self === undefined || self.trim() === '') return { kind: 'none' };
  const matches = new Map<string, MeetingSummary>();
  for (const occurrence of listed) {
    if (occurrence.id === undefined || occurrence.id === '') continue;
    if (!isCreatedBy(occurrence, self) || Date.parse(occurrence.startDateTime ?? '') !== at) continue;
    // Pages may overlap: one occurrence listed twice is still one.
    matches.set(occurrence.id, occurrence);
  }
  if (matches.size === 0) return { kind: 'none' };
  const [occurrence, ...others] = [...matches.values()];
  if (occurrence === undefined || others.length > 0) return { kind: 'ambiguous' };
  const recurrence = occurrence.recurrence?.trim() ?? '';
  return recurrence === '' ? { kind: 'detached', occurrence } : { kind: 'series', occurrence, recurrence };
}

/**
 * The ids that may head the series an occurrence with this rule belongs to,
 * earliest first: the user's listed occurrences carrying the identical rule.
 * Only a listing by the head's id shows a series (any other id lists
 * nothing), so the caller checks each candidate that way.
 */
export function seriesHeadCandidates(
  listed: readonly MeetingSummary[],
  recurrence: string,
  self: string | undefined,
  exclude?: ReadonlySet<string>,
): string[] {
  if (self === undefined || self.trim() === '' || recurrence.trim() === '') return [];
  const starts = new Map<string, number>();
  for (const occurrence of listed) {
    const start = Date.parse(occurrence.startDateTime ?? '');
    if (occurrence.id === undefined || occurrence.id === '' || Number.isNaN(start)) continue;
    if (exclude?.has(occurrence.id)) continue;
    if (!isCreatedBy(occurrence, self) || (occurrence.recurrence?.trim() ?? '') !== recurrence.trim()) continue;
    starts.set(occurrence.id, start);
  }
  return [...starts.entries()].sort((a, b) => a[1] - b[1]).map(([id]) => id);
}

/** Whether two e-mail addresses match: both must be non-empty strings once trimmed. */
export function sameEmail(a: string | undefined | null, b: string | undefined | null): boolean {
  const left = typeof a === 'string' ? a.trim().toLowerCase() : '';
  const right = typeof b === 'string' ? b.trim().toLowerCase() : '';
  return left !== '' && left === right;
}

function isCreatedBy(occurrence: MeetingSummary, self: string): boolean {
  return sameEmail(occurrence.creatorEmail, self);
}

/**
 * Whether the series' rule, from its first occurrence on, makes one starting
 * exactly at `start`: what binds a Proton occurrence to a Tixeo series when
 * Tixeo no longer lists it (a past one). Occurrences keep the series' time of
 * day in its `timeZone`, across DST, as in seriesIntactFrom. A rule that
 * cannot be expanded exactly makes nothing.
 */
export function ruleMakes(
  series: { readonly startDate?: string; readonly timeZone?: string; readonly recurrence?: string | null },
  start: string,
): boolean {
  const rule = parseRRule(series.recurrence ?? undefined);
  const first = Date.parse(series.startDate ?? '');
  const at = Date.parse(start);
  if (rule === null || Number.isNaN(first) || Number.isNaN(at) || at < first) return false;
  if ((rule.freq === 'MONTHLY' || rule.freq === 'YEARLY') && (rule.byDay?.length ?? 0) > 1) return false;
  const zone = zoneOf(series.timeZone);
  const wall = wallTime(first, zone);
  if (rule.freq === 'YEARLY' && rule.byMonth !== undefined && rule.byMonth !== wall.month) return false;
  if (rule.until !== undefined) {
    const until = untilInstant(rule.until);
    if (until === null || at > until.getTime()) return false;
  }
  for (const day of occurrenceDays(rule, wall)) {
    const instant = instantOf({ ...wall, ...day }, zone);
    if (instant === at) return true;
    if (instant > at) return false;
  }
  return false;
}

/**
 * How far an endless series' listed occurrences must reach for its tail to be
 * taken as whole. Tixeo's own horizon is unmeasured, but beyond this.
 */
const ENDLESS_HORIZON_MS = 60 * 86_400_000;

/**
 * Whether the series is still whole from `from` (the occurrence an "All
 * events" save would PATCH) on: every occurrence its rule makes from
 * then on is still listed under it.
 *
 * Why it matters (measured on cloud.tixeo.com 18.2.1, 2026-12-11): a PATCH
 * with `updateAllAfter: true` rebuilds the series from that occurrence on and
 * erases every later meeting of the family — detached occurrences, parts split
 * off by "This and following" (a series of their own, no longer listed here) —
 * and brings back the ones deleted one by one. Proton keeps all of those.
 *
 * A detached or moved occurrence is no longer listed, so comparing the
 * expected start instants with the listed ones is enough. The rule is read
 * from the series meeting (its first occurrence); one we cannot expand
 * exactly is "not whole". An endless rule is checked up to the last listed
 * occurrence, and is "not whole" when that one is less than 60 days away (a
 * split tail removes the end).
 *
 * Occurrences keep the series' time of day in the series' `timeZone`
 * (the browser's zone when it has none or an unknown one), across DST.
 */
export function seriesIntactFrom(
  // `recurrence` comes back as null on a meeting that does not repeat.
  series: { readonly startDate?: string; readonly timeZone?: string; readonly recurrence?: string | null },
  occurrences: readonly MeetingSummary[],
  from: string,
  now: number,
): boolean {
  const rule = parseRRule(series.recurrence ?? undefined);
  const first = Date.parse(series.startDate ?? '');
  const since = Date.parse(from);
  if (rule === null || Number.isNaN(first) || Number.isNaN(since)) return false;
  // What occurrenceDays reads of a monthly or yearly rule (see there).
  if ((rule.freq === 'MONTHLY' || rule.freq === 'YEARLY') && (rule.byDay?.length ?? 0) > 1) return false;

  const zone = zoneOf(series.timeZone);
  const wall = wallTime(first, zone);
  if (rule.freq === 'YEARLY' && rule.byMonth !== undefined && rule.byMonth !== wall.month) return false;

  const listed = new Set(
    occurrences.map((occurrence) => Date.parse(occurrence.startDateTime ?? '')).filter((start) => !Number.isNaN(start)),
  );
  let bound: number;
  if (rule.until !== undefined) {
    const until = untilInstant(rule.until);
    if (until === null) return false;
    bound = until.getTime();
  } else {
    if (listed.size === 0) return false;
    bound = Math.max(...listed);
    if (bound < now + ENDLESS_HORIZON_MS) return false;
  }

  for (const day of occurrenceDays(rule, wall)) {
    const start = instantOf({ ...wall, ...day }, zone);
    if (start > bound) return true;
    if (start < since || start < first) continue;
    if (!listed.has(start)) return false;
  }
  // The expansion's own bound reached before the series' end: not verified.
  return false;
}

function isOpen(occurrence: MeetingSummary, now: number): boolean {
  return (
    occurrence.state !== 'STARTED' &&
    !meetingIsOver(
      {
        ...(occurrence.state === undefined ? {} : { state: occurrence.state }),
        ...(occurrence.startDateTime === undefined ? {} : { startDate: occurrence.startDateTime }),
        ...(occurrence.duration === undefined ? {} : { duration: occurrence.duration }),
      },
      now,
    )
  );
}
