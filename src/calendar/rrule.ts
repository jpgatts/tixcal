// Copied from jpgatts/tixeo-thunderbird-scheduler (src/calendar/rrule.ts) on
// 2026-12-11. Keep the two in step: both talk to the same TMMS.
//

// The `recurrence` field, as an RFC 5545 RRULE.
//
// **This format is not a guess.** Tixeo's own Outlook add-in writes this field,
// and the Thunderbird repo's `docs/reference/outlook-addin-comparison.md` records the exact shapes it
// emits (`Src/Impl/TOARecurrence.pas`). The TMMS behind that add-in is the TMMS
// this plugin talks to, so what we emit here is deliberately byte-compatible
// with what the server has been receiving from Tixeo's own client for years —
// part order, the `+` on `BYMONTHDAY`, the trailing semicolon and all. None of
// that is required by RFC 5545, which is exactly why it is worth copying rather
// than improving: the server's tolerance for other spellings is unmeasured.
//
// The three rules that shape this module:
//
//   1. **Emission follows the add-in, not the RFC.** `FREQ` and its `BY*` parts
//      first, then `INTERVAL`, then `UNTIL`, then a trailing `;`. `YEARLY`
//      omits `INTERVAL` even when one was asked for, because the add-in does.
//   2. **Parsing succeeds only when re-emitting would be lossless.** A rule
//      carrying a part we do not model (`BYWEEKNO`, `WKST`, `COUNT`, …) parses
//      as `null` — *not* as a best effort. The caller's contract is then to
//      carry the original string through verbatim, which is what the edit form
//      does. Anything else silently rewrites a series the user never touched:
//      parse a rule we half-understand, re-emit it, and the occurrences move.
//   3. **`UNTIL` is an instant, not a date.** The user picks a last day; the
//      series must include everything on that day, so it is the local end of
//      that day converted to UTC. Tagging the local date with `Z` — the obvious
//      shortcut — drops up to a day's occurrences east of Greenwich.

/** The frequencies the add-in emits, and therefore the ones we offer. */
export type Frequency = 'DAILY' | 'WEEKLY' | 'MONTHLY' | 'YEARLY';

/** RFC 5545 weekday abbreviations, in the order `BYDAY` lists them. */
export type Weekday = 'SU' | 'MO' | 'TU' | 'WE' | 'TH' | 'FR' | 'SA';

export const WEEKDAYS: readonly Weekday[] = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];

/**
 * A recurrence we understand well enough to both show and re-emit.
 *
 * Every field is optional except `freq` because each frequency uses a different
 * subset, and an absent field means "the rule does not say" rather than a
 * default of ours. `interval: 1` is normalised to absent on the way out: the
 * add-in omits `INTERVAL` for a plain weekly series and so do we.
 */
export interface Recurrence {
  readonly freq: Frequency;
  /** Every n days/weeks/months. Absent or 1 means every one. */
  readonly interval?: number;
  /** `BYDAY`. The days of the week a weekly series falls on. */
  readonly byDay?: readonly Weekday[];
  /** `BYMONTHDAY`. The day of the month, 1–31. */
  readonly byMonthDay?: number;
  /**
   * `BYSETPOS`. Which occurrence of `byDay` within the month: 1–4, or **-1 for
   * "last"** — the add-in's translation of Outlook's `Instance = 5`.
   */
  readonly bySetPos?: number;
  /** `BYMONTH`, 1–12. Yearly series only. */
  readonly byMonth?: number;
  /**
   * `UNTIL`, as an ICS basic UTC stamp (`20270904T225959Z`). Kept in the wire
   * format rather than as a Date so that a parsed rule re-emits identically —
   * see rule 2 above.
   */
  readonly until?: string;
}

/**
 * The RRULE string for `MeetingCreateUpdateDto.recurrence`.
 *
 * Emits the add-in's exact syntax. The trailing semicolon is deliberate and is
 * not a bug being reproduced for its own sake: it is what the server has been
 * accepting from Tixeo's own client, and dropping it would make our payload the
 * one nobody has tested.
 */
export function toRRule(recurrence: Recurrence): string {
  const parts: string[] = [`FREQ=${recurrence.freq}`];

  switch (recurrence.freq) {
    case 'DAILY':
      break;
    case 'WEEKLY':
      if (recurrence.byDay !== undefined && recurrence.byDay.length > 0) {
        parts.push(`BYDAY=${orderedDays(recurrence.byDay).join(',')}`);
      }
      break;
    case 'MONTHLY':
      // The two monthly shapes are exclusive: a date in the month, or the nth
      // weekday of it. `bySetPos` is what tells them apart.
      if (recurrence.bySetPos !== undefined && recurrence.byDay !== undefined) {
        parts.push(`BYDAY=${orderedDays(recurrence.byDay).join(',')}`);
        parts.push(`BYSETPOS=${String(recurrence.bySetPos)}`);
      } else if (recurrence.byMonthDay !== undefined) {
        // `+d`, with the sign the add-in writes.
        parts.push(`BYMONTHDAY=+${String(recurrence.byMonthDay)}`);
      }
      break;
    case 'YEARLY':
      if (recurrence.byMonth !== undefined) parts.push(`BYMONTH=${String(recurrence.byMonth)}`);
      if (recurrence.bySetPos !== undefined && recurrence.byDay !== undefined) {
        parts.push(`BYDAY=${orderedDays(recurrence.byDay).join(',')}`);
        parts.push(`BYSETPOS=${String(recurrence.bySetPos)}`);
      } else if (recurrence.byMonthDay !== undefined) {
        parts.push(`BYMONTHDAY=${String(recurrence.byMonthDay)}`);
      }
      break;
  }

  // `YEARLY` omits INTERVAL, per the add-in — both of its variants do.
  if (recurrence.freq !== 'YEARLY') {
    const interval = recurrence.interval ?? 1;
    if (interval > 1) parts.push(`INTERVAL=${String(interval)}`);
  }
  if (recurrence.until !== undefined && recurrence.until !== '') {
    parts.push(`UNTIL=${recurrence.until}`);
  }

  return `${parts.join(';')};`;
}

/** The parts we model. Anything else makes a rule unparseable — see rule 2. */
const KNOWN_PARTS = new Set([
  'FREQ',
  'INTERVAL',
  'UNTIL',
  'BYDAY',
  'BYMONTHDAY',
  'BYSETPOS',
  'BYMONTH',
]);

/**
 * The structured form of a stored RRULE, or `null` when we cannot re-emit it
 * faithfully.
 *
 * Tolerant about spelling — a `RRULE:` prefix, a `DTSTART:` line beside it,
 * lower case, missing or doubled semicolons, surrounding space — and strict
 * about meaning. That asymmetry is the point: we must recognise the rules
 * *other* clients wrote, and we must refuse to rewrite the ones we do not
 * fully understand.
 *
 * `null` is not a failure the user needs to hear about. It means the control
 * shows "Custom (kept as it is)" and the string travels through the form
 * untouched.
 */
export function parseRRule(raw: string | undefined): Recurrence | null {
  if (raw === undefined) return null;
  const rule = ruleLineOf(raw);
  if (rule === null) return null;

  const parsed: Record<string, string> = {};
  for (const chunk of rule.split(';')) {
    const trimmed = chunk.trim();
    if (trimmed === '') continue; // the trailing semicolon, and any doubled one
    const at = trimmed.indexOf('=');
    if (at <= 0) return null;
    const name = trimmed.slice(0, at).trim().toUpperCase();
    if (!KNOWN_PARTS.has(name)) return null;
    // A part stated twice is a rule we would not reproduce; refuse it.
    if (name in parsed) return null;
    parsed[name] = trimmed.slice(at + 1).trim();
  }

  const freq = frequencyOf(parsed.FREQ);
  if (freq === null) return null;

  const recurrence: {
    freq: Frequency;
    interval?: number;
    byDay?: Weekday[];
    byMonthDay?: number;
    bySetPos?: number;
    byMonth?: number;
    until?: string;
  } = { freq };

  if (parsed.INTERVAL !== undefined) {
    const interval = wholeNumber(parsed.INTERVAL, 1, 999);
    if (interval === null) return null;
    if (interval > 1) recurrence.interval = interval;
  }
  if (parsed.BYDAY !== undefined) {
    const days = weekdaysOf(parsed.BYDAY);
    if (days === null) return null;
    recurrence.byDay = days;
  }
  if (parsed.BYMONTHDAY !== undefined) {
    // The add-in writes `+d`; a plain `d` is the same day. Negative days count
    // back from the end of the month, which we do not model.
    const day = wholeNumber(parsed.BYMONTHDAY.replace(/^\+/, ''), 1, 31);
    if (day === null) return null;
    recurrence.byMonthDay = day;
  }
  if (parsed.BYSETPOS !== undefined) {
    const pos = setPosOf(parsed.BYSETPOS);
    if (pos === null) return null;
    recurrence.bySetPos = pos;
  }
  if (parsed.BYMONTH !== undefined) {
    const month = wholeNumber(parsed.BYMONTH, 1, 12);
    if (month === null) return null;
    recurrence.byMonth = month;
  }
  if (parsed.UNTIL !== undefined) {
    const until = untilOf(parsed.UNTIL);
    if (until === null) return null;
    recurrence.until = until;
  }

  // The last gate, and the one that makes rule 2 true rather than aspirational:
  // a rule only parses if putting it back through `toRRule` reproduces the same
  // meaning. Checked by re-parsing our own emission rather than by comparing
  // strings, so that harmless spelling differences (a missing `+`, lower case,
  // no trailing `;`) are accepted while a lost part is not.
  return sameMeaning(recurrence, reparse(recurrence)) ? recurrence : null;
}

/**
 * A sentence describing the rule, for the collapsed summary and the list badge.
 *
 * Deliberately does the whole job here rather than in the markup: it is the one
 * place that has to agree with what will be sent, and it is decidable without a
 * DOM.
 */
export function describeRecurrence(recurrence: Recurrence): string {
  const every = describeFrequency(recurrence);
  const until = recurrence.until === undefined ? '' : `, until ${describeUntil(recurrence.until)}`;
  return `${every}${until}`;
}

/**
 * The same sentence from a stored string, falling back to the string itself.
 *
 * The fallback is the honest answer for a rule another client wrote in a shape
 * we do not model: showing the raw RRULE tells the user their meeting repeats
 * and that we are not going to pretend to summarise it.
 */
export function describeRRule(raw: string | null | undefined): string {
  // `null`, not just `undefined`. The DTO types every optional string as
  // `field?: string`, which says the server omits what it has not got — and for
  // `recurrence` it does not: a non-repeating meeting comes back with an
  // explicit `recurrence: null`. Read in Thunderbird against cloud.tixeo.com,
  // where the difference threw a TypeError out of the render and left the
  // meeting detail stuck on "Loading the meeting…" with no error anywhere.
  if (raw === null || raw === undefined || raw.trim() === '') return '';
  const parsed = parseRRule(raw);
  return parsed === null ? raw.trim() : describeRecurrence(parsed);
}

/**
 * `UNTIL` for a last day the user picked, as a local `YYYY-MM-DD`.
 *
 * The local end of that day, in UTC — see rule 3. 23:59:59 rather than
 * midnight, and rather than the RFC's own preference for the start of the
 * following day, because that is what the add-in writes.
 */
export function untilFromLocalDate(date: string): string | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date.trim());
  if (match === null) return null;
  const [, year, month, day] = match;
  const y = Number(year);
  const mo = Number(month);
  const d = Number(day);
  const at = new Date(y, mo - 1, d, 23, 59, 59, 0);
  if (Number.isNaN(at.getTime())) return null;
  // A date the calendar does not hold (31 February) rolls over silently in the
  // Date constructor, which would move the end of the series without saying so.
  if (at.getFullYear() !== y || at.getMonth() !== mo - 1 || at.getDate() !== d) return null;
  const utcYear = at.getUTCFullYear();
  if (utcYear < 1 || utcYear > 9999) return null;
  return icsStamp(at);
}

/**
 * The inverse, for prefilling the date input when an existing series is opened.
 * Returns `''` when the stamp cannot be read, which the form shows as no end.
 */
export function localDateFromUntil(until: string | undefined): string {
  const at = untilInstant(until);
  if (at === null) return '';
  const pad = (value: number): string => String(value).padStart(2, '0');
  return `${String(at.getFullYear())}-${pad(at.getMonth() + 1)}-${pad(at.getDate())}`;
}

/** An ICS basic UTC stamp as a real instant, or null. */
export function untilInstant(until: string | undefined): Date | null {
  if (until === undefined) return null;
  const match = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/.exec(until.trim());
  if (match === null) return null;
  const [, year, month, day, hour, minute, second] = match;
  const y = Number(year);
  const mo = Number(month);
  const d = Number(day);
  const h = Number(hour);
  const mi = Number(minute);
  const se = Number(second);
  if (y < 1 || mo < 1 || mo > 12 || d < 1 || d > 31 || h > 23 || mi > 59 || se > 59) return null;
  const at = new Date(Date.UTC(y, mo - 1, d, h, mi, se));
  if (Number.isNaN(at.getTime())) return null;
  if (
    at.getUTCFullYear() !== y ||
    at.getUTCMonth() !== mo - 1 ||
    at.getUTCDate() !== d ||
    at.getUTCHours() !== h ||
    at.getUTCMinutes() !== mi ||
    at.getUTCSeconds() !== se
  ) {
    return null;
  }
  return at;
}

/** `20270904T225959Z` — ICS basic format, UTC. */
export function icsStamp(at: Date): string {
  return `${at
    .toISOString()
    .replace(/[-:]/g, '')
    .replace(/\.\d{3}/, '')}`;
}

/**
 * The weekday a date falls on, so a new weekly series can start ticked on the
 * day the meeting itself is on rather than on an arbitrary Monday.
 */
export function weekdayOf(date: Date): Weekday {
  return WEEKDAYS[date.getDay()] ?? 'MO';
}

// --- internals ---------------------------------------------------------------

/**
 * The RRULE body out of whatever the field held.
 *
 * Handles the three shapes the roadmap's own probe was written to try: a bare
 * value, an `RRULE:`-prefixed property, and a full `DTSTART`/`RRULE` block. A
 * `DTSTART` line is dropped rather than refused — it constrains the series'
 * first occurrence, which `startDate` already carries, so ignoring it loses
 * nothing we would otherwise send.
 */
function ruleLineOf(raw: string): string | null {
  const lines = raw
    .split(/\r\n|\r|\n/)
    .map((line) => line.trim())
    .filter((line) => line !== '');
  if (lines.length === 0) return null;
  if (lines.length === 1) {
    const only = lines[0] ?? '';
    if (/^RRULE:/i.test(only)) {
      const body = only.slice('RRULE:'.length).trim();
      return body === '' ? null : body;
    }
    if (/^[A-Za-z-]+(?:;[^:]*)?:/.test(only)) return null;
    return only;
  }
  let rule: string | null = null;
  for (const line of lines) {
    if (/^RRULE:/i.test(line)) {
      if (rule !== null) return null;
      rule = line.slice('RRULE:'.length).trim();
    } else if (/^DTSTART(?:;[^:]*)?:/i.test(line)) {
      // DTSTART constrains the first occurrence, which startDate already carries.
    } else {
      // EXDATE, RDATE or any other property we do not model: refuse rather than drop.
      return null;
    }
  }
  return rule === null || rule === '' ? null : rule;
}

function frequencyOf(value: string | undefined): Frequency | null {
  switch (value?.toUpperCase()) {
    case 'DAILY':
      return 'DAILY';
    case 'WEEKLY':
      return 'WEEKLY';
    case 'MONTHLY':
      return 'MONTHLY';
    case 'YEARLY':
      return 'YEARLY';
    default:
      return null;
  }
}

function weekdaysOf(value: string): Weekday[] | null {
  const days: Weekday[] = [];
  for (const part of value.split(',')) {
    const day = part.trim().toUpperCase();
    // A numbered weekday (`2FR`, "the second Friday") is RFC-legal and is the
    // other way to write what we express with BYSETPOS. We do not emit it, so
    // we do not claim to round-trip it.
    if (!isWeekday(day)) return null;
    if (!days.includes(day)) days.push(day);
  }
  return days.length === 0 ? null : orderedDays(days);
}

function isWeekday(value: string): value is Weekday {
  return (WEEKDAYS as readonly string[]).includes(value);
}

/** Week order, so two spellings of the same set produce the same string. */
function orderedDays(days: readonly Weekday[]): Weekday[] {
  return WEEKDAYS.filter((day) => days.includes(day));
}

function setPosOf(value: string): number | null {
  const trimmed = value.trim();
  if (trimmed === '') return null;
  const parsed = Number(trimmed);
  if (!Number.isInteger(parsed)) return null;
  // 1–4, or -1 for "last". RFC 5545 BYSETPOS=5 means the 5th occurrence
  // (skipping 4-week months), not "last", so rewriting it to -1 is lossy.
  if (parsed === -1) return -1;
  return parsed >= 1 && parsed <= 4 ? parsed : null;
}

function untilOf(value: string): string | null {
  const trimmed = value.trim().toUpperCase();
  if (untilInstant(trimmed) !== null) return trimmed;
  // A date-only `UNTIL` is RFC-legal. Read as the end of that UTC day, which is
  // the reading that keeps the last day's occurrences.
  const dateOnly = /^(\d{4})(\d{2})(\d{2})$/.exec(trimmed);
  if (dateOnly === null) return null;
  const stamp = `${trimmed}T235959Z`;
  return untilInstant(stamp) === null ? null : stamp;
}

function wholeNumber(value: string, min: number, max: number): number | null {
  const trimmed = value.trim();
  if (trimmed === '') return null;
  const parsed = Number(trimmed);
  if (!Number.isInteger(parsed)) return null;
  return parsed >= min && parsed <= max ? parsed : null;
}

function reparse(recurrence: Recurrence): Recurrence | null {
  const emitted = toRRule(recurrence);
  const parsed: Record<string, string> = {};
  for (const chunk of emitted.split(';')) {
    const trimmed = chunk.trim();
    if (trimmed === '') continue;
    const at = trimmed.indexOf('=');
    parsed[trimmed.slice(0, at)] = trimmed.slice(at + 1);
  }
  const freq = frequencyOf(parsed.FREQ);
  if (freq === null) return null;
  const out: {
    freq: Frequency;
    interval?: number;
    byDay?: Weekday[];
    byMonthDay?: number;
    bySetPos?: number;
    byMonth?: number;
    until?: string;
  } = { freq };
  if (parsed.INTERVAL !== undefined) out.interval = Number(parsed.INTERVAL);
  if (parsed.BYDAY !== undefined) {
    const days = weekdaysOf(parsed.BYDAY);
    if (days !== null) out.byDay = days;
  }
  if (parsed.BYMONTHDAY !== undefined)
    out.byMonthDay = Number(parsed.BYMONTHDAY.replace(/^\+/, ''));
  if (parsed.BYSETPOS !== undefined) out.bySetPos = Number(parsed.BYSETPOS);
  if (parsed.BYMONTH !== undefined) out.byMonth = Number(parsed.BYMONTH);
  if (parsed.UNTIL !== undefined) out.until = parsed.UNTIL;
  return out;
}

/**
 * Whether a rule and the re-parse of its own emission say the same thing.
 *
 * This is what catches a part we read but would not write back — the exact
 * shape of a silent rewrite. `FREQ=MONTHLY;BYMONTHDAY=+15;BYSETPOS=2` reads
 * both parts, emits only the `BYSETPOS` branch, and so fails here rather than
 * dropping the day on save.
 */
function sameMeaning(a: Recurrence, b: Recurrence | null): boolean {
  if (b === null) return false;
  return (
    a.freq === b.freq &&
    (a.interval ?? 1) === (b.interval ?? 1) &&
    (a.byDay ?? []).join(',') === (b.byDay ?? []).join(',') &&
    a.byMonthDay === b.byMonthDay &&
    a.bySetPos === b.bySetPos &&
    a.byMonth === b.byMonth &&
    a.until === b.until
  );
}

const DAY_NAMES: Record<Weekday, string> = {
  SU: 'Sunday',
  MO: 'Monday',
  TU: 'Tuesday',
  WE: 'Wednesday',
  TH: 'Thursday',
  FR: 'Friday',
  SA: 'Saturday',
};

const POSITION_NAMES: Record<string, string> = {
  '1': 'first',
  '2': 'second',
  '3': 'third',
  '4': 'fourth',
  '-1': 'last',
};

const MONTH_NAMES: readonly string[] = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

function describeFrequency(recurrence: Recurrence): string {
  const interval = recurrence.interval ?? 1;
  switch (recurrence.freq) {
    case 'DAILY':
      return interval === 1 ? 'Every day' : `Every ${String(interval)} days`;
    case 'WEEKLY': {
      const lead = interval === 1 ? 'Every week' : `Every ${String(interval)} weeks`;
      const days = recurrence.byDay ?? [];
      return days.length === 0 ? lead : `${lead} on ${dayList(days)}`;
    }
    case 'MONTHLY': {
      const lead = interval === 1 ? 'Every month' : `Every ${String(interval)} months`;
      if (recurrence.bySetPos !== undefined && recurrence.byDay !== undefined) {
        return `${lead} on the ${positionName(recurrence.bySetPos)} ${dayList(recurrence.byDay)}`;
      }
      return recurrence.byMonthDay === undefined
        ? lead
        : `${lead} on day ${String(recurrence.byMonthDay)}`;
    }
    case 'YEARLY': {
      const month = recurrence.byMonth === undefined ? '' : MONTH_NAMES[recurrence.byMonth - 1];
      if (recurrence.bySetPos !== undefined && recurrence.byDay !== undefined) {
        const which = `the ${positionName(recurrence.bySetPos)} ${dayList(recurrence.byDay)}`;
        return month === undefined || month === ''
          ? `Every year on ${which}`
          : `Every year on ${which} of ${month}`;
      }
      if (recurrence.byMonthDay === undefined || month === undefined || month === '') {
        return 'Every year';
      }
      return `Every year on ${String(recurrence.byMonthDay)} ${month}`;
    }
  }
}

function positionName(setPos: number): string {
  return POSITION_NAMES[String(setPos)] ?? `${String(setPos)}th`;
}

function dayList(days: readonly Weekday[]): string {
  const names = orderedDays(days).map((day) => DAY_NAMES[day]);
  if (names.length <= 1) return names[0] ?? '';
  if (names.length === 7) return 'every day';
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1] ?? ''}`;
}

function describeUntil(until: string): string {
  const at = untilInstant(until);
  if (at === null) return until;
  // The stamp is the local end of the last day converted to UTC, so it is read
  // back in local time to name the day the user actually picked.
  return at.toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' });
}
