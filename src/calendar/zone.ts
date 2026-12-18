// Wall times and calendar days in a named time zone.
//
// An event's times are wall times in its own zone (Proton's `start.tzid` /
// `end.tzid`, Tixeo's `timeZone`), which need not be the browser's. Only
// `Intl` knows the zones, so a wall time's instant is found by reading the
// zone's offset back. A missing or unknown zone is the browser's, as the
// extension always did. Pure, so it can be tested in any zone.

/** A wall-clock time; month 1–12. */
export interface WallTime {
  readonly year: number;
  readonly month: number;
  readonly day: number;
  readonly hour: number;
  readonly minute: number;
  readonly second: number;
}

/** A calendar day; month 1–12. */
export interface CalendarDay {
  readonly year: number;
  readonly month: number;
  readonly day: number;
}

/**
 * IANA names only (`Europe/Paris`, `America/Argentina/Buenos_Aires`, `UTC`,
 * `Etc/GMT+5`): an engine may also take an offset (`+01:00`), which Tixeo is
 * not known to.
 */
const IANA_NAME = /^[A-Za-z][A-Za-z0-9_+-]*(?:\/[A-Za-z0-9_+-]+)*$/;

const formatters = new Map<string, Intl.DateTimeFormat>();

/** Whether the value names a zone this engine knows. */
export function isTimeZone(value: unknown): value is string {
  return typeof value === 'string' && zoneOf(value) !== null;
}

/** The browser's zone, by name. */
export function browserTimeZone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone;
}

/** A formatter for the zone, or null for the browser's zone (none, or an unknown one). */
export function zoneOf(timeZone: string | null | undefined): Intl.DateTimeFormat | null {
  if (timeZone === undefined || timeZone === null || !IANA_NAME.test(timeZone)) return null;
  const cached = formatters.get(timeZone);
  if (cached !== undefined) return cached;
  let zone: Intl.DateTimeFormat;
  try {
    zone = new Intl.DateTimeFormat('en-US', {
      timeZone,
      hourCycle: 'h23',
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      hour: 'numeric',
      minute: 'numeric',
      second: 'numeric',
    });
  } catch {
    return null;
  }
  formatters.set(timeZone, zone);
  return zone;
}

const INVALID_WALL: WallTime = {
  year: Number.NaN,
  month: Number.NaN,
  day: Number.NaN,
  hour: Number.NaN,
  minute: Number.NaN,
  second: Number.NaN,
};

/** The wall time an instant shows in the zone (null: the browser's). */
export function wallTime(at: number, zone: Intl.DateTimeFormat | null): WallTime {
  const date = new Date(at);
  if (zone === null) {
    return {
      year: date.getFullYear(),
      month: date.getMonth() + 1,
      day: date.getDate(),
      hour: date.getHours(),
      minute: date.getMinutes(),
      second: date.getSeconds(),
    };
  }
  if (!Number.isFinite(at) || Number.isNaN(date.getTime())) return INVALID_WALL;
  const parts: Record<string, number> = {};
  for (const part of zone.formatToParts(date)) {
    if (part.type !== 'literal') parts[part.type] = Number(part.value);
  }
  return {
    year: parts.year ?? 0,
    month: parts.month ?? 1,
    day: parts.day ?? 1,
    hour: parts.hour ?? 0,
    minute: parts.minute ?? 0,
    second: parts.second ?? 0,
  };
}

/**
 * The instant a wall time names in the zone (null: the browser's).
 * A wall time skipped by a spring-forward transition advances across the gap
 * using the pre-transition offset (aligned with ECMAScript / Java ZonedDateTime);
 * a repeated wall time resolves to one of its two valid instants.
 */
export function instantOf(wall: WallTime, zone: Intl.DateTimeFormat | null): number {
  if (zone === null) return new Date(wall.year, wall.month - 1, wall.day, wall.hour, wall.minute, wall.second).getTime();
  const asUtc = Date.UTC(wall.year, wall.month - 1, wall.day, wall.hour, wall.minute, wall.second);
  if (!Number.isFinite(asUtc) || Number.isNaN(new Date(asUtc).getTime())) return Number.NaN;
  const offset = (at: number) => {
    const seen = wallTime(at, zone);
    return Date.UTC(seen.year, seen.month - 1, seen.day, seen.hour, seen.minute, seen.second) - at;
  };
  const firstOffset = offset(asUtc);
  if (!Number.isFinite(firstOffset)) return Number.NaN;
  const first = asUtc - firstOffset;
  const secondOffset = offset(first);
  if (!Number.isFinite(secondOffset)) return Number.NaN;
  if (secondOffset === firstOffset) return first;
  const second = asUtc - secondOffset;
  const thirdOffset = offset(second);
  if (!Number.isFinite(thirdOffset)) return Number.NaN;
  if (thirdOffset === secondOffset) return second;
  return asUtc - Math.min(secondOffset, thirdOffset);
}

/** The instant a wall time names in the named zone (the browser's when missing or unknown). */
export function instantIn(wall: WallTime, timeZone: string | null | undefined): number {
  return instantOf(wall, zoneOf(timeZone));
}

/** The calendar day an instant (ms or ISO) falls on in the named zone (the browser's when missing or unknown). */
export function dayIn(at: number | string, timeZone: string | null | undefined): CalendarDay | null {
  const ms = typeof at === 'number' ? at : Date.parse(at);
  if (!Number.isFinite(ms) || Number.isNaN(new Date(ms).getTime())) return null;
  const { year, month, day } = wallTime(ms, zoneOf(timeZone));
  return { year, month, day };
}
